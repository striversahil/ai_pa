import { getPublicSettings } from "@/lib/settings";
import { SettingsForm } from "@/components/settings-form";

export default async function SettingsPage() {
  const settings = await getPublicSettings();
  return <SettingsForm initial={settings} />;
}
