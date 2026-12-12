import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  intl: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next-intl/middleware", () => ({
  default: () => mocks.intl,
}));
vi.mock("@/lib/convexAuth", () => ({
  convexAuthNextjsProxy: (handler: unknown) => handler,
  nextjsProxyRedirect: (request: NextRequest, path: string) => mocks.redirect(request, path),
}));

mocks.redirect.mockImplementation((request: NextRequest, path: string) =>
  NextResponse.redirect(new URL(path, request.url), 307),
);

import handler, { config } from "./proxy";

type Handler = (
  request: NextRequest,
  ctx: { isAuthenticated: () => Promise<boolean> },
) => Promise<NextResponse>;

const handlerFn = handler as unknown as Handler;

function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "http://localhost:3000"), { headers });
}

function intlOk() {
  return new NextResponse("ok", { status: 200 });
}

beforeEach(() => {
  mocks.intl.mockReset();
  mocks.intl.mockImplementation(() => intlOk());
  mocks.redirect.mockClear();
});

describe("proxy config", () => {
  it("matcher excludes auth, api, next internals, and known static-file extensions only", () => {
    expect(config.matcher).toEqual([
      "/((?!auth(?:/|$)|api(?:/|$)|_next/static|_next/image|.*\\.(?:ico|png|jpe?g|webp|svg|css|js|txt|xml|json|woff2?|ttf|map|pdf)$).*)",
    ]);
  });
});

describe("proxy intl passthrough", () => {
  it("returns the intl response untouched for public paths and still checks auth once", async () => {
    const isAuthenticated = vi.fn(async () => false);
    const res = await handlerFn(request("/acara"), { isAuthenticated });
    expect(res.status).toBe(200);
    expect(isAuthenticated).toHaveBeenCalledTimes(1);
  });

  it("passes through non-redirect statuses such as 404", async () => {
    mocks.intl.mockImplementation(() => new NextResponse("nf", { status: 404 }));
    const res = await handlerFn(request("/tidak-ada"), { isAuthenticated: async () => false });
    expect(res.status).toBe(404);
  });
});

