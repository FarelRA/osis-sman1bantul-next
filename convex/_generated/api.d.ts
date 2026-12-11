/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as content_divisions from "../content/divisions.js";
import type * as content_events from "../content/events.js";
import type * as content_organizations from "../content/organizations.js";
import type * as content_posts from "../content/posts.js";
import type * as content_seed from "../content/seed.js";
import type * as content_site from "../content/site.js";
import type * as content_twibbons from "../content/twibbons.js";
import type * as crons from "../crons.js";
import type * as lib_authz from "../lib/authz.js";
import type * as lib_content from "../lib/content.js";
import type * as lib_locale from "../lib/locale.js";
import type * as lib_validators from "../lib/validators.js";
import type * as media from "../media.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  "content/divisions": typeof content_divisions;
  "content/events": typeof content_events;
  "content/organizations": typeof content_organizations;
  "content/posts": typeof content_posts;
  "content/seed": typeof content_seed;
  "content/site": typeof content_site;
  "content/twibbons": typeof content_twibbons;
  crons: typeof crons;
  "lib/authz": typeof lib_authz;
  "lib/content": typeof lib_content;
  "lib/locale": typeof lib_locale;
  "lib/validators": typeof lib_validators;
  media: typeof media;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authEmail: import("@convex-dev/auth/components/email/_generated/component.js").ComponentApi<"authEmail">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
