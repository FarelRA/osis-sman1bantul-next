/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai_verify from "../ai/verify.js";
import type * as analytics from "../analytics.js";
import type * as auth from "../auth.js";
import type * as content_divisions from "../content/divisions.js";
import type * as content_events from "../content/events.js";
import type * as content_organizations from "../content/organizations.js";
import type * as content_posts from "../content/posts.js";
import type * as content_site from "../content/site.js";
import type * as content_twibbons from "../content/twibbons.js";
import type * as crons from "../crons.js";
import type * as email from "../email.js";
import type * as forms_forms from "../forms/forms.js";
import type * as lib_assignment from "../lib/assignment.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_authz from "../lib/authz.js";
import type * as lib_claims from "../lib/claims.js";
import type * as lib_content from "../lib/content.js";
import type * as lib_formQuotaCounters from "../lib/formQuotaCounters.js";
import type * as lib_formValidation from "../lib/formValidation.js";
import type * as lib_locale from "../lib/locale.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_registrationMachine from "../lib/registrationMachine.js";
import type * as lib_storage from "../lib/storage.js";
import type * as lib_validators from "../lib/validators.js";
import type * as media from "../media.js";
import type * as operator_ocr from "../operator/ocr.js";
import type * as operator_operator from "../operator/operator.js";
import type * as passkeyEnroll from "../passkeyEnroll.js";
import type * as passkeyMultiOrigin from "../passkeyMultiOrigin.js";
import type * as registrations_dashboard from "../registrations/dashboard.js";
import type * as registrations_internal from "../registrations/internal.js";
import type * as registrations_public from "../registrations/public.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "ai/verify": typeof ai_verify;
  analytics: typeof analytics;
  auth: typeof auth;
  "content/divisions": typeof content_divisions;
  "content/events": typeof content_events;
  "content/organizations": typeof content_organizations;
  "content/posts": typeof content_posts;
  "content/site": typeof content_site;
  "content/twibbons": typeof content_twibbons;
  crons: typeof crons;
  email: typeof email;
  "forms/forms": typeof forms_forms;
  "lib/assignment": typeof lib_assignment;
  "lib/audit": typeof lib_audit;
  "lib/authz": typeof lib_authz;
  "lib/claims": typeof lib_claims;
  "lib/content": typeof lib_content;
  "lib/formQuotaCounters": typeof lib_formQuotaCounters;
  "lib/formValidation": typeof lib_formValidation;
  "lib/locale": typeof lib_locale;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/registrationMachine": typeof lib_registrationMachine;
  "lib/storage": typeof lib_storage;
  "lib/validators": typeof lib_validators;
  media: typeof media;
  "operator/ocr": typeof operator_ocr;
  "operator/operator": typeof operator_operator;
  passkeyEnroll: typeof passkeyEnroll;
  passkeyMultiOrigin: typeof passkeyMultiOrigin;
  "registrations/dashboard": typeof registrations_dashboard;
  "registrations/internal": typeof registrations_internal;
  "registrations/public": typeof registrations_public;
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
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
