// forms.ts — Google Forms submissions (fields[{label,value}]), mapped through
// the generic field-label mapper.

import type { Mapper } from './types';
import { genericMapper } from './generic';

export const mapForms: Mapper = (payload, ctx) => {
  const base = String(ctx.source).split(':')[0];
  return genericMapper(base)(payload, ctx);
};
