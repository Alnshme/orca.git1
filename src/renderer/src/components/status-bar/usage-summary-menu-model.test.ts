import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  ProviderRateLimitStatus,
  RateLimitWindow
} from '../../../../shared/rate-limit-types'
import type { StatusBarItem, TuiAgent } from '../../../../shared/types'
import type { UsageProviderSettings } from './status-bar-provider-visibility'
import {
  getUsageSummaryMenuRows,
  getUsageSummarySegments,
  USAGE_SUMMARY_PROVIDER_ORDER,
  type UsageSummaryProviderId
} from './usage-summary-menu-model'

function window(overrides: Partial<RateLimitWindow> = {}): RateLimitWindow {
  return {
    usedPercent: 25,
    windowMinutes: 300,
    resetsAt: 1_700_000_000_000,
    resetDescription: null,
    ...overrides
  }
}

function provider(
  status: ProviderRateLimitStatus,
  providerId: UsageSummaryProviderId,
  overrides: Partial<ProviderRateLimits> = {}
): ProviderRateLimits {
  return {
    provider: providerId,
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null,
    status,
    ...overrides
  }
}

function emptyRateLimits(): Record<UsageSummaryProviderId, ProviderRateLimits | null> {
  return {
    claude: null,
    codex: null,
    gemini: null,
    antigravity: null,
    'opencode-go': null,
    kimi: null,
    minimax: null,
    grok: null
  }
}

function usageSettings(overrides: Partial<UsageProviderSettings> = {}): UsageProviderSettings {
  return {
    codexManagedAccounts: [],
    claudeManagedAccounts: [],
    opencodeSessionCookie: '',
    geminiCliOAuthEnabled: false,
    antigravityUsageConfigured: false,
    minimaxCookieConfigured: false,
    grokAuthConfigured: false,
    ...overrides
  }
}

const ALL_AGENTS = [
  'claude',
  'codex',
  'gemini',
  'antigravity',
  'kimi',
  'grok'
] as unknown as TuiAgent[]

describe('getUsageSummaryMenuRows', () => {
  it('lists every supported provider as a toggle row, configured or not', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: {
        ...emptyRateLimits(),
        claude: provider('ok', 'claude', { session: window() })
      },
      settings: usageSettings(),
      statusBarItems: ['claude'] as StatusBarItem[],
      detectedAgentIds: ALL_AGENTS
    })

    expect(rows.map((row) => row.providerId)).toEqual([...USAGE_SUMMARY_PROVIDER_ORDER])
    expect(rows[0]).toMatchObject({ providerId: 'claude', pinned: true })
    expect(rows[0].provider).not.toBeNull()
    expect(rows[1]).toMatchObject({ providerId: 'codex', pinned: false, provider: null })
  })

  it('attaches snapshots to configured providers even when they are not pinned', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: {
        ...emptyRateLimits(),
        grok: provider('ok', 'grok', { weekly: window({ windowMinutes: 10080 }) })
      },
      settings: usageSettings(),
      statusBarItems: [] as StatusBarItem[],
      detectedAgentIds: ALL_AGENTS
    })

    const grok = rows.find((row) => row.providerId === 'grok')
    expect(grok).toMatchObject({ pinned: false })
    expect(grok?.provider).toMatchObject({ provider: 'grok', status: 'ok' })
  })

  it('keeps unconfigured providers as plain toggle rows without a snapshot', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: {
        ...emptyRateLimits(),
        codex: provider('unavailable', 'codex')
      },
      settings: usageSettings(),
      statusBarItems: ['codex'] as StatusBarItem[],
      detectedAgentIds: ALL_AGENTS
    })

    const codex = rows.find((row) => row.providerId === 'codex')
    expect(codex).toMatchObject({ pinned: true, provider: null })
  })

  it('keeps configured providers listed even when PATH detection misses the CLI', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: {
        ...emptyRateLimits(),
        claude: provider('ok', 'claude', { session: window() }),
        minimax: provider('ok', 'minimax', { session: window() })
      },
      settings: usageSettings(),
      statusBarItems: [] as StatusBarItem[],
      detectedAgentIds: []
    })

    // The menu is an on-demand lookup: configured Claude stays summarized
    // despite the missing CLI, alongside the ungated cookie/web providers.
    expect(rows.map((row) => row.providerId)).toEqual(['claude', 'opencode-go', 'minimax'])
  })

  it('hides only unconfigured rows for CLI providers missing from PATH', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: emptyRateLimits(),
      settings: usageSettings(),
      statusBarItems: ['claude'] as StatusBarItem[],
      detectedAgentIds: []
    })

    // Unconfigured CLI providers (Claude, Codex, …) would be dead toggles, so
    // PATH gating still trims them; cookie/web providers are never gated.
    expect(rows.map((row) => row.providerId)).toEqual(['opencode-go', 'minimax'])
  })

  it('keeps providers listed before PATH detection settles', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: emptyRateLimits(),
      settings: usageSettings(),
      statusBarItems: [] as StatusBarItem[],
      detectedAgentIds: null
    })

    expect(rows.map((row) => row.providerId)).toEqual([...USAGE_SUMMARY_PROVIDER_ORDER])
  })

  it('includes a pending snapshot for providers with durable settings but no data yet', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: emptyRateLimits(),
      settings: usageSettings({ minimaxCookieConfigured: true }),
      statusBarItems: [] as StatusBarItem[],
      detectedAgentIds: ALL_AGENTS
    })

    const minimax = rows.find((row) => row.providerId === 'minimax')
    expect(minimax?.provider).toMatchObject({ provider: 'minimax', status: 'fetching' })
  })

  it('keeps transiently failing providers attached so their error state stays visible', () => {
    const rows = getUsageSummaryMenuRows({
      rateLimits: {
        ...emptyRateLimits(),
        codex: provider('error', 'codex', { error: 'network unreachable' })
      },
      settings: usageSettings(),
      statusBarItems: [] as StatusBarItem[],
      detectedAgentIds: ALL_AGENTS
    })

    const codex = rows.find((row) => row.providerId === 'codex')
    expect(codex?.provider).toMatchObject({ provider: 'codex', status: 'error' })
  })
})

