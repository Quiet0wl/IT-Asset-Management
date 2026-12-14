import type { Item } from '@/data/types';
import { confusableKey, editDistance, serialKey } from '@/lib/serials';
import type { SerialCandidate } from './find-serials';

export type MatchKind = 'exact' | 'possible' | 'cross_company' | 'none';

export interface SerialMatch {
  candidate: SerialCandidate;
  kind: MatchKind;
  item?: Item;
}

export function matchSerials(candidates: SerialCandidate[], companyItems: Item[], otherItems: Item[] = []): SerialMatch[] {
  const byKey = new Map<string, Item>();
  for (const it of companyItems) {
    const key = serialKey(it.serial);
    if (key) byKey.set(key, it);
  }
  const withKeys = companyItems
    .map((it) => ({ it, key: serialKey(it.serial) }))
    .filter((x): x is { it: Item; key: string } => x.key !== null);

  return candidates.map((candidate) => {
    const exact = byKey.get(candidate.key);
    if (exact) return { candidate, kind: 'exact', item: exact };

    const fuzzyKey = confusableKey(candidate.key);
    const possible = withKeys.find(({ key }) => key.length >= 6 && (
      confusableKey(key) === fuzzyKey || editDistance(key, candidate.key, 1) <= 1
    ));
    if (possible) return { candidate, kind: 'possible', item: possible.it };

    const elsewhere = otherItems.find((it) => serialKey(it.serial) === candidate.key);
    if (elsewhere) return { candidate, kind: 'cross_company', item: elsewhere };

    return { candidate, kind: 'none' };
  });
}
