import { serialKey } from '@/lib/serials';

export interface SerialCandidate {
  raw: string;
  key: string;
  score: number;
  labelled: boolean;
  position: number;
}

export interface FoundFields {
  name?: string;
  employeeNumber?: string;
  id?: string;
  designation?: string;
  department?: string;
  contact?: string;
  email?: string;
  itemType?: string;
  brand?: string;
  model?: string;
  specification?: string;
  date?: string;
  custodyNumber?: string;
}

export interface SerialSearch {
  serials: SerialCandidate[];
  fields: FoundFields;
}

const SERIAL_LABEL = /(?:serial\s*(?:number|no\.?|#)?|s\s*\/\s*n|\bsn\b|الرقم\s*التسلسلي|رقم\s*تسلسلي)\s*[:\-–#]?\s*/i;
const TOKEN = /[A-Z0-9][A-Z0-9\-\/]{3,24}[A-Z0-9]/i;

const FIELD_LABELS: Array<[keyof FoundFields, RegExp]> = [
  ['custodyNumber', /\b([A-Z0-9]{2,10}-\d{4}-\d{4})\b/i],
  ['name', /(?:^|\n|\t)\s*(?:employee\s*)?name\s*[:\-–]?\s*(.+)/i],
  ['id', /(?:^|\n|\t)\s*(?:national\s*)?id(?:\s*(?:number|no\.?))?\s*[:\-–]?\s*([0-9]{6,15})/i],
  ['designation', /(?:^|\n|\t)\s*(?:designation|position|job\s*title)\s*[:\-–]?\s*(.+)/i],
  ['department', /(?:^|\n|\t)\s*department\s*[:\-–]?\s*(.+)/i],
  ['contact', /(?:^|\n|\t)\s*(?:contact\s*(?:number|no\.?)?|phone|mobile)\s*[:\-–]?\s*(\+?[0-9][0-9\s\-]{6,16})/i],
  ['email', /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i],
  ['itemType', /(?:^|\n|\t)\s*(?:item\s*type|device\s*type|item|device)\s*[:\-–]?\s*(.+)/i],
  ['brand', /(?:^|\n|\t)\s*brands?\s*[:\-–]?\s*(.+)/i],
  ['model', /(?:^|\n|\t)\s*model(?:\s*(?:number|no\.?))?\s*[:\-–]?\s*(.+)/i],
  ['specification', /(?:^|\n|\t)\s*specifications?\s*[:\-–]?\s*(.+)/i],
  ['date', /(?:^|\n|\t)\s*date\s*[:\-–]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{4}-\d{2}-\d{2})/i],
];

const GRID_LABELS: Array<[keyof FoundFields, RegExp]> = [
  ['name', /(?:^|\s)name$/i],
  ['employeeNumber', /employee\s*(?:no\.?|number)$/i],
  ['id', /id\s*(?:number|no\.?)$/i],
  ['designation', /designation$/i],
  ['department', /department$/i],
  ['contact', /(?:phone|contact)\s*(?:number|no\.?)$/i],
  ['date', /(?:^|\s)date$/i],
];
const LABEL_WORD = /^(?:name|employee no\.?|id number|designation|department|phone number|company|date)$/i;

function gridFields(text: string): FoundFields {
  const rows = text.split('\n').map((line) => line.split('\t').map((c) => c.trim()));
  const out: FoundFields = {};
  rows.forEach((cells, i) => cells.forEach((cell, j) => {
    const below = rows[i + 1]?.[j]?.trim() ?? '';
    if (!below || LABEL_WORD.test(below)) return;
    for (const [field, pattern] of GRID_LABELS) {
      if (out[field] === undefined && pattern.test(cell)) out[field] = below;
    }
  }));
  return out;
}

function cleanValue(value: string): string {
  const cut = value.split(/\t|\n|\s{3,}/)[0] ?? '';
  return cut.replace(/\s*(?:serial\s*number|serial|s\/n|brand|model\s*number|model|specification|department|designation|contact\s*number|item\s*type|date|name|id)\b.*$/i, '').trim();
}

function looksLikePhone(key: string): boolean {
  return /^\d{9,13}$/.test(key) && /^(05|5|966|009665|0096)/.test(key);
}
function looksLikeNationalId(key: string): boolean {
  return /^[12]\d{9}$/.test(key);
}
function looksLikeDate(raw: string): boolean {
  return /^\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4}$/.test(raw);
}
function looksLikeCustodyNumber(raw: string): boolean {
  return /^[A-Z0-9]{2,10}-\d{4}-\d{4}$/i.test(raw);
}
const COMMON_WORDS = /^(?:MACBOOK|IPHONE|THINKPAD|LATITUDE|OPTIPLEX|ELITEBOOK|PRODESK|SURFACE|LENOVO|SAMSUNG|GALAXY|WINDOWS|OFFICE|ENGLISH|ARABIC|SIGNATURE|DIRECTOR|EMPLOYEE|SERVICES|FORM|ASSET|ACKNOWLEDGEMENT|UNDERTAKING)$/;

