import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens } from "@drizzle/schema";
import { findUserByEmail, getRuntimeDb, isDatabaseConfigured } from "./db";
import { verifyPassword } from "./password";
import { isAdminEmailAllowed } from "./security";
import { loginSchema } from "./validation";
import { checkRateLimit } from "./rate-limit";

function buildProviders() {
  const providers: NextAuthConfig["providers"] = [];

  // OAuth provider (supports provider-managed MFA) when configured
  if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
    providers.push(
      Google({
        clientId: process.env.AUTH_GOOGLE_ID,
        clientSecret: process.env.AUTH_GOOGLE_SECRET,
        allowDangerousEmailAccountLinking: false,
      })
    );
  }

  // Optional local administrator credentials with Argon2id verification
  providers.push(
    Credentials({
      name: "Admin Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) {
          return null;
        }

        const { email, password } = parsed.data;
        const clientIp =
          request?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "unknown";

        const rl = await checkRateLimit("login-attempt", `${clientIp}:${email}`);
        if (!rl.allowed) {
          return null;
        }

        // Strict allowlist check before even querying password hash
        if (!isAdminEmailAllowed(email)) {
          return null;
        }

        const user = await findUserByEmail(email);
        if (!user || !user.passwordHash || user.role !== "admin") {
          return null;
        }

        const isValid = await verifyPassword(password, user.passwordHash);
        if (!isValid) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    })
  );

  return providers;
}

const adapter = isDatabaseConfigured()
  ? DrizzleAdapter(getRuntimeDb(), {
      usersTable: users,
      accountsTable: accounts,
      sessionsTable: sessions,
      verificationTokensTable: verificationTokens,
    })
  : undefined;

export const authConfig: NextAuthConfig = {
  adapter,
  providers: buildProviders(),
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 12, // 12 hours for admin sessions
    updateAge: 60 * 60, // 1 hour
  },
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === "production"
          ? "__Host-authjs.session-token"
          : "authjs.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
  },
  callbacks: {
    async signIn({ user }) {
      // Disable public registration/sign-in: only allowlisted administrator emails may sign in
      if (!isAdminEmailAllowed(user?.email)) {
        return false;
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.role =
          (user as { role?: string }).role === "admin" ||
          isAdminEmailAllowed(user.email)
            ? "admin"
            : "user";
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = String(token.id || "");
        (session.user as { role?: string }).role =
          token.role === "admin" && isAdminEmailAllowed(session.user.email)
            ? "admin"
            : "user";
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  secret: process.env.AUTH_SECRET,
  trustHost: true,
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);

/**
 * Server-side authorization helper for protected admin pages and route handlers.
 */
export async function requireAdminSession() {
  const session = await auth();
  if (!session?.user?.email) {
    return null;
  }
  const role = (session.user as { role?: string }).role;
  if (role !== "admin" || !isAdminEmailAllowed(session.user.email)) {
    return null;
  }
  return session;
}

export function isOAuthGoogleConfigured(): boolean {
  return Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
}
