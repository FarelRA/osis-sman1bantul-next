import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { convexAuthNextjsProxy } from "@/lib/convexAuth";

const intlMiddleware = createMiddleware(routing);

/**
 * Single Next 16 proxy file: next-intl locale negotiation composed with the
 * Convex Auth session refresh. Authentication enforcement lives in the
 * protected layouts (/dashboard, /operator), which render the sign-in view
 * in place (HTTP 200) when unauthenticated — deliberately no HTTP redirects
 * for protected routes: the school-domain proxy returns 500 for any 3xx
 * upstream response, so document flows must be direct 200s there.
 */
export default convexAuthNextjsProxy(async (request) => {
  return intlMiddleware(request);
});

export const config = {
  // Everything except auth handlers (own cookies), api, Next internals, files.
  matcher: [
    "/((?!auth(?:/|$)|api(?:/|$)|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
