import { Loader2 } from "lucide-react";

// Static bilingual fallback (no request data access): this boundary is
// the prerender shell for every locale route, so it must not read
// headers/locale at build time.
export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[50svh] items-center justify-center gap-2 py-16 text-muted-foreground"
    >
      <Loader2 className="size-5 animate-spin" />
      <p className="text-sm">
        Memuat… <span aria-hidden="true">·</span> Loading…
      </p>
    </div>
  );
}
