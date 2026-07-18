import type { ProviderRateLimits } from '../../../../shared/rate-limit-types'
import type { StatusBarItem, TuiAgent } from '../../../../shared/types'
import { clampUsedPercent } from '../../../../shared/usage-percentage-display'
import { isStatusBarItemAvailable } from './status-bar-agent-gating'
import {
  getVisibleUsageProvider,
  type UsageProviderSettings
} from './status-bar-provider-visibility'

export type UsageSummaryProviderId = ProviderRateLimits['provider']

// Why: matches the order the provider meters render in the status bar itself,
// so the right-click summary reads left-to-right like the bar does.
export const USAGE_SUMMARY_PROVIDER_ORDER: readonly UsageSummaryProviderId[] = [
  'claude',
  'codex',
  'gemini',
  'antigravity',
  'opencode-go',
  'kimi',
  'minimax',
  'grok'
]

export type UsageSummaryMenuRow = {
  providerId: UsageSummaryProviderId
  /** Usage snapshot when the provider is configured; null for a plain toggle row. */
  provider: ProviderRateLimits | null
  pinned: boolean
}

/**
 * Rows for the status-bar context menu's usage section.
 *
 * Why: every supported provider stays listed as a pin toggle (like the
 * original plain menu), and *configured* providers additionally carry their
 * snapshot so the row can show an inline usage summary — pinned or not. That
 * keeps the bar minimal while right-click still answers "how are all my
 * agents doing". PATH gating only trims unconfigured rows: the bar
 * self-prunes missing CLIs because it's always-on surface noise, but the
 * menu is an on-demand lookup, so a configured provider stays summarized
 * even when its CLI isn't detected.
 */
export function getUsageSummaryMenuRows(args: {
  rateLimits: Record<UsageSummaryProviderId, ProviderRateLimits | null>
  settings: Partial<UsageProviderSettings> | null | undefined
  statusBarItems: StatusBarItem[]
  detectedAgentIds: TuiAgent[] | null
}): UsageSummaryMenuRow[] {
  const { rateLimits, settings, statusBarItems, detectedAgentIds } = args
  const rows: UsageSummaryMenuRow[] = []
  for (const providerId of USAGE_SUMMARY_PROVIDER_ORDER) {
    const provider = getVisibleUsageProvider(providerId, rateLimits[providerId] ?? null, settings)
    if (
      provider === null &&
      !isStatusBarItemAvailable(providerId as StatusBarItem, detectedAgentIds)
    ) {
      continue
    }
    rows.push({
      providerId,
      provider,
      pinned: statusBarItems.includes(providerId as StatusBarItem)
    })
  }
  return rows
}

export type UsageSummarySegment = {
  key: string
  /** Bucket name for bucketed providers (Gemini); null for canonical windows. */
  name: string | null
  usedPct: number
  resetsAt: number | null
  windowMinutes: number
}

/**
 * Compact per-window segments for a provider's summary line, in canonical
 * order (session → weekly → fable → monthly; buckets first for Gemini).
 * Mirrors getWindowSections() in tooltip.tsx but carries the raw fields the
 * menu line needs instead of translated section titles.
 */
export function getUsageSummarySegments(provider: ProviderRateLimits): UsageSummarySegment[] {
  const toSegment = (
    key: string,
    window: ProviderRateLimits['session'],
    name: string | null = null
  ): UsageSummarySegment | null => {
    if (!window) {
      return null
    }
    return {
      key,
      name,
      usedPct: clampUsedPercent(window.usedPercent),
      resetsAt: window.resetsAt,
      windowMinutes: window.windowMinutes
    }
  }

  if (provider.buckets?.length) {
    const segments = provider.buckets
      .map((bucket) => toSegment(`bucket-${bucket.name}`, bucket, bucket.name))
      .filter((segment): segment is UsageSummarySegment => segment !== null)
    const weekly = toSegment('weekly', provider.weekly)
    if (weekly) {
      segments.push(weekly)
    }
    return segments
  }

  return [
    toSegment('session', provider.session),
    toSegment('weekly', provider.weekly),
    toSegment('fableWeekly', provider.fableWeekly ?? null),
    // Why: mirrors the bar chip — monthly shows only when it's the sole window
    // (Grok unified billing); otherwise it stays tooltip-only so the row
    // doesn't get cluttered (ProviderSegment in StatusBar).
    provider.monthly && !provider.session && !provider.weekly
      ? toSegment('monthly', provider.monthly)
      : null
  ].filter((segment): segment is UsageSummarySegment => segment !== null)
}
