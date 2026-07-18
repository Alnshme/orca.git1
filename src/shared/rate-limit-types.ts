export type RateLimitWindow = {
  /** Percentage of the window consumed (0–100). */
  usedPercent: number
  /** Window duration in minutes: 300 (5h) or 10080 (7d). */
  windowMinutes: number
  /** Unix ms timestamp when the window resets, if known. */
  resetsAt: number | null
  /** Human-readable reset description, e.g. "2:30 PM" or "Thu". */
  resetDescription: string | null
}

export type ProviderRateLimitStatus = 'idle' | 'fetching' | 'ok' | 'error' | 'unavailable'

/**
 * Pay-as-you-go / overage balance that a plan spends into once its included
 * usage windows are exhausted (Claude "usage credits", OpenCode Go "Zen
 * balance"). Two shapes share these fields: a capped balance with a monthly
 * spend limit (Claude — `spendLimit`/`spentPercent` set) and an uncapped raw
 * balance (OpenCode Go — only `balance` set).
 */
export type ExtraUsageBalance = {
  /**
   * Current spendable balance — a currency amount (major units) when `unit` is
   * "currency", or a unitless credit count when `unit` is "credits".
   */
  balance: number
  /** How `balance` is denominated: a currency amount or a plain credit count. */
  unit: 'currency' | 'credits'
  /** True when the balance is effectively unlimited (render "Unlimited"). */
  unlimited: boolean
  /** ISO 4217 currency code; only meaningful when `unit` is "currency". */
  currencyCode: string
  /** Whether the provider can currently spend into this balance. */
  enabled: boolean
  /** Machine-readable reason spending is unavailable (e.g. "out_of_credits"), or null. */
  disabledReason: string | null
  /** Amount spent against the monthly cap this period (major units); null when uncapped. */
  spent: number | null
  /** Monthly spend cap in major units; null when uncapped (raw balance only). */
  spendLimit: number | null
  /** Percent of the monthly cap spent (0–100); null when uncapped. */
  spentPercent: number | null
  /** Unix ms timestamp when the cap resets, if known. */
  resetsAt: number | null
}

export type RateLimitBucket = RateLimitWindow & {
  name: string
}

export type UsageRateLimitSource = 'oauth' | 'cli' | 'web'

export type UsageRateLimitFailureKind =
  | 'missing-credentials'
  | 'stale-token'
  | 'refreshable-credentials-without-token'
  | 'delegated-refresh-required'
  | 'deferred-by-live-session'
  | 'keychain-unavailable'
  | 'missing-scope'
  | 'network'
  | 'server'
  | 'parse'
  | 'rate-limited'
  | 'cli-unavailable'
  | 'usage-unavailable'
  | 'unknown'

export type UsageRateLimitMetadata = {
  source?: UsageRateLimitSource
  attemptedSources?: UsageRateLimitSource[]
  failureKind?: UsageRateLimitFailureKind
  credentialSource?: string
  authProvenance?: string
  deferredByLiveClaudeSession?: boolean
  lastSuccessfulSource?: UsageRateLimitSource
}

export type ProviderRateLimits = {
  provider:
    | 'claude'
    | 'codex'
    | 'gemini'
    | 'opencode-go'
    | 'kimi'
    | 'minimax'
    | 'grok'
    | 'antigravity'
  /** 5-hour session window, null if not available. */
  session: RateLimitWindow | null
  /** 7-day weekly window, null if not available. */
  weekly: RateLimitWindow | null
  /** Claude Fable 7-day weekly window, null if not available. */
  fableWeekly?: RateLimitWindow | null
  /** 30-day monthly window (OpenCode Go, Grok unified billing), null if not available. */
  monthly?: RateLimitWindow | null
  /**
   * Overage / pay-as-you-go balance the plan spends into once its windows are
   * capped (Claude "extra usage" cap, OpenCode Go "Zen balance"), null when the
   * provider reports none or extra usage is disabled.
   */
  extraUsage?: ExtraUsageBalance | null
  /** Named per-model buckets (Gemini only). */
  buckets?: RateLimitBucket[]
  /** Available earned Codex rate-limit reset credits, if reported. */
  rateLimitResetCredits?: {
    availableCount: number
    /** Total earned reset credits, including spent or expired credits, if reported. */
    totalEarnedCount?: number
    /** Unix ms timestamp for the next available reset credit expiry, if reported. */
    nextExpiresAt?: number | null
    credits?: {
      status: string
      expiresAt: number | null
      grantedAt: number | null
    }[]
  } | null
  /** Unix ms timestamp of the last successful data update. */
  updatedAt: number
  /** Human-readable error message, null when status is 'ok'. */
  error: string | null
  status: ProviderRateLimitStatus
  usageMetadata?: UsageRateLimitMetadata
}

export type CodexRateLimitResetOutcome = 'reset' | 'nothingToReset' | 'noCredit' | 'alreadyRedeemed'

export type CodexRateLimitResetResult = {
  outcome: CodexRateLimitResetOutcome
  state: RateLimitState
}

export type RateLimitRuntimeTarget = {
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

export type InactiveAccountUsage = {
  accountId: string
  rateLimits: ProviderRateLimits | null
  updatedAt: number
  isFetching: boolean
}

export type GrokAccountStatus = {
  signedIn: boolean
  email: string | null
  teamId: string | null
  tokenFresh: boolean
  error: string | null
}

export type RateLimitState = {
  claude: ProviderRateLimits | null
  codex: ProviderRateLimits | null
  gemini: ProviderRateLimits | null
  opencodeGo: ProviderRateLimits | null
  kimi: ProviderRateLimits | null
  antigravity: ProviderRateLimits | null
  minimax: ProviderRateLimits | null
  grok: ProviderRateLimits | null
  /**
   * True when a MiniMax session cookie is persisted on disk. The cookie lives
   * outside GlobalSettings, so this flag is the durable signal that the
   * status bar uses to keep the MiniMax provider visible across reloads and
   * between snapshot refreshes.
   */
  minimaxCookieConfigured: boolean
  /** True when main finds a Grok CLI session file (~/.grok/auth.json or GROK_HOME). */
  grokAuthConfigured: boolean
  claudeTarget: RateLimitRuntimeTarget
  codexTarget: RateLimitRuntimeTarget
  inactiveClaudeAccounts: InactiveAccountUsage[]
  inactiveCodexAccounts: InactiveAccountUsage[]
}
