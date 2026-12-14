import type { ItemInput, ItemKind } from '@/data/types';
import { findSerials } from '@/features/custody/intake/find-serials';
import { memoryAndStorage, specLine } from '@/lib/specs';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { appleModels, type AppleModel } from './apple-models';

export type ReadField = 'serial' | 'category' | 'brand' | 'model' | 'specs';

export interface LabelReading {
  fields: Pick<ItemInput, 'kind' | 'category' | 'name' | 'brand' | 'model' | 'serial' | 'specs'>;
  marks: Partial<Record<ReadField, string>>;
  note: string | null;
  score: number;
}

const FAMILY = /\b(MacBook\s*Air|MacBook\s*Pro|MacBook|iMac|Mac\s*mini|Mac\s*Studio|Mac\s*Pro|iPad\s*Pro|iPad\s*Air|iPad\s*mini|iPad)\b/i;
const FAMILY_NAMES = ['MacBook Air', 'MacBook Pro', 'MacBook', 'iMac', 'Mac mini', 'Mac Studio', 'Mac Pro', 'iPad Pro', 'iPad Air', 'iPad mini', 'iPad'];
const A_NUMBER = /\bModel\s*(?:No\.?|Number)?\s*:?\s*(A\d{4})\b|\b(A\d{4})\b/i;
const EMC = /\bEMC\s*(?:No\.?)?\s*:?\s*(\d{4})\b/i;
const SCREEN = /\b(\d{1,2}(?:\.\d)?)\s*[-–]?\s*(?:inch|in\b|"|”)/i;
const APPLE_CHIP = /\bM(\d)\s*(Pro|Max|Ultra)?\b/i;
const INTEL_CHIP = /\bCore\s*(i[3579])\b/i;
const RYZEN_CHIP = /\bRyzen\s*\d(?:\s*PRO)?/i;
const PRINTED_MODEL = /\b(?:Model|Product)\s*(?:Name|No\.?|Number)?\s*[:\-–]\s*([^\n]{2,40})/i;
const BRANDS: Array<[RegExp, string]> = [
  [/\bApple\b/i, 'Apple'], [/\bDell\b/i, 'Dell'], [/\bHP\b|\bHewlett/, 'HP'], [/\bLenovo\b/i, 'Lenovo'], [/\bSamsung\b/i, 'Samsung'], [/\bLG\b/, 'LG'],
  [/\bLogitech\b/i, 'Logitech'], [/\bASUS\b/i, 'Asus'], [/\bAcer\b/i, 'Acer'], [/\bMicrosoft\b/i, 'Microsoft'], [/\bHuawei\b/i, 'Huawei'], [/\bJabra\b/i, 'Jabra'],
];
const TYPE_WORDS: Array<[RegExp, string[], ItemKind]> = [
  [/\bMacBook|\bLaptop|\bNotebook/i, ['Laptop'], 'device'],
  [/\biMac\b|\bMac\s*(?:mini|Studio|Pro)\b|\bDesktop\b/i, ['Desktop'], 'device'],
  [/\biPad\b|\bTablet\b/i, ['iPad', 'Tablet'], 'device'],
  [/\bMonitor\b|\bDisplay\b/i, ['Monitor'], 'accessory'],
  [/\bKeyboard\b/i, ['Keyboard'], 'accessory'],
  [/\bMouse\b/i, ['Mouse'], 'accessory'],
];

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();
const canonicalFamily = (text: string): string => FAMILY_NAMES.find((name) => name.replace(/\s/g, '').toLowerCase() === text.replace(/\s/g, '').toLowerCase()) ?? tidy(text);
const marketedSize = (family: string, inches: string): string => (/^MacBook/.test(family) ? String(Math.floor(Number(inches))) : inches);
const modelName = (family: string, size: string, chip: string): string => [family, size ? `${size}"` : '', chip].filter(Boolean).join(' ');
const sameOr = <T,>(values: T[], otherwise: T): T => (values.every((v) => v === values[0]) ? values[0] ?? otherwise : otherwise);

function agreedChip(models: AppleModel[]): string {
  const chips = [...new Set(models.flatMap((m) => m.chips))];
  if (chips.length === 1) return chips[0] ?? '';
  return chips.length && chips.every((chip) => /^Intel/.test(chip)) ? 'Intel' : '';
}

export function readLabel(text: string, kind: ItemKind, types: string[]): LabelReading {
  const serial = findSerials(text).serials.find((s) => s.labelled)?.raw.toUpperCase() ?? null;
  const number = text.match(A_NUMBER);
  const aNumber = (number?.[1] ?? number?.[2] ?? '').toUpperCase();
  const models = aNumber ? appleModels(aNumber, text.match(EMC)?.[1] ?? null) : [];
  const printedFamily = text.match(FAMILY)?.[1];

  const family = models.length ? sameOr(models.map((m) => m.family), '') : printedFamily ? canonicalFamily(printedFamily) : '';
  const screen = text.match(SCREEN)?.[1] ?? '';
  const size = models.length ? sameOr(models.map((m) => m.size), '') : family && screen ? marketedSize(family, screen) : '';
  const apple = text.match(APPLE_CHIP);
  const printedChip = apple ? tidy(`M${apple[1]} ${apple[2] ?? ''}`) : text.match(INTEL_CHIP) ? `Intel Core ${text.match(INTEL_CHIP)?.[1]}` : tidy(text.match(RYZEN_CHIP)?.[0] ?? '');
  const chip = models.length && !models.some((m) => m.chips.some((c) => c.toLowerCase() === printedChip.toLowerCase())) ? agreedChip(models) : printedChip;
  const sizes = memoryAndStorage(text);

  const brand = family || models.length ? 'Apple' : BRANDS.find(([pattern]) => pattern.test(text))?.[1] ?? '';
  const printedModel = family ? '' : tidy(text.match(PRINTED_MODEL)?.[1] ?? '');
  const model = family ? (chip ? modelName(family, size, chip) : '') : printedModel;
  const typeWord = TYPE_WORDS.find(([pattern]) => pattern.test(family || text));
  const category = typeWord ? typeWord[1].find((t) => types.some((used) => used.toLowerCase() === t.toLowerCase())) ?? typeWord[1][0] ?? '' : '';
  const specs = specLine(chip === 'Intel' ? '' : chip, sizes);

  const marks: LabelReading['marks'] = {};
  if (!serial) marks.serial = 'The serial number was not read.';
  if (!category) marks.category = 'The type was not read.';
  if (!brand) marks.brand = 'The brand was not read.';
  if (!model) marks.model = models.length > 1 || (family && !chip) ? 'The photo does not say which model this is.' : 'The model was not read.';
  if (sizes.memory === null || sizes.storage === null) marks.specs = specs ? 'Memory and storage were not both read.' : 'The specification was not read.';

  const options = models.flatMap((m) => m.chips.map((c) => modelName(m.family, m.size, c)));
  const note = aNumber && !models.length ? t('Model {model} is not in the list of Apple models, so the model was not named.', { model: aNumber })
    : models.length && !model ? t('{model} stands for more than one model: {options}.', { model: aNumber, options: [...new Set(options)].join(isArabic() ? '، ' : ', ') }) : null;

  return {
    fields: { kind: typeWord?.[2] ?? kind, category, name: model || modelName(family, size, '') || category, brand, model, serial, specs },
    marks,
    note,
    score: (serial ? 3 : 0) + (models.length ? 3 : 0) + (family ? 2 : 0) + (chip ? 1 : 0) + (sizes.memory === null ? 0 : 1) + (sizes.storage === null ? 0 : 1) + (brand ? 1 : 0) + (printedModel ? 1 : 0),
  };
}
