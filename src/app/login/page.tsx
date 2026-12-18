import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { LoginForm } from "@/components/forms/LoginForm";
import { isOAuthGoogleConfigured, requireAdminSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await requireAdminSession();
  if (session) {
    redirect("/admin");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader showAdminLink={false} />
      <main
        id="main-content"
        className="container mx-auto flex min-h-[calc(100vh-80px)] items-center justify-center px-4 py-10"
      >
        <LoginForm googleEnabled={isOAuthGoogleConfigured()} />
      </main>
    </div>
  );
}
