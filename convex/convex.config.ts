import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authEmail from "@convex-dev/auth/components/email/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authPasskey from "@convex-dev/auth/components/passkey/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";

const app = defineApp({
  env: {
    RESEND_API_KEY: v.string(),
    // Sole permitted sender domain is osis.farelra.my.id (DECISIONS.md A5).
    SENDER_EMAIL: v.string(),
    SENDER_NAME: v.optional(v.string()),
    SITE_URL: v.optional(v.string()),
    ADMIN_EMAIL: v.optional(v.string()),
    ADMIN_NAME: v.optional(v.string()),
    AI_API_KEY: v.optional(v.string()),
    AI_API_URL: v.optional(v.string()),
    AI_MODEL: v.optional(v.string()),
    TRACKING_SECRET: v.optional(v.string()),
    PASSKEY_RP_ID: v.optional(v.string()),
    PASSKEY_ORIGIN: v.optional(v.string()),
  },
});

app.use(auth);
app.use(authEmail);
app.use(authPassword);
app.use(authPasskey);
app.use(authUsername);
app.use(resend);
app.use(rateLimiter);

export default app;
