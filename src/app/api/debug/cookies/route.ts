import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'

export async function GET(req: NextRequest) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || 'dev-secret-change-in-production'

  // List all cookies
  const allCookies: Record<string, string> = {}
  req.cookies.getAll().forEach((c) => {
    allCookies[c.name] = c.value.slice(0, 30) + '...'
  })

  // Try getToken with default settings
  let tokenDefault = null
  let tokenDefaultErr = null
  try {
    tokenDefault = await getToken({ req, secret })
  } catch (err) {
    tokenDefaultErr = err instanceof Error ? err.message : String(err)
  }

  // Try getToken with secureCookie: true
  let tokenSecure = null
  let tokenSecureErr = null
  try {
    tokenSecure = await getToken({ req, secret, secureCookie: true })
  } catch (err) {
    tokenSecureErr = err instanceof Error ? err.message : String(err)
  }

  // Try getToken with secureCookie: false
  let tokenInsecure = null
  let tokenInsecureErr = null
  try {
    tokenInsecure = await getToken({ req, secret, secureCookie: false })
  } catch (err) {
    tokenInsecureErr = err instanceof Error ? err.message : String(err)
  }

  // Try specific cookie names
  let tokenAuthjs = null
  try {
    tokenAuthjs = await getToken({ req, secret, cookieName: 'authjs.session-token' })
  } catch { /* */ }

  let tokenSecureAuthjs = null
  try {
    tokenSecureAuthjs = await getToken({ req, secret, cookieName: '__Secure-authjs.session-token' })
  } catch { /* */ }

  let tokenNextAuth = null
  try {
    tokenNextAuth = await getToken({ req, secret, cookieName: 'next-auth.session-token' })
  } catch { /* */ }

  let tokenSecureNextAuth = null
  try {
    tokenSecureNextAuth = await getToken({ req, secret, cookieName: '__Secure-next-auth.session-token' })
  } catch { /* */ }

  return NextResponse.json({
    requestUrl: req.url,
    protocol: req.nextUrl.protocol,
    cookies: allCookies,
    cookieCount: Object.keys(allCookies).length,
    getToken: {
      default: tokenDefault ? { userId: tokenDefault.userId, role: tokenDefault.role, email: tokenDefault.email } : tokenDefaultErr || 'null',
      secureCookie_true: tokenSecure ? { userId: tokenSecure.userId, role: tokenSecure.role } : tokenSecureErr || 'null',
      secureCookie_false: tokenInsecure ? { userId: tokenInsecure.userId, role: tokenInsecure.role } : tokenInsecureErr || 'null',
      cookieName_authjs: tokenAuthjs ? 'found' : 'null',
      cookieName_secure_authjs: tokenSecureAuthjs ? 'found' : 'null',
      cookieName_nextauth: tokenNextAuth ? 'found' : 'null',
      cookieName_secure_nextauth: tokenSecureNextAuth ? 'found' : 'null',
    },
  })
}
