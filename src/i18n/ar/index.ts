import type { ArabicArea, ArabicPlural } from './types';
import { common } from './common';
import { shell } from './shell';
import { employees } from './employees';
import { inventory } from './inventory';
import { custody } from './custody';
import { settings } from './settings';
import { activity } from './activity';

export type { ArabicPlural } from './types';

export const AREAS: Record<string, ArabicArea> = { common, shell, employees, inventory, custody, settings, activity };

export const AR: Record<string, string> = Object.assign({}, ...Object.values(AREAS).map((a) => a.strings));
export const AR_PLURALS: Record<string, ArabicPlural> = Object.assign({}, ...Object.values(AREAS).map((a) => a.plurals ?? {}));
