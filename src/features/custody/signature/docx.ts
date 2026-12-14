import type { DocumentKind } from '@/data/types';
import { EMPLOYEE_LABEL } from './locate';

const PICTURE = /<w:drawing[\s>]|<w:pict[\s>]|<w14:contentPart[\s>]|<v:imagedata[\s>]/;
const textOf = (xml: string): string => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').replace(/\s+/g, ' ');
const cellsOf = (row: string): string[] => row.match(/<w:tc>[\s\S]*?<\/w:tc>|<w:tc\s[\s\S]*?<\/w:tc>/g) ?? [];

function isLabel(text: string, kind: DocumentKind): boolean {
  const spec = EMPLOYEE_LABEL[kind];
  const flags = spec.exact ? '' : 'i';
  const label = new RegExp(`${spec.notAfter ? `(?<!${spec.notAfter}\\s)` : ''}${spec.words.join('\\s+')}${spec.notBefore ? `(?!\\s+${spec.notBefore})` : ''}`, flags);
  return label.test(text);
}

export function docxHasSignature(documentXml: string, kind: DocumentKind): boolean {
  const rows = documentXml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) ?? [];
  const below = EMPLOYEE_LABEL[kind].box === 'below';
  for (let r = rows.length - 1; r >= 0; r--) {
    const cells = cellsOf(rows[r] ?? '');
    const index = cells.findIndex((cell) => isLabel(textOf(cell), kind));
    if (index < 0) continue;
    const target = below ? cellsOf(rows[r + 1] ?? '')[index] : cells[index];
    return PICTURE.test(target ?? '');
  }
  return false;
}
