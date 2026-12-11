import { LoginForm } from "@/features/auth/LoginForm";
import { PasskeyLogin } from "@/features/auth/PasskeyLogin";
import { LanguageSwitcher } from "@/components/language-switcher";

/**
 * Shared sign-in view: the /login page, and the server-side gate rendered
 * in place (HTTP 200, same URL) by protected layouts when unauthenticated.
 */
export function LoginView() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-4 py-6">
      <div className="flex justify-end">
        <LanguageSwitcher />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <LoginForm />
        <PasskeyLogin />
      </div>
    </main>
  );
}
