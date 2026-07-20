import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../../shared/rate-limit-types'
import type { UsageSummaryMenuRow } from './usage-summary-menu-model'

vi.mock('@/i18n/i18n', () => ({
  i18n: { language: 'en' },
  translate: (_key: string, fallback: string, values?: Record<string, string>) => {
    let result = fallback
    for (const [key, value] of Object.entries(values ?? {})) {
      result = result.replace(`{{${key}}}`, value)
    }
    return result
  }
}))

vi.mock('@/lib/agent-catalog', () => ({
  AgentIcon: () => null
}))

const mocks = vi.hoisted(() => ({
  usagePercentageDisplay: 'used' as 'used' | 'remaining',
  checkboxItems: [] as { checked: boolean; onCheckedChange: () => void }[],
  menuItems: [] as {
    disabled?: boolean
    onSelect?: (event: { preventDefault: () => void }) => void
  }[]
}))

vi.mock('../../store', () => ({
  useAppStore: (selector: (state: { usagePercentageDisplay: 'used' | 'remaining' }) => unknown) =>
    selector({ usagePercentageDisplay: mocks.usagePercentageDisplay })
}))

vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenuCheckboxItem: (props: {
    checked: boolean
    onCheckedChange: () => void
    className?: string
    children: React.ReactNode
  }) => {
    mocks.checkboxItems.push({ checked: props.checked, onCheckedChange: props.onCheckedChange })
    return <div data-checked={props.checked}>{props.children}</div>
  },
  DropdownMenuItem: (props: {
    disabled?: boolean
    onSelect?: (event: { preventDefault: () => void }) => void
    className?: string
    children: React.ReactNode
  }) => {
    mocks.menuItems.push({ disabled: props.disabled, onSelect: props.onSelect })
    return <div>{props.children}</div>
  }
}))

// Why: formatResetDuration floors to whole minutes and Date.now() advances
// between fixture creation and render — a small buffer keeps offsets stable.
const RESET_BUFFER_MS = 30_000

function provider(overrides: Partial<ProviderRateLimits> = {}): ProviderRateLimits {
  return {
    provider: 'claude',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: null,
    status: 'ok',
    ...overrides
  }
}

function row(overrides: Partial<UsageSummaryMenuRow> = {}): UsageSummaryMenuRow {
  return {
    providerId: 'claude',
    provider: provider(),
    pinned: true,
    ...overrides
  }
}

async function renderRows(
  rows: UsageSummaryMenuRow[],
  options: { refreshing?: boolean } = {}
): Promise<string> {
  const { UsageSummaryMenuItems } = await import('./UsageSummaryMenuItems')
  return renderToStaticMarkup(
    <UsageSummaryMenuItems
      rows={rows}
      onToggle={() => {}}
      onRefresh={() => {}}
      refreshing={options.refreshing ?? false}
    />
  )
}

