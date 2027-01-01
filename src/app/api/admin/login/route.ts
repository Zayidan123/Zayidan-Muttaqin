import { NextRequest, NextResponse } from 'next/server'
import { strictRateLimit, getClientIp } from '@/lib/rate-limit'
import { verifyAdminPassword, createSessionToken, ADMIN_SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth'
import { z } from 'zod/v4'

const loginSchema = z.object({
  password: z.string().min(1).max(200),
})

/**
 * Admin login: verifies the password server-side and issues an
 * httpOnly session cookie. The password is never stored client-side.
 */
export async function POST(request: NextRequest) {
  const ip = getClientIp(request)

  // Strict rate limit on auth attempts (10/min per IP)
  const rl = strictRateLimit(`login:${ip}`)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil((rl.resetAt - Date.now()) / 1000)) },
      }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const parsed = loginSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  if (!verifyAdminPassword(parsed.data.password)) {
    // Generic message — do not reveal whether the password was correct
    return NextResponse.json({ error: 'Authentication failed' }, { status: 401 })
  }

  const token = createSessionToken()
  const response = NextResponse.json({ success: true })
  response.cookies.set(ADMIN_SESSION_COOKIE, token, sessionCookieOptions())
  return response
}

/** Disallow other methods. */
export async function GET() {
  return NextResponse.json({ error: 'Method not allowed' }, { status: 405 })
}