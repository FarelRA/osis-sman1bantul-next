import { setRequestLocale } from "next-intl/server";
import { SignInWithLink } from "@/features/auth/SignInWithLink";
import { toLocale } from "@/i18n/routing";

export default async function SignInWithLinkPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <SignInWithLink />
    </main>
  );
}
