import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { applyRateLimit, loginRateLimit, generalRateLimit } from './lib/rate-limit';

/**
 * Next.js middleware.
 *
 * Security responsibilities:
 * 1. Security headers on every response (CSP, HSTS, X-Content-Type-Options,
 *    Referrer-Policy, X-Frame-Options).
 * 2. Rate limiting on sensitive operations (apply, login, general API).
 * 3. Origin / CSRF validation for state-changing requests.
 * 4. Protected route gating (admin routes require authenticated admin session).
 *
 * HTTPS + HSTS: Vercel enforces HTTPS automatically. HSTS header is included
 * below; enable only after confirming HTTPS works correctly (see security doc).
 */

const APPLY_LIMIT = 'apply';
const LOGIN_LIMIT = 'login';
const GENERAL_LIMIT = 'general';

function getIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    // Take the leftmost (client) IP from the chain
    return forwarded.split(',')[0].trim() || 'unknown';
  }
  return request.ip ?? 'unknown';
}

function isSecureOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('host');

  // Same-origin requests (no Origin/Referer) are allowed
  if (!origin && !referer) return true;

  const check = origin ?? referer ?? '';
  try {
    const url = new URL(check);
    return url.host === host;
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  const { pathname } = request.nextUrl;
  const ip = getIp(request);

  // ------------------------------------------------------------------
  // 1. Security headers on every response
  // ------------------------------------------------------------------
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // allow Tailwind inline styles if used
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join('; ');

  const isProduction = process.env.NODE_ENV === 'production';

  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Content-Security-Policy', csp);
  // HSTS — only enable in production once HTTPS is confirmed working
  if (isProduction) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload'
    );
  }

  // ------------------------------------------------------------------
  // 2. Rate limiting on sensitive operations
  // ------------------------------------------------------------------
  if (pathname.startsWith('/api/apply')) {
    const result = applyRateLimit(`${APPLY_LIMIT}:${ip}`);
    if (!result.allowed) {
      return NextResponse.json(
        { error: 'Too many application submissions. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil((result.resetAt - Date.now()) / 1000)) } }
      );
    }
  }

  if (pathname.startsWith('/api/auth/login') || pathname.startsWith('/api/auth/callback/credentials')) {
    const result = loginRateLimit(`${LOGIN_LIMIT}:${ip}`);
    if (!result.allowed) {
      return NextResponse.json(
        { error: 'Too many login attempts. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil((result.resetAt - Date.now()) / 1000)) } }
      );
    }
  }

  if (pathname.startsWith('/api/') && !pathname.startsWith('/api/apply') && !pathname.startsWith('/api/auth/')) {
    const result = generalRateLimit(`${GENERAL_LIMIT}:${ip}`);
    if (!result.allowed) {
      return NextResponse.json({ error: 'Too many requests.' }, { status: 429 });
    }
  }

  // ------------------------------------------------------------------
  // 3. CSRF / origin validation for state-changing requests
  // ------------------------------------------------------------------
  const method = request.method;
  const isStateChanging = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const isApiRoute = pathname.startsWith('/api/');

  if (isStateChanging && isApiRoute && !pathname.startsWith('/api/auth/')) {
    // Auth.js handles its own CSRF via csrfToken cookie; skip here
    if (!isSecureOrigin(request)) {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 400 });
    }
  }

  // ------------------------------------------------------------------
  // 4. Protected route gating (admin routes)
  // ------------------------------------------------------------------
  if (pathname.startsWith('/admin')) {
    const sessionToken = request.cookies.get('next-auth.session-token')?.value;
    if (!sessionToken) {
      return NextResponse.redirect(new URL('/login', request.url));
    }
    // Note: Full role validation happens in the route handler / server component
    // because middleware cannot easily decode the JWT without the signing secret
    // exposed. We gate presence here and enforce role in the handler.
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, robots.txt, sitemap.xml
     * - api/auth (Auth.js handles its own CSRF/cookies)
     */
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)',
  ],
};
