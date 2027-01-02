import { createContext } from 'react';
import type { Preview } from '@/integrations/useWorkflowPreview';

export type PickerField = { path: string; label: string; value?: string; type?: string; group?: string };

export type VisualFieldContextValue = {
  preview?: Preview;
  error?: string;
  fields: PickerField[];
  nodeLabel: string;
  readOnly?: boolean;
};

export const VisualFieldContext = createContext<VisualFieldContextValue | null>(null);
export const VisualVariableContext = createContext<{
  onPin?: (node: string, output: unknown) => void;
  nodeId?: string;
} | null>(null);