describe('UsageSummaryMenuItems', () => {
  beforeEach(() => {
    mocks.usagePercentageDisplay = 'used'
    mocks.checkboxItems = []
    mocks.menuItems = []
  })

  it('renders a refresh menu item that keeps the menu open so numbers update in place', async () => {
    const onRefresh = vi.fn()
    const { UsageSummaryMenuItems } = await import('./UsageSummaryMenuItems')
    const markup = renderToStaticMarkup(
      <UsageSummaryMenuItems rows={[row()]} onToggle={() => {}} onRefresh={onRefresh} />
    )

    expect(markup).toContain('Refresh usage data')
    expect(markup).not.toContain('animate-spin')
    expect(mocks.menuItems).toHaveLength(1)

    const preventDefault = vi.fn()
    mocks.menuItems[0].onSelect?.({ preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it('spins the refresh icon and disables the item while refreshing', async () => {
    const markup = await renderRows([row()], { refreshing: true })

    expect(markup).toContain('animate-spin')
    expect(mocks.menuItems[0].disabled).toBe(true)
  })

  it('lets stats hug the provider name instead of a fixed column or right alignment', async () => {
    const markup = await renderRows([row()])

    expect(markup).not.toContain('w-20')
    expect(markup).not.toContain('ml-auto')
  })

  it('renders countdowns like the pinned bar, with one neutral session meter matching the number', async () => {
    const markup = await renderRows([
      row({
        provider: provider({
          session: {
            usedPercent: 5,
            windowMinutes: 300,
            resetsAt: Date.now() + (3 * 60 + 3) * 60_000 + RESET_BUFFER_MS,
            resetDescription: null
          },
          weekly: {
            usedPercent: 18,
            windowMinutes: 10080,
            resetsAt: Date.now() + (4 * 60 + 13) * 60_000 + RESET_BUFFER_MS,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('Claude')
    expect(markup).toContain('5% used 3h 3m')
    expect(markup).toContain('18% used 4h 13m')
    // One meter for the session window, sized like the pinned bar's MiniBar,
    // filling by the displayed percentage — no color tiers.
    expect(markup).toContain('w-[48px]')
    expect(markup).toContain('width:5%')
    expect(markup).not.toContain('bg-green-500')
    expect(markup).not.toContain('bg-yellow-500')
    expect(markup).not.toContain('bg-red-500')
  })

  it('falls back to the window-duration tag when no reset time is known', async () => {
    const markup = await renderRows([
      row({
        provider: provider({
          weekly: {
            usedPercent: 18,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('18% used wk')
  })

  it('honors the remaining-percentage display preference in text and meter fill', async () => {
    mocks.usagePercentageDisplay = 'remaining'
    const markup = await renderRows([
      row({
        provider: provider({
          session: {
            usedPercent: 5,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('95% left 5h')
    expect(markup).toContain('width:95%')
  })

  it('omits the meter for providers without a session window, like the pinned bar', async () => {
    const markup = await renderRows([
      row({
        providerId: 'grok',
        provider: provider({
          provider: 'grok',
          weekly: {
            usedPercent: 26,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('26% used wk')
    expect(markup).not.toContain('w-[48px]')
  })

  it('labels monthly and Fable windows distinctly', async () => {
    const markup = await renderRows([
      row({
        providerId: 'opencode-go',
        provider: provider({
          provider: 'opencode-go',
          fableWeekly: {
            usedPercent: 42,
            windowMinutes: 10080,
            resetsAt: null,
            resetDescription: null
          },
          monthly: {
            usedPercent: 60,
            windowMinutes: 43200,
            resetsAt: null,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('42% used Fable')
    expect(markup).toContain('60% used 30d')
  })

  it('prefixes bucket segments with the bucket name', async () => {
    const markup = await renderRows([
      row({
        providerId: 'gemini',
        provider: provider({
          provider: 'gemini',
          buckets: [
            {
              name: 'Pro',
              usedPercent: 40,
              windowMinutes: 300,
              resetsAt: null,
              resetDescription: null
            }
          ]
        })
      })
    ])

    expect(markup).toContain('Pro 40% used 5h')
  })

  it('renders unconfigured providers as plain toggle rows without stats', async () => {
    const markup = await renderRows([
      row({ providerId: 'opencode-go', provider: null, pinned: false })
    ])

    expect(markup).toContain('OpenCode Go')
    expect(markup).not.toContain('%')
  })

  it('shows the provider error label when a configured provider fails without data', async () => {
    const markup = await renderRows([
      row({ provider: provider({ status: 'error', error: 'network unreachable' }) })
    ])

    expect(markup).toContain('Refresh failed')
  })

  it('shows the unavailable copy for a configured provider whose fetch is unavailable', async () => {
    const markup = await renderRows([
      row({ provider: provider({ status: 'unavailable', error: null }) })
    ])

    expect(markup).toContain('Unavailable')
  })

  it('shows a pending placeholder while the first snapshot is fetching', async () => {
    const markup = await renderRows([row({ provider: provider({ status: 'fetching' }) })])

    expect(markup).toContain('···')
  })

  it('marks stale data when the provider errors with windows still present', async () => {
    const markup = await renderRows([
      row({
        provider: provider({
          status: 'error',
          error: 'network unreachable',
          session: {
            usedPercent: 5,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          }
        })
      })
    ])

    expect(markup).toContain('5% used 5h')
    // Stale state is exposed as screen-reader text, not just the icon.
    expect(markup).toContain('sr-only')
    expect(markup).toContain('Refresh failed')
    expect(markup).toContain('size-2.5')
  })

  it('maps row pin state to the checkbox and forwards toggles per provider', async () => {
    const onToggle = vi.fn()
    const { UsageSummaryMenuItems } = await import('./UsageSummaryMenuItems')
    renderToStaticMarkup(
      <UsageSummaryMenuItems
        rows={[row({ pinned: true }), row({ providerId: 'grok', pinned: false })]}
        onToggle={onToggle}
        onRefresh={() => {}}
      />
    )

    expect(mocks.checkboxItems.map((item) => item.checked)).toEqual([true, false])
    mocks.checkboxItems[1].onCheckedChange()
    expect(onToggle).toHaveBeenCalledWith('grok')
  })
})
