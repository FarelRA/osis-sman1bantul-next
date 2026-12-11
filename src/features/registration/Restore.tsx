"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation } from "convex/react";
import { Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/navigation";

export function Restore({ token }: { token: string }) {
  const t = useTranslations("Register");
  const redeem = useMutation(api.registrations.public.redeemRestoreToken);
  const router = useRouter();
  const doneRef = useRef(false);

  useEffect(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    redeem({ token })
      .then((res) => {
        localStorage.setItem(
          `osis:claim:${res.slug}`,
          JSON.stringify({ code: res.code, claimToken: res.claimToken }),
        );
        router.replace({
          pathname: "/register/[formSlug]",
          params: { formSlug: res.slug },
        });
      })
      .catch(() => {
        router.replace("/");
      });
  }, [token, redeem, router]);

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> {t("restoring")}
      </p>
    </main>
  );
}
