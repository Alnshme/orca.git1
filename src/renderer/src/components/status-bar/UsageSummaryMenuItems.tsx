import * as React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { DropdownMenuCheckboxItem, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useAppStore } from '../../store'
import type { ProviderRateLimits } from '../../../../shared/rate-limit-types'
import {
  getDisplayedUsagePercentage,
  normalizeUsagePercentageDisplay,
  type UsagePercentageDisplay
} from '../../../../shared/usage-percentage-display'
import { formatRateLimitWindowChipLabel } from '@/lib/window-label-formatter'
import { getProviderDisplayName, getProviderUsageStatusLabel, ProviderIcon } from './tooltip'
import { formatUsagePercentageLabel } from './usage-percentage-label'
import {
  getUsageSummarySegments,
  type UsageSummaryMenuRow,
  type UsageSummaryProviderId,
  type UsageSummarySegment
} from './usage-summary-menu-model'

function segmentText(segment: UsageSummarySegment, display: UsagePercentageDisplay): string {
  const pct = formatUsagePercentageLabel(segment.usedPct, display)
  if (segment.name) {
    return `${segment.name} ${pct} ${formatRateLimitWindowChipLabel({ windowMinutes: segment.windowMinutes, resetsAt: segment.resetsAt })}`
  }
  // Why: Fable keeps its name label; other windows share the bar's chip
  // formatter — countdown when resetsAt is known, else the window-duration
  // tag — so the menu reads exactly like the pinned meters.
  if (segment.key === 'fableWeekly') {
    return `${pct} ${translate('auto.components.status.bar.StatusBar.a79c64f87e', 'Fable')}`
  }
  return `${pct} ${formatRateLimitWindowChipLabel({ windowMinutes: segment.windowMinutes, resetsAt: segment.resetsAt })}`
}

function UsageSummaryInline({
  provider,
  display
}: {
  provider: ProviderRateLimits
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const segments = getUsageSummarySegments(provider)

  if (segments.length === 0) {
    if (provider.status === 'error') {
      return (
        <span className="text-[11px] font-normal text-muted-foreground">
          {getProviderUsageStatusLabel(provider)}
        </span>
      )
    }
    if (provider.status === 'unavailable') {
      return (
        <span className="truncate text-[11px] font-normal text-muted-foreground">
          {provider.error ??
            translate('auto.components.status.bar.tooltip.1292d4f2ee', 'Unavailable')}
        </span>
      )
    }
    // Pending snapshot for a configured provider — data is on its way.
    return (
      <span className="animate-pulse text-[11px] font-normal text-muted-foreground">
        {translate('auto.components.status.bar.StatusBar.2483c60695', '···')}
      </span>
    )
  }

  // Why: the pinned bar shows one grey meter for the session window before
  // the text (MiniBar in StatusBar) — same dimensions/colors here, but the
  // fill follows the *displayed* percentage so the meter matches the number.
  const sessionSegment = segments.find((segment) => segment.key === 'session')

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-normal tabular-nums">
      {sessionSegment && (
        <span className="h-[6px] w-[48px] shrink-0 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full rounded-full bg-muted-foreground/40 transition-all duration-300"
            style={{
              width: `${getDisplayedUsagePercentage(sessionSegment.usedPct, display)}%`
            }}
          />
        </span>
      )}
      {segments.map((segment, index) => (
        <React.Fragment key={segment.key}>
          {index > 0 && <span className="text-muted-foreground/60">·</span>}
          <span className="whitespace-nowrap">{segmentText(segment, display)}</span>
        </React.Fragment>
      ))}
      {/* Why: same stale-data marker the bar meters use for error-with-data,
          plus screen-reader text so the state isn't visual-only. */}
      {provider.status === 'error' && (
        <>
          <span className="sr-only">{getProviderUsageStatusLabel(provider)}</span>
          <AlertTriangle aria-hidden className="size-2.5 text-muted-foreground/80" />
        </>
      )}
    </span>
  )
}

/**
 * Usage section of the status-bar context menu: one checkbox row per
 * supported provider — *configured* providers (pinned or not) get a compact
 * usage summary styled like the pinned bar meters, unconfigured ones stay
 * plain toggle rows — plus a refresh action. Right-click answers "how are
 * all my agents doing" while the bar stays limited to the pinned few.
 */
export function UsageSummaryMenuItems({
  rows,
  onToggle,
  onRefresh,
  refreshing = false
}: {
  rows: UsageSummaryMenuRow[]
  onToggle: (providerId: UsageSummaryProviderId) => void
  onRefresh: () => void
  refreshing?: boolean
}): React.JSX.Element {
  const display = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )

  return (
    <>
      {rows.map((row) => (
        <DropdownMenuCheckboxItem
          key={row.providerId}
          checked={row.pinned}
          onCheckedChange={() => onToggle(row.providerId)}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <ProviderIcon provider={row.providerId} />
            {/* Why: stats hug the name (like the pinned bar's icon → meter →
                text flow) instead of a fixed column or right alignment. */}
            {getProviderDisplayName(row.providerId)}
            {row.provider ? <UsageSummaryInline provider={row.provider} display={display} /> : null}
          </span>
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuItem
        disabled={refreshing}
        onSelect={(event) => {
          // Why: keep the menu open so the refreshed numbers update in place.
          event.preventDefault()
          onRefresh()
        }}
      >
        <RefreshCw className={refreshing ? 'animate-spin' : ''} />
        {translate('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')}
      </DropdownMenuItem>
    </>
  )
}
