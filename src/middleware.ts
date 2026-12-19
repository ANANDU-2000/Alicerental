import { NextResponse, type NextRequest } from "next/server";

/** Sends visitors without a session cookie to sign in. The API checks the session for real. */
export function middleware(req: NextRequest) {
  if (!req.cookies.get("ah_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = req.nextUrl.pathname === "/" ? "" : `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next|login|setup|offline|manifest.webmanifest|sw.js|icons|assets|fonts|favicon.ico|robots.txt|.well-known).*)"],
};
