import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED_PAGE_PREFIXES = ["/admin", "/dashboard"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Redirect legacy /dashboard path to /admin
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    const adminUrl = new URL(
      pathname.replace(/^\/dashboard/, "/admin"),
      request.url
    );
    return NextResponse.redirect(adminUrl);
  }

  // Gate protected admin pages at the proxy layer; full session + allowlist
  // verification is also enforced server-side in every admin page & API route.
  if (PROTECTED_PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    const sessionToken =
      request.cookies.get("__Host-authjs.session-token")?.value ||
      request.cookies.get("authjs.session-token")?.value;

    if (!sessionToken) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
