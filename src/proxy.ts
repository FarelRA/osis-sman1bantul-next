import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { convexAuthNextjsProxy, nextjsProxyRedirect } from "@/lib/convexAuth";

const PROTECTED_PREFIXES = ["/dashboard"];

const intlMiddleware = createMiddleware(routing);

/**
 * The school domain is served through a server-side proxy that answers
 * every upstream 3xx with a generic 500 (verified 2026-12-11 across locale
 * and canonicalization redirects; 200/404 pass through fine). We cannot
 * change that server, so no HTTP redirects are emitted at all.
 * Any redirect the intl middleware produces (locale detection, /id-prefix
 * strip, localized-path canonicalization) is converted here into an
 * immediate client redirect (HTTP 200 document: meta refresh + JS
 * location.replace) to the same target. Only document requests are
 * converted. RSC and server-action requests keep the real response.
 */
function toClientRedirect(request: NextRequest, response: NextResponse) {
  if (response.status < 300 || response.status >= 400) return response;
  const location = response.headers.get("location");
  if (!location) return response;
  if (
    request.headers.get("rsc") ||
    request.headers.get("next-router-state-tree") ||
    request.headers.get("next-action")
  ) {
    return response;
  }
  // Relative target: stays on whatever host the browser is actually on
  // (the app itself only ever sees the canonical host upstream of the
  // school-domain proxy).
  const targetUrl = new URL(location, request.url);
  const target = targetUrl.pathname + targetUrl.search + targetUrl.hash;
  const jsTarget = JSON.stringify(target).replace(/</g, "\\u003c");
  const metaTarget = target.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const headers = new Headers();
  for (const [name, value] of response.headers) {
    if (name.toLowerCase() !== "set-cookie") headers.append(name, value);
  }
  for (const cookie of response.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "private, no-cache, no-store");
  headers.delete("content-length");
  headers.delete("location");
  // Blank page only (no UI): background matches the app theme
  // (next-themes "theme" key in localStorage, system preference as
  // fallback) so the client redirect never flashes content.
  return new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="refresh" content="0;url=${metaTarget}">` +
      `<meta name="color-scheme" content="light dark">` +
      `<style>html,body{margin:0;height:100%;background:#fff}` +
      `@media (prefers-color-scheme:dark){html,body{background:#252525}}</style>` +
      `</head><body><script>` +
      `try{var t=localStorage.getItem("theme");` +
      `if(t==="dark"||((!t||t==="system")&&matchMedia("(prefers-color-scheme: dark)").matches))` +
      `document.documentElement.style.background="#252525";}catch(e){}` +
      `location.replace(${jsTarget});</script></body></html>`,
    { status: 200, headers },
  );
}

/**
 * Single Next 16 proxy file: next-intl locale negotiation composed with the
 * Convex Auth session refresh and the protected-route guard. Guard and
 * locale redirects are real HTTP redirects converted by toClientRedirect
 * into blank-page client redirects, so they also survive the school-domain
 * proxy (which 500s on raw 3xx).
 */
/**
 * Trailing-slash normalization in the proxy itself (Next's automatic
 * trailing-slash redirect is disabled via skipTrailingSlashRedirect): a
 * request for /acara/ is handed to the intl middleware as /acara, so no
 * 308 is ever emitted; the page serves at the slash URL.
 */
function stripTrailingSlash(request: NextRequest): NextRequest {
  const { pathname } = request.nextUrl;
  if (pathname.length < 2 || !pathname.endsWith("/")) return request;
  // Plain URL, not a NextURL clone: constructing a NextRequest from a
  // NextURL instance re-adds the trailing slash, so the strip would be lost.
  const url = new URL(request.url);
  url.pathname = pathname.replace(/\/+$/, "") || "/";
  return new NextRequest(url, { headers: request.headers, method: request.method });
}

export default convexAuthNextjsProxy(async (request, { isAuthenticated }) => {
  const stripped = stripTrailingSlash(request);
  const intlResponse = intlMiddleware(stripped);
  if (intlResponse.status >= 300 && intlResponse.status < 400) {
    return toClientRedirect(request, intlResponse);
  }

  const segments = stripped.nextUrl.pathname.split("/").filter(Boolean);
  const first = segments[0];
  const locale: "id" | "en" = first === "en" ? "en" : "id";
  const rest =
    first === "en" ? "/" + segments.slice(1).join("/") : stripped.nextUrl.pathname;
  const prefix = locale === "en" ? "/en" : "";

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => rest === p || rest.startsWith(p + "/"),
  );
  const authed = await isAuthenticated();

  if (isProtected && !authed) {
    return toClientRedirect(
      request,
      nextjsProxyRedirect(request, `${prefix}/login`),
    );
  }
  if (rest === "/login" && authed) {
    return toClientRedirect(
      request,
      nextjsProxyRedirect(request, `${prefix}/dashboard`),
    );
  }
  return intlResponse;
});

export const config = {
  // Everything except auth handlers (own cookies), api, Next internals, files.
  matcher: [
    "/((?!auth(?:/|$)|api(?:/|$)|_next/static|_next/image|.*\\.(?:ico|png|jpe?g|webp|svg|css|js|txt|xml|json|woff2?|ttf|map|pdf)$).*)",
  ],
};
