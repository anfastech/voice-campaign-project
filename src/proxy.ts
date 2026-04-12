import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Static/API routes — no auth needed
  if (
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/webhooks') ||
    pathname.startsWith('/api/cron') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon')
  ) {
    return NextResponse.next()
  }

  // Check JWT token
  const isSecure = req.nextUrl.protocol === 'https:'
  const token = await getToken({
    req,
    secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
    secureCookie: isSecure,
  })

  // Login page — redirect to dashboard if already authenticated
  if (pathname === '/login') {
    if (token) {
      const role = token.role as string
      const dest = role === 'client' ? '/client/dashboard' : '/analytics'
      return NextResponse.redirect(new URL(dest, req.url))
    }
    return NextResponse.next()
  }

  // /admin → redirect to unified /login
  if (pathname === '/admin') {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  // Not logged in → redirect to login
  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const role = token.role as string

  // Root → redirect based on role
  if (pathname === '/') {
    const dest = role === 'client' ? '/client/dashboard' : '/analytics'
    return NextResponse.redirect(new URL(dest, req.url))
  }

  // Client trying to access admin routes
  if (role === 'client' && !pathname.startsWith('/client') && !pathname.startsWith('/api/client') && !pathname.startsWith('/api/auth')) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    return NextResponse.redirect(new URL('/client/dashboard', req.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
