import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Kept so old bookmarks and documentation links keep working. */
export default function ConnectorsRedirectPage() {
  redirect("/settings/integrations/marketplaces");
}
