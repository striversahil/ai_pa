import type { Metadata } from "next";
import { EmailWorkspace } from "@/components/email/email-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Email Marketing — ap_flow",
};

export default function EmailPage() {
  return <EmailWorkspace />;
}
