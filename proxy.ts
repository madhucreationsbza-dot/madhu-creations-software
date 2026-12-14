import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { canAccessRoute, getDefaultLandingRoute } from "@/lib/permissions";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";

const PUBLIC_PATHS = [
  "/login",
  "/clinetinvoices",
  "/api/public",
  "/manifest.webmanifest",
  "/manifest.json",
  "/sw.js",
  "/icon",
  "/apple-icon",
  "/icons",
  "/api/auth/admin-login",
  "/api/auth/staff-login",
  "/api/auth/logout",
  "/api/auth/session",
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Strip browser no-cache headers in dev to keep Next.js cache warnings quiet
  let requestHeaders: Headers | undefined;
  const cacheControl = request.headers.get("cache-control");
  if (cacheControl && cacheControl.includes("no-cache")) {
    requestHeaders = new Headers(request.headers);
    requestHeaders.delete("cache-control");
    requestHeaders.delete("pragma");
  }

  const nextResponse = () =>
    requestHeaders
      ? NextResponse.next({ request: { headers: requestHeaders } })
      : NextResponse.next();

  // Verify signed HttpOnly session cookie
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (isPublicPath(pathname)) {
    // Redirect already-authenticated users away from /login unless switching accounts
    if (pathname === "/login" && session && !request.nextUrl.searchParams.get("switch")) {
      const target = getDefaultLandingRoute(session.role, session.permissions);
      return NextResponse.redirect(new URL(target, request.url));
    }
    return nextResponse();
  }

  // Unauthenticated access to APIs -> 401 JSON
  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    const requested = `${pathname}${search || ""}`;
    if (requested && requested !== "/") {
      loginUrl.searchParams.set("redirect", requested);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Always allow /unauthorized for authenticated users to prevent redirect loops
  if (pathname === "/unauthorized") {
    return nextResponse();
  }

  // Protect admin-only APIs and upload permissions
  if (pathname.startsWith("/api/")) {
    if (pathname.startsWith("/api/auth/mpin") && session.role !== "admin") {
      return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
    }
    if (
      pathname.startsWith("/api/upload") &&
      session.role === "staff" &&
      session.permissions["/products"] !== "edit" &&
      session.permissions["/employees"] !== "edit" &&
      session.permissions["/settings"] !== "edit"
    ) {
      return NextResponse.json({ error: "Forbidden: Edit permission required." }, { status: 403 });
    }
    return nextResponse();
  }

  // Staff landing on "/" without Dashboard permission -> redirect to their first allowed page
  if (pathname === "/" && session.role === "staff" && !session.permissions["/dashboard"]) {
    const landing = getDefaultLandingRoute("staff", session.permissions);
    return NextResponse.redirect(new URL(landing, request.url));
  }

  // Strict URL-level RBAC check for every protected page
  if (!canAccessRoute(session.role, session.permissions, pathname)) {
    const unauthUrl = new URL("/unauthorized", request.url);
    unauthUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(unauthUrl);
  }

  return nextResponse();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|manifest\\.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