function scoreToken(raw: string, key: string): number {
  if (key.length < 6 || key.length > 22) return 0;
  const hasLetter = /[A-Z]/.test(key);
  const hasDigit = /\d/.test(key);
  if (COMMON_WORDS.test(key)) return 0;
  if (looksLikePhone(key) || looksLikeNationalId(key) || looksLikeDate(raw) || looksLikeCustodyNumber(raw)) return 0;
  if (!hasDigit) return 0;
  if (hasLetter && hasDigit) {
    if (/^[A-Z0-9]{10,12}$/.test(key) && /[A-Z]{2,}/.test(key)) return 60;
    if (/^[A-Z0-9]{7}$/.test(key)) return 50;
    if (/^[A-Z0-9]{8}$/.test(key)) return 45;
    if (/^[A-Z0-9]{10}$/.test(key)) return 45;
    return 30;
  }
  return key.length >= 8 ? 10 : 0;
}

export function findSerials(text: string): SerialSearch {
  const normalisedText = text.replace(/\r/g, '').replace(/[  ]+/g, ' ');
  const serials = new Map<string, SerialCandidate>();
  const push = (raw: string, score: number, labelled: boolean, position: number) => {
    const key = serialKey(raw);
    if (!key || score <= 0) return;
    const existing = serials.get(key);
    if (!existing || existing.score < score) {
      serials.set(key, { raw: raw.trim(), key, score, labelled: labelled || existing?.labelled || false, position: Math.min(position, existing?.position ?? position) });
    }
  };

  const labelled = new RegExp(`${SERIAL_LABEL.source}(?:[^\\S\\n]*\\n)?[^\\S\\n]*(${TOKEN.source})`, 'gi');
  for (const m of normalisedText.matchAll(labelled)) {
    const raw = m[1] ?? '';
    const key = serialKey(raw) ?? '';
    if (looksLikeCustodyNumber(raw) || looksLikeDate(raw) || !/\d/.test(key) || /^(NUMBER|NO|CONDITION|QTY|BRAND|MODEL|TYPE)$/i.test(raw)) continue;
    if (key.length >= 5) push(raw, 100, true, m.index ?? 0);
  }

  for (const m of normalisedText.matchAll(new RegExp(TOKEN.source, 'gi'))) {
    const raw = m[0];
    const key = serialKey(raw) ?? '';
    push(raw, scoreToken(raw, key), false, m.index ?? 0);
  }

  const fields: FoundFields = gridFields(normalisedText);
  for (const [field, pattern] of FIELD_LABELS) {
    if (fields[field] !== undefined) continue;
    const m = normalisedText.match(pattern);
    const value = m?.[1] ? cleanValue(m[1]) : '';
    if (value) fields[field] = value;
  }
  if (fields.name && /^(?:ack|asset|form)/i.test(fields.name)) delete fields.name;

  return {
    serials: [...serials.values()].sort((a, b) => b.score - a.score || a.position - b.position),
    fields,
  };
}
