import { describe, expect, it } from 'vitest'
import {
  antigravityFamilyForGroup,
  antigravityWindowSlot,
  buildAntigravityRateLimitsFromQuota,
  mergeAntigravityWindows,
  populateAntigravity5hFromModelsIfMissing,
  populateAntigravitySlotsFromSummary,
  remainingToUsedPercent,
  upsertAntigravitySlot,
  antigravitySlotKey,
  type AntigravitySlotValue
} from './antigravity-quota-aggregation'
import type { ProviderRateLimits } from '../../shared/rate-limit-types'

describe('antigravityFamilyForGroup', () => {
  it('classifies by displayName first', () => {
    expect(antigravityFamilyForGroup('Gemini models', 'claude-something')).toBe('gemini')
    expect(antigravityFamilyForGroup('Claude / third-party', 'x')).toBe('claude')
    expect(antigravityFamilyForGroup('GPT pool', 'x')).toBe('claude')
  })

  it('falls back to bucketId', () => {
    expect(antigravityFamilyForGroup('', 'gemini-flash')).toBe('gemini')
    expect(antigravityFamilyForGroup('', 'claude-sonnet')).toBe('claude')
    expect(antigravityFamilyForGroup('', '3p-other')).toBe('claude')
    expect(antigravityFamilyForGroup('', 'unknown')).toBeNull()
  })
})

describe('antigravityWindowSlot', () => {
  it('accepts 5h and weekly only', () => {
    expect(antigravityWindowSlot('5h')).toBe('5h')
    expect(antigravityWindowSlot('Weekly')).toBe('weekly')
    expect(antigravityWindowSlot('1h')).toBeNull()
  })
})

describe('remainingToUsedPercent', () => {
  it('maps remainingFraction to used percent', () => {
    expect(remainingToUsedPercent(1)).toBe(0)
    expect(remainingToUsedPercent(0.75)).toBe(25)
    expect(remainingToUsedPercent(0)).toBe(100)
  })
})

describe('populateAntigravitySlotsFromSummary', () => {
  it('builds four slots from summary groups', () => {
    const slots = new Map<string, AntigravitySlotValue>()
    populateAntigravitySlotsFromSummary(slots as never, {
      groups: [
        {
          displayName: 'Claude',
          buckets: [
            {
              bucketId: 'claude',
              window: '5h',
              remainingFraction: 0.68,
              resetTime: '2026-07-18T12:00:00Z'
            },
            {
              bucketId: 'claude',
              window: 'weekly',
              remainingFraction: 0.82,
              resetTime: '2026-07-20T00:00:00Z'
            }
          ]
        },
        {
          displayName: 'Gemini',
          buckets: [
            {
              bucketId: 'gemini',
              window: '5h',
              remainingFraction: 0.42,
              resetTime: '2026-07-18T13:00:00Z'
            },
            {
              bucketId: 'gemini',
              window: 'weekly',
              // Why: missing remainingFraction means exhausted (100% used).
              remainingFraction: null,
              resetTime: '2026-07-21T00:00:00Z'
            }
          ]
        }
      ]
    })

    const limits = buildAntigravityRateLimitsFromQuota({
      summary: {
        groups: [
          {
            displayName: 'Claude',
            buckets: [
              {
                bucketId: 'claude',
                window: '5h',
                remainingFraction: 0.68,
                resetTime: '2026-07-18T12:00:00Z'
              },
              {
                bucketId: 'claude',
                window: 'weekly',
                remainingFraction: 0.82,
                resetTime: '2026-07-20T00:00:00Z'
              }
            ]
          },
          {
            displayName: 'Gemini',
            buckets: [
              {
                bucketId: 'gemini',
                window: '5h',
                remainingFraction: 0.42,
                resetTime: '2026-07-18T13:00:00Z'
              },
              {
                bucketId: 'gemini',
                window: 'weekly',
                remainingFraction: null,
                resetTime: '2026-07-21T00:00:00Z'
              }
            ]
          }
        ]
      },
      models: null,
      updatedAt: 1
    })

    expect(limits.status).toBe('ok')
    expect(limits.buckets?.map((b) => b.name)).toEqual(['Claude', 'Claude W', 'Gemini', 'Gemini W'])
    expect(limits.buckets?.find((b) => b.name === 'Claude')?.usedPercent).toBe(32)
    expect(limits.buckets?.find((b) => b.name === 'Gemini')?.usedPercent).toBe(58)
    expect(limits.buckets?.find((b) => b.name === 'Gemini W')?.usedPercent).toBe(100)
    // Session is the more constrained 5h window (Gemini 58% > Claude 32%).
    expect(limits.session?.usedPercent).toBe(58)
    expect(limits.weekly?.usedPercent).toBe(100)
  })

  it('keeps the tighter remaining for duplicate family/window', () => {
    const slots = new Map()
    upsertAntigravitySlot(slots, 'claude', '5h', 0.5, 'a')
    upsertAntigravitySlot(slots, 'claude', '5h', 0.2, 'b')
    expect(slots.get(antigravitySlotKey('claude', '5h'))).toEqual({ remaining: 0.2, reset: 'b' })
  })
})

