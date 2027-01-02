// Runtime feature flags for the workflow workspace. Default-off so production
// keeps the legacy editor until the staged visual-editor rollout is approved.
export function visualEditorEnabled(env: Record<string, unknown> | undefined | null): boolean {
  const value = String(env?.WORKFLOW_VISUAL_EDITOR ?? '').trim().toLowerCase();
  return value === 'on' || value === 'true' || value === '1';
}
