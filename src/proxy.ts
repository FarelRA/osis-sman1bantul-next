import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { convexAuthNextjsProxy, nextjsProxyRedirect } from "@/lib/convexAuth";

const intlMiddleware = createMiddleware(routing);

const PROTECTED_PREFIXES = ["/dashboard", "/operator"];

/**
 * Single Next 16 proxy file: next-intl locale negotiation composed with the
 * Convex Auth session refresh/guard. Locale handling runs first (its
 * redirects/rewrites short-circuit), then auth guard redirects preserve the
 * request's locale prefix.
 */
export default convexAuthNextjsProxy(async (request, { isAuthenticated }) => {
  const intlResponse = intlMiddleware(request);
  if (intlResponse.status >= 300 && intlResponse.status < 400) {
    return intlResponse;
  }

  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  const first = segments[0];
  const locale: "id" | "en" = first === "en" ? "en" : "id";
  const rest =
    first === "en"
      ? "/" + segments.slice(1).join("/")
      : request.nextUrl.pathname;
  const prefix = locale === "en" ? "/en" : "";

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => rest === p || rest.startsWith(p + "/"),
  );
  const authed = await isAuthenticated();

  if (isProtected && !authed) {
    return nextjsProxyRedirect(request, `${prefix}/login`);
  }
  if (rest === "/login" && authed) {
    return nextjsProxyRedirect(request, `${prefix}/dashboard`);
  }

  return intlResponse;
});

export const config = {
  // Everything except auth handlers (own cookies), api, Next internals, files.
  matcher: [
    "/((?!auth(?:/|$)|api(?:/|$)|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
