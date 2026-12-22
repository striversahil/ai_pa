"use client";

import { useEffect } from "react";
import { setUnsavedWork } from "@/lib/app-update";

/** Register an editor/form's unsaved state with the deployment manager so a
 *  new build never reloads the tab underneath the user. */
export function useUnsavedWork(id: string, dirty: boolean): void {
  useEffect(() => {
    setUnsavedWork(id, dirty);
    return () => setUnsavedWork(id, false);
  }, [id, dirty]);
}
