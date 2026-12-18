import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { requireAdminSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await requireAdminSession();
  if (!session?.user?.email) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader showAdminLink={false} />
      <main id="main-content" className="container mx-auto px-4 py-8">
        <AdminDashboard adminEmail={session.user.email} />
      </main>
    </div>
  );
}
