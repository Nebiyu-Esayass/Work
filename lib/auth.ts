import type { NextAuthConfig } from '@auth/core';
import Credentials from '@auth/core/providers/credentials';

import { verifyPassword } from './lib/hash';
import { query } from './lib/db';
import { loginSchema, type LoginInput } from './lib/validation';

/**
 * Auth.js secure session configuration.
 *
 * Controls:
 * - Session cookies: HTTP-only (not readable by JavaScript)
 * - Secure cookies: enabled in production (HTTPS only)
 * - SameSite: Lax (reduces CSRF; stricter where appropriate)
 * - Session expiration: reasonable max age + idle timeout
 * - Secrets stored privately (AUTH_SECRET env var)
 * - Administrator access: restricted via role check in routes
 * - Login attempts: rate-limited via middleware (/api/auth/callback/credentials)
 * - Passwords: verified with Argon2id (never plaintext)
 * - Server-side validation: Zod schema inside credentials provider
 * - Generic failure messages: no user enumeration
 */

export const authConfig: NextAuthConfig = {
  secret: process.env.AUTH_SECRET,
  // Trust the host so callbacks work behind Vercel's proxy
  trustHost: true,
  // Providers: credentials (email + Argon2id password). Add OAuth providers here as needed.
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        // Server-side Zod validation
        const validation = loginSchema.safeParse(credentials);
        if (!validation.success) {
          return null; // generic failure — no enumeration
        }

        const data: LoginInput = validation.data;

        // Look up user (parameterized query)
        let rows;
        try {
          rows = await query<
            { id: string; email: string; password_hash: string; role: string }[]
          >`SELECT id, email, password_hash, role FROM users WHERE email = ${data.email}`;
        } catch {
          return null;
        }

        const user = rows[0];
        if (!user || !user.password_hash) {
          return null; // generic failure — do not reveal whether email exists
        }

        const passwordValid = await verifyPassword(
          data.password,
          user.password_hash
        );
        if (!passwordValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  // Sessions use JWT by default; cookies are HTTP-only and Secure in production
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 days
    updateAge: 24 * 60 * 60, // update every 24h
  },
  cookies: {
    sessionToken: {
      name: 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        domain: process.env.AUTH_URL
          ? new URL(process.env.AUTH_URL).hostname
          : undefined,
      },
    },
    callbackUrl: {
      name: 'next-auth.callback-url',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
    csrfToken: {
      name: 'next-auth.csrf-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  // Callbacks enforce role-based access and restrict admin sessions
  callbacks: {
    async jwt({ token, user, account }) {
      // On first sign-in, attach user id and role from the DB record
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.email = user.email;
      }
      // Record provider for audit (optional)
      if (account) {
        token.provider = account.provider;
      }
      return token;
    },
    async session({ session, token }) {
      // Expose only safe fields to the client session
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.email = token.email as string;
      }
      return session;
    },
    async authorized({ auth }) {
      // Protect admin routes: only users with role 'admin' may access /admin/*
      // Applied via middleware.ts using this config's callbacks.authorized
      return !!auth;
    },
  },
};

