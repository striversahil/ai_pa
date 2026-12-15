import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getPublicSettings } from "@/lib/settings";
import { getInboxCounts } from "@/lib/inbox";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [settings, counts] = await Promise.all([getPublicSettings(), getInboxCounts()]);
  return (
    <AppShell user={user} settings={settings} unreadCount={counts.unread}>
      {children}
    </AppShell>
  );
}
