import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Hourly backstop expiry sweep (per-registration scheduled timers are primary).
crons.interval(
  "expire stale registrations",
  { hours: 1 },
  internal.registrations.internal.expireStaleSweep,
);

// Daily housekeeping.
crons.interval(
  "prune page views",
  { hours: 24 },
  internal.analytics.prunePageViews,
);

crons.interval(
  "prune expired upload intents",
  { hours: 24 },
  internal.media.pruneExpiredUploadIntents,
);

crons.interval(
  "purge terminal registrations",
  { hours: 24 },
  internal.analytics.purgeTerminalRegistrations,
);

export default crons;