describe("proxy client-redirect conversion", () => {
  function intlRedirect(location: string, cookies: string[] = []) {
    const res = NextResponse.redirect(new URL(location, "http://localhost:3000"), 307);
    for (const c of cookies) res.headers.append("set-cookie", c);
    return res;
  }

  it("converts intl redirects to a blank 200 document without calling isAuthenticated", async () => {
    mocks.intl.mockImplementation(() => intlRedirect("/en"));
    const isAuthenticated = vi.fn(async () => false);
    const res = await handlerFn(request("/en"), { isAuthenticated });
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.text();
    expect(body).toContain('content="0;url=/en"');
    expect(body).toContain('location.replace("/en")');
    expect(isAuthenticated).not.toHaveBeenCalled();
  });

  it("keeps the real redirect for RSC and server-action requests", async () => {
    mocks.intl.mockImplementation(() => intlRedirect("/en"));
    const rscHeaders: Array<Record<string, string>> = [
      { rsc: "1" },
      { "next-router-state-tree": "x" },
      { "next-action": "abc" },
    ];
    for (const headers of rscHeaders) {
      const res = await handlerFn(request("/en", headers), { isAuthenticated: async () => false });
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/en");
    }
  });

  it("passes a 3xx without a location header through unchanged", async () => {
    mocks.intl.mockImplementation(() => new NextResponse(null, { status: 307 }));
    const res = await handlerFn(request("/en"), { isAuthenticated: async () => false });
    expect(res.status).toBe(307);
  });

  it("preserves multiple set-cookie headers through conversion", async () => {
    mocks.intl.mockImplementation(() =>
      intlRedirect("/en/acara", ["NEXT_LOCALE=en; Path=/", "other=1; Path=/"]),
    );
    const res = await handlerFn(request("/acara"), { isAuthenticated: async () => false });
    const cookies = res.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain("NEXT_LOCALE=en");
  });

  it("escapes angle brackets for JS and ampersands for the meta refresh", async () => {
    mocks.intl.mockImplementation(() => intlRedirect("/x<y?q=1&r=2"));
    const res = await handlerFn(request("/"), { isAuthenticated: async () => false });
    const body = await res.text();
    // URL parsing percent-encodes the angle bracket; the JS string must
    // never contain a raw "<" that could break out of the script block.
    expect(body).toContain('url=/x%3Cy?q=1&amp;r=2');
    expect(body).toContain('location.replace("/x%3Cy?q=1&r=2")');
    expect(body).not.toContain('location.replace("/x<y');
  });

  it("drops content-length and location headers on conversion", async () => {
    const redirect = intlRedirect("/en");
    redirect.headers.set("content-length", "123");
    mocks.intl.mockImplementation(() => redirect);
    const res = await handlerFn(request("/en"), { isAuthenticated: async () => false });
    expect(res.headers.get("content-length")).toBeNull();
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("proxy auth guard", () => {
  const unauthed = async () => false;
  const authed = async () => true;

  it("unauthenticated /dashboard converts to a client redirect to /login", async () => {
    const res = await handlerFn(request("/dashboard"), { isAuthenticated: unauthed });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('location.replace("/login")');
  });

  it("unauthenticated /en/dashboard/forms targets /en/login", async () => {
    const res = await handlerFn(request("/en/dashboard/forms"), { isAuthenticated: unauthed });
    expect(await res.text()).toContain('location.replace("/en/login")');
  });

  it("authenticated /dashboard passes through", async () => {
    const res = await handlerFn(request("/dashboard"), { isAuthenticated: authed });
    expect(res.status).toBe(200);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("/dashboardx is not protected (segment boundary)", async () => {
    const res = await handlerFn(request("/dashboardx"), { isAuthenticated: unauthed });
    expect(res.status).toBe(200);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("authenticated /login redirects to /dashboard (both locales)", async () => {
    const idRes = await handlerFn(request("/login"), { isAuthenticated: authed });
    expect(await idRes.text()).toContain('location.replace("/dashboard")');
    const enRes = await handlerFn(request("/en/login"), { isAuthenticated: authed });
    expect(await enRes.text()).toContain('location.replace("/en/dashboard")');
  });

  it("unauthenticated /login passes through", async () => {
    const res = await handlerFn(request("/login"), { isAuthenticated: unauthed });
    expect(res.status).toBe(200);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("trailing-slash /login/ still redirects when authenticated", async () => {
    const res = await handlerFn(request("/login/"), { isAuthenticated: authed });
    expect(await res.text()).toContain('location.replace("/dashboard")');
  });

  it("trailing-slash /dashboard/ is still guarded when unauthenticated", async () => {
    const res = await handlerFn(request("/dashboard/"), { isAuthenticated: unauthed });
    expect(await res.text()).toContain('location.replace("/login")');
  });
});

describe("proxy trailing slash normalization", () => {
  it("hands /acara/ to intl as /acara", async () => {
    await handlerFn(request("/acara/"), { isAuthenticated: async () => false });
    const seen = mocks.intl.mock.calls.at(-1)?.[0] as NextRequest;
    expect(seen.nextUrl.pathname).toBe("/acara");
  });

  it("collapses multiple trailing slashes and keeps root intact", async () => {
    await handlerFn(request("/acara//"), { isAuthenticated: async () => false });
    expect((mocks.intl.mock.calls.at(-1)?.[0] as NextRequest).nextUrl.pathname).toBe("/acara");
    await handlerFn(request("/"), { isAuthenticated: async () => false });
    expect((mocks.intl.mock.calls.at(-1)?.[0] as NextRequest).nextUrl.pathname).toBe("/");
  });

  it("does not strip paths without a trailing slash", async () => {
    await handlerFn(request("/ekskul/paskibra"), { isAuthenticated: async () => false });
    expect((mocks.intl.mock.calls.at(-1)?.[0] as NextRequest).nextUrl.pathname).toBe("/ekskul/paskibra");
  });
});
