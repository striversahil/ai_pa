// forms.ts — Google Forms submissions (fields[{label,value}]).
//
// Tally.so was retired 2026-12-12: native Field Logger intake replaced it, so
// every form-shaped payload goes through the generic field-label mapper.

import type { Mapper } from './types';
import { genericMapper } from './generic';

export const mapForms: Mapper = (payload, ctx) => {
  const base = String(ctx.source).split(':')[0];
  return genericMapper(base)(payload, ctx);
};
