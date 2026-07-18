import type { ProviderRateLimits } from '../../shared/rate-limit-types'
import {
  fetchAntigravityCodeAssist,
  fetchAntigravityModels,
  fetchAntigravityQuotaSummary,
  refreshAntigravityAccessToken
} from './antigravity-api-client'
import {
  hasAntigravityAuthConfigured,
  isAntigravityTokenExpired,
  readAntigravityCredentials,
  type AntigravityCredentials,
  type AntigravityCredentialsReadResult
} from './antigravity-credentials'
import { buildAntigravityRateLimitsFromQuota } from './antigravity-quota-aggregation'

export {
  fetchAntigravityCodeAssist,
  fetchAntigravityModels,
  fetchAntigravityQuotaSummary,
  refreshAntigravityAccessToken
} from './antigravity-api-client'

function unavailable(error: string, extras?: Partial<ProviderRateLimits>): ProviderRateLimits {
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    buckets: [],
    updatedAt: Date.now(),
    error,
    status: 'unavailable',
    ...extras
  }
}

function errored(error: string, extras?: Partial<ProviderRateLimits>): ProviderRateLimits {
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    buckets: [],
    updatedAt: Date.now(),
    error,
    status: 'error',
    ...extras
  }
}

async function resolveAccessToken(
  credentials: AntigravityCredentials
): Promise<{ accessToken: string; refreshed: boolean } | { error: string }> {
  let accessToken = credentials.accessToken
  let refreshed = false
  if (isAntigravityTokenExpired(credentials.expiry)) {
    const fresh = await refreshAntigravityAccessToken(credentials.refreshToken)
    if (fresh) {
      accessToken = fresh
      refreshed = true
    }
    // Why: still try stored access_token if refresh is unavailable (no client env).
  }
  if (!accessToken) {
    return { error: 'Antigravity access token missing' }
  }
  return { accessToken, refreshed }
}

async function syncQuota(
  accessToken: string,
  projectId: string | null
): Promise<ProviderRateLimits | { unauthorized: true } | { error: string }> {
  const summary = await fetchAntigravityQuotaSummary(accessToken, projectId)
  const modelsResult = await fetchAntigravityModels(accessToken, projectId)
  if ('errorStatus' in modelsResult) {
    if (modelsResult.errorStatus === 401) {
      return { unauthorized: true }
    }
    // Models failure is hard when summary is also missing.
    if (!summary) {
      return { error: `Antigravity quota API failed (HTTP ${modelsResult.errorStatus})` }
    }
    return buildAntigravityRateLimitsFromQuota({ summary, models: null })
  }
  return buildAntigravityRateLimitsFromQuota({
    summary,
    models: modelsResult
  })
}

export async function fetchAntigravityRateLimits(options?: {
  credentialsReadResult?: AntigravityCredentialsReadResult
}): Promise<ProviderRateLimits> {
  const credRead = options?.credentialsReadResult ?? (await readAntigravityCredentials())

  if (credRead.status === 'unsupported') {
    return unavailable(
      'Antigravity usage is only available on Windows (Credential Manager gemini:antigravity)'
    )
  }
  if (credRead.status === 'missing') {
    return unavailable('Antigravity login not found — sign in to Antigravity first')
  }
  if (credRead.status === 'error') {
    return errored(credRead.error)
  }

  try {
    const tokenResult = await resolveAccessToken(credRead.credentials)
    if ('error' in tokenResult) {
      return errored(tokenResult.error, {
        usageMetadata: {
          failureKind: 'missing-credentials',
          credentialSource: 'windows-credential-manager'
        }
      })
    }

    let accessToken = tokenResult.accessToken
    let { projectId } = await fetchAntigravityCodeAssist(accessToken)
    let result = await syncQuota(accessToken, projectId)

    if ('unauthorized' in result && result.unauthorized) {
      const fresh = await refreshAntigravityAccessToken(credRead.credentials.refreshToken)
      if (!fresh) {
        return errored('Antigravity token refresh failed — sign in to Antigravity again', {
          usageMetadata: {
            failureKind: 'stale-token',
            credentialSource: 'windows-credential-manager'
          }
        })
      }
      accessToken = fresh
      ;({ projectId } = await fetchAntigravityCodeAssist(accessToken))
      result = await syncQuota(accessToken, projectId)
      if ('unauthorized' in result && result.unauthorized) {
        return errored('Antigravity quota API unauthorized after refresh', {
          usageMetadata: {
            failureKind: 'stale-token',
            credentialSource: 'windows-credential-manager'
          }
        })
      }
    }

    if ('error' in result && !('status' in result)) {
      return errored(result.error, {
        usageMetadata: {
          failureKind: 'server',
          credentialSource: 'windows-credential-manager'
        }
      })
    }

    return result as ProviderRateLimits
  } catch (err) {
    return errored(err instanceof Error ? err.message : 'Unknown Antigravity usage error', {
      usageMetadata: {
        failureKind: 'network',
        credentialSource: 'windows-credential-manager'
      }
    })
  }
}

export function probeAntigravityAuthConfigured(result: AntigravityCredentialsReadResult): boolean {
  return hasAntigravityAuthConfigured(result)
}
