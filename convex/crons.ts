import { cronJobs } from "convex/server";

// Jobs are registered here as milestones land (M4: registration expiry sweep;
// M7: analytics + retention purges). Exported from M1 so the file exists.
const crons = cronJobs();

export default crons;