describe('populateAntigravity5hFromModelsIfMissing', () => {
  it('fills missing 5h slots from fetchAvailableModels', () => {
    const slots = new Map()
    populateAntigravity5hFromModelsIfMissing(slots, {
      models: {
        'claude-sonnet-4': {
          quotaInfo: { remainingFraction: 0.9, resetTime: '2026-07-18T10:00:00Z' }
        },
        'gemini-2.5-pro': {
          quotaInfo: { remainingFraction: 0.5, resetTime: '2026-07-18T11:00:00Z' }
        },
        'gemini-2.5-flash': {
          quotaInfo: { remainingFraction: 0.3, resetTime: '2026-07-18T11:30:00Z' }
        }
      }
    })
    expect(slots.get(antigravitySlotKey('claude', '5h'))?.remaining).toBe(0.9)
    // Most constrained gemini model wins.
    expect(slots.get(antigravitySlotKey('gemini', '5h'))?.remaining).toBe(0.3)
  })

  it('does not override summary 5h', () => {
    const slots = new Map()
    upsertAntigravitySlot(slots, 'claude', '5h', 0.8, 'summary')
    populateAntigravity5hFromModelsIfMissing(slots, {
      models: {
        'claude-opus': { quotaInfo: { remainingFraction: 0.1, resetTime: 'models' } }
      }
    })
    expect(slots.get(antigravitySlotKey('claude', '5h'))?.remaining).toBe(0.8)
  })
})

describe('mergeAntigravityWindows', () => {
  it('restores missing windows from previous snapshot', () => {
    const previous: ProviderRateLimits = {
      provider: 'antigravity',
      session: { usedPercent: 10, windowMinutes: 300, resetsAt: null, resetDescription: null },
      weekly: null,
      buckets: [
        {
          name: 'Claude',
          usedPercent: 10,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude W',
          usedPercent: 20,
          windowMinutes: 10_080,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Gemini',
          usedPercent: 30,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Gemini W',
          usedPercent: 40,
          windowMinutes: 10_080,
          resetsAt: null,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null,
      status: 'ok'
    }

    const next = buildAntigravityRateLimitsFromQuota({
      summary: {
        groups: [
          {
            displayName: 'Claude',
            buckets: [
              {
                bucketId: 'claude',
                window: '5h',
                remainingFraction: 0.5,
                resetTime: '2026-07-18T12:00:00Z'
              }
            ]
          }
        ]
      },
      models: null,
      updatedAt: 2
    })

    const merged = mergeAntigravityWindows(next, previous)
    expect(merged.buckets?.map((b) => b.name)).toEqual(['Claude', 'Claude W', 'Gemini', 'Gemini W'])
    expect(merged.buckets?.find((b) => b.name === 'Claude')?.usedPercent).toBe(50)
    expect(merged.buckets?.find((b) => b.name === 'Claude W')?.usedPercent).toBe(20)
    expect(merged.buckets?.find((b) => b.name === 'Gemini')?.usedPercent).toBe(30)
  })

  it('does not invent 100% bars for slots never seen before', () => {
    const previous: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Claude',
          usedPercent: 5,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        }
      ],
      updatedAt: 1,
      error: null,
      status: 'ok'
    }
    const next: ProviderRateLimits = {
      provider: 'antigravity',
      session: {
        usedPercent: 5,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      weekly: null,
      buckets: [
        {
          name: 'Claude',
          usedPercent: 5,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        }
      ],
      updatedAt: 2,
      error: null,
      status: 'ok'
    }
    const merged = mergeAntigravityWindows(next, previous)
    // Why: only Claude was ever observed — do not fake Gemini/weekly at 100%.
    expect(merged.buckets?.map((b) => b.name)).toEqual(['Claude'])
  })

  it('does not invent missing 5h when summary only has weekly and models failed', () => {
    const next = buildAntigravityRateLimitsFromQuota({
      summary: {
        groups: [
          {
            displayName: 'Claude',
            buckets: [
              {
                bucketId: 'claude',
                window: 'weekly',
                remainingFraction: 0.5,
                resetTime: '2026-07-20T00:00:00Z'
              }
            ]
          }
        ]
      },
      models: null,
      updatedAt: 2
    })
    const merged = mergeAntigravityWindows(next, null)
    expect(merged.buckets?.map((b) => b.name)).toEqual(['Claude W'])
    expect(merged.buckets?.some((b) => b.name === 'Claude' && b.usedPercent === 100)).toBe(false)
  })
})
