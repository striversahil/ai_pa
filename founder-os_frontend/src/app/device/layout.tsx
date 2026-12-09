import type { Metadata, Viewport } from "next";

// /device — the employee's phone (device mode). A real static route, not a
// second application: same deployment, same domain, same API. Its own
// manifest makes "Install" land straight on the punch screen.
export const metadata: Metadata = {
  title: "Attendance · Brindavan Udyog India",
  description: "Check in and out from a paired phone with the office QR and GPS.",
  manifest: "/manifest-attendance.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Attendance" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

export default function DeviceLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-full">{children}</div>;
}
