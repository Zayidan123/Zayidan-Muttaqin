import type { NextRequest } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'

/**
 * Server-side admin authentication helpers.
 *
 * Design rules:
 * - The admin password lives ONLY in server environment variables
 *   (ADMIN_PASSWORD or ADMIN_SESSION_SECRET). It is never embedded in
 *   client-side code or committed to the repository.
 * - If no secret is configured, authentication FAILS CLOSED (deny all).
 * - Sessions are stateless HMAC-signed tokens stored in an httpOnly cookie.
 * - A Bearer password header is still accepted for programmatic API access.
 */

export const ADMIN_SESSION_COOKIE = '***'
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000 // 12 hours

function getSecret(): string | null {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null
}

/** Constant-time password verification against ADMIN_PASSWORD. */
export function verifyAdminPassword(password: string): boolean {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected) return false // fail closed: no password configured
  if (typeof password !== 'string' || password.length === 0) return false
  const a = Buffer.from(password)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** Create a signed session token: base64url(`${expiryEpochMs}.${hmac}`) */
export function createSessionToken(): string {
  const secret = getSecret()
  if (!secret) throw new Error('No admin secret configured (ADMIN_PASSWORD / ADMIN_SESSION_SECRET)')
  const exp = Date.now() + SESSION_MAX_AGE_MS
  const sig = createHmac('sha256', secret).update(String(exp)).digest('hex')
  return Buffer.from(`${exp}.${sig}`, 'utf8').toString('base64url')
}

/** Verify a session token's signature and expiry. */
export function verifySessionToken(token: string): boolean {
  const secret = getSecret()
  if (!secret) return false
  try {
    const payload = Buffer.from(token, 'base64url').toString('utf8')
    const dot = payload.lastIndexOf('.')
    if (dot <= 0) return false
    const expStr = payload.slice(0, dot)
    const sig = payload.slice(dot + 1)
    const exp = Number(expStr)
    if (!Number.isFinite(exp) || exp < Date.now()) return false
    const expectedSig = createHmac('sha256', secret).update(expStr).digest('hex')
    const a = Buffer.from(sig)
    const b = Buffer.from(expectedSig)
    if (a.length !== b.length) return false
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function parseCookies(request: NextRequest): Record<string, string> {
  const header = request.headers.get('cookie')
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim())
  }
  return out
}

/**
 * True if the request is an authenticated admin:
 * valid session cookie OR valid Bearer password.
 */
export function isAdminRequest(request: NextRequest): boolean {
  const cookies = parseCookies(request)
  const session = cookies[ADMIN_SESSION_COOKIE]
  if (session && verifySessionToken(session)) return true

  const auth = request.headers.get('authorization')
  if (auth?.startsWith('Bearer ')) {
    return verifyAdminPassword(auth.slice(7))
  }
  return false
}

/** Cookie options for the admin session (httpOnly + secure + sameSite). */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_MAX_AGE_MS / 1000,
  }
}