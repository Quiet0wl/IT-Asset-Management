import type { Employee, IntakeLine, ItemInput } from '@/data/types';
import type { FoundFields } from './find-serials';
import type { SerialMatch } from './match-serials';

export interface ReviewLine {
  id: string;
  serial: string;
  match: SerialMatch;
  action: 'link' | 'create' | 'skip';
  itemId: string | null;
  newItem: ItemInput;
}

function guessItemName(fields: FoundFields): string {
  const parts = [fields.brand, fields.model].filter((p) => p && p.length < 40);
  if (fields.itemType && !/^(?:device|laptop|desktop|phone|other)$/i.test(fields.itemType)) {
    return [fields.itemType, fields.model && !fields.itemType.toLowerCase().includes(fields.model.toLowerCase()) ? fields.model : '']
      .filter(Boolean).join(' ').trim();
  }
  return parts.join(' ').trim() || fields.itemType || '';
}

export function buildReviewLines(matches: SerialMatch[], fields: FoundFields): ReviewLine[] {
  return matches.map((match, index) => {
    const itemId = match.kind === 'exact' || match.kind === 'possible' ? match.item?.id ?? null : null;
    const name = index === 0 ? guessItemName(fields) : '';
    return {
      id: `line-${index}`,
      serial: match.candidate.raw,
      match,
      action: match.kind === 'exact' ? 'link' : match.kind === 'possible' ? 'link' : match.kind === 'none' && match.candidate.score < 20 && index > 0 ? 'skip' : 'create',
      itemId,
      newItem: {
        kind: 'device', category: index === 0 ? fields.itemType ?? '' : '', name: name || 'Device from acknowledgement',
        brand: index === 0 ? fields.brand ?? '' : '', model: index === 0 ? fields.model ?? '' : '',
        serial: match.candidate.raw, specs: index === 0 ? fields.specification ?? '' : '', condition: 'used', rating: '', color: '', notes: '',
      },
    };
  });
}

export function suggestEmployee(fields: FoundFields, employees: Employee[]): Employee | undefined {
  const active = employees.filter((e) => e.status === 'active');
  if (fields.employeeNumber) {
    const byNumber = active.find((e) => e.employeeNumber && e.employeeNumber.toLowerCase() === fields.employeeNumber?.toLowerCase());
    if (byNumber) return byNumber;
  }
  if (fields.id) {
    const byId = active.find((e) => e.nationalId && e.nationalId.replace(/\D/g, '') === fields.id?.replace(/\D/g, ''));
    if (byId) return byId;
  }
  const name = fields.name?.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return undefined;
  const exact = active.find((e) => e.name.toLowerCase() === name);
  if (exact) return exact;
  const parts = name.split(' ').filter((p) => p.length > 2);
  if (parts.length < 2) return undefined;
  let best: { e: Employee; hits: number } | undefined;
  for (const e of active) {
    const hay = e.name.toLowerCase();
    const hits = parts.filter((p) => hay.includes(p)).length;
    if (hits >= 2 && (!best || hits > best.hits)) best = { e, hits };
  }
  return best?.e;
}

export function linesToCommit(lines: ReviewLine[]): IntakeLine[] {
  return lines.map((line) => {
    if (line.action === 'skip') return { action: 'skip' };
    if (line.action === 'create') return { action: 'create', newItem: { ...line.newItem, serial: line.newItem.serial?.trim() || null } };
    const linkSource = line.match.kind === 'exact' && line.itemId === line.match.item?.id ? 'auto_serial'
      : line.match.kind === 'possible' && line.itemId === line.match.item?.id ? 'possible_match' : 'manual';
    return { action: 'link', itemId: line.itemId ?? undefined, linkSource };
  });
}
