// Extracted verbatim from MasterDataView.tsx by scripts/refactor/split-module.mjs.
// MasterDataView.tsx re-exports everything public here, so existing imports keep working.
import dynamic from "next/dynamic";

export const CustomerDrawer = dynamic(() => import("../CustomerDrawer"), { ssr: false });

export const EditorsPanel = dynamic(() => import("../EditorsPanel"), { ssr: false });

export const ImportModal = dynamic(() => import("../ImportModal"), { ssr: false });
export const ExportModal = dynamic(() => import("../ExportModal"), { ssr: false });
export const CreateCustomerModal = dynamic(() => import("../CreateCustomerModal"), { ssr: false });