describe('getUsageSummarySegments', () => {
  it('orders canonical windows session → weekly → fable and clamps percents', () => {
    const segments = getUsageSummarySegments(
      provider('ok', 'opencode-go', {
        session: window({ usedPercent: 5 }),
        weekly: window({ usedPercent: 18, windowMinutes: 10080 }),
        fableWeekly: window({ usedPercent: 150, windowMinutes: 10080 })
      })
    )

    expect(segments.map((segment) => segment.key)).toEqual(['session', 'weekly', 'fableWeekly'])
    expect(segments.map((segment) => segment.usedPct)).toEqual([5, 18, 100])
    expect(segments.every((segment) => segment.name === null)).toBe(true)
  })

  it('shows monthly only when it is the sole window, mirroring the bar chip', () => {
    const withSession = getUsageSummarySegments(
      provider('ok', 'opencode-go', {
        session: window({ usedPercent: 5 }),
        monthly: window({ usedPercent: 60, windowMinutes: 43200 })
      })
    )
    expect(withSession.map((segment) => segment.key)).toEqual(['session'])

    const monthlyOnly = getUsageSummarySegments(
      provider('ok', 'grok', {
        monthly: window({ usedPercent: 60, windowMinutes: 43200 })
      })
    )
    expect(monthlyOnly.map((segment) => segment.key)).toEqual(['monthly'])
  })

  it('puts named buckets first and keeps the weekly window last for bucketed providers', () => {
    const segments = getUsageSummarySegments(
      provider('ok', 'gemini', {
        buckets: [
          { ...window({ usedPercent: 40 }), name: 'Pro' },
          { ...window({ usedPercent: 55 }), name: 'Flash' }
        ],
        weekly: window({ usedPercent: 10, windowMinutes: 10080 })
      })
    )

    expect(segments.map((segment) => [segment.key, segment.name])).toEqual([
      ['bucket-Pro', 'Pro'],
      ['bucket-Flash', 'Flash'],
      ['weekly', null]
    ])
  })

  it('returns no segments for a pending or windowless snapshot', () => {
    expect(getUsageSummarySegments(provider('fetching', 'claude'))).toEqual([])
    expect(getUsageSummarySegments(provider('error', 'claude'))).toEqual([])
  })
})
