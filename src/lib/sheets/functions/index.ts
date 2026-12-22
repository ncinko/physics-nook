/** Importing this module fills the function table. */
import './math.ts';
import './statistics.ts';
import './logic.ts';
import './lookup.ts';
import './text.ts';
import './dateInfo.ts';

export { functions, paramAt, signature } from './registry.ts';
export type { FunctionCategory, FunctionDef, Param } from './registry.ts';
