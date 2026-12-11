import { notFound } from "next/navigation";

/**
 * Catch-all for unmatched paths under a valid locale. Without it, unknown
 * deeper URLs bypass [locale]/not-found.tsx and render the raw Next.js
 * default 404. Specific routes take precedence over this catch-all.
 */
export default function CatchAllPage() {
  notFound();
}
