import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isAntigravityTokenExpired,
  parseAntigravityCredentialBlob,
  readAntigravityCredentials
} from './antigravity-credentials'

describe('parseAntigravityCredentialBlob', () => {
  it('parses Antigravity 4.x credential JSON', () => {
    const creds = parseAntigravityCredentialBlob(
      JSON.stringify({
        token: {
          access_token: 'ya29.access',
          refresh_token: '1//refresh',
          expiry: '2026-07-18T12:00:00Z'
        },
        auth_method: 'oauth'
      })
    )
    expect(creds).toEqual({
      accessToken: 'ya29.access',
      refreshToken: '1//refresh',
      expiry: '2026-07-18T12:00:00Z'
    })
  })

  it('rejects invalid blobs', () => {
    expect(parseAntigravityCredentialBlob('not-json')).toBeNull()
    expect(parseAntigravityCredentialBlob('{}')).toBeNull()
    expect(
      parseAntigravityCredentialBlob(JSON.stringify({ token: { access_token: 'x' } }))
    ).toBeNull()
  })
})

describe('isAntigravityTokenExpired', () => {
  it('treats missing and unparseable expiry as expired', () => {
    expect(isAntigravityTokenExpired(null)).toBe(true)
    expect(isAntigravityTokenExpired('not-a-date')).toBe(true)
  })

  it('applies a 15-minute skew', () => {
    const now = Date.parse('2026-07-18T12:00:00.000Z')
    expect(isAntigravityTokenExpired('2026-07-18T12:10:00.000Z', now)).toBe(true)
    expect(isAntigravityTokenExpired('2026-07-18T12:20:00.000Z', now)).toBe(false)
  })
})

describe('readAntigravityCredentials', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('returns unsupported off Windows', async () => {
    const original = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    try {
      await expect(readAntigravityCredentials()).resolves.toEqual({ status: 'unsupported' })
    } finally {
      Object.defineProperty(process, 'platform', { value: original })
    }
  })
})
