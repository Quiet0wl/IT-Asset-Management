import { useState } from 'react';
import type { ItemsApi } from '@/data/source';
import type { Item, ItemInput, ItemKind } from '@/data/types';
import { errorMessage } from '@/lib/errors';
import { ratingFromModel } from '@/lib/rating';
import { t } from '@/i18n/translate';

export const UNPAID = 'unpaid';

export const emptyItem = (kind: ItemKind): ItemInput => ({
  kind, category: '', name: '', brand: '', model: '', serial: null, specs: '', condition: 'used', rating: '', color: '', notes: '',
});

export function useItemDraft(initial: ItemInput, item?: Item) {
  const [input, setInput] = useState(initial);
  const [ratingByHand, setRatingByHand] = useState(false);
  const ownModel = item && item.model.trim() && item.model.trim() !== item.name.trim() ? item.model : null;
  const nameChanged = !item || input.name.trim() !== item.name.trim();
  const rating = (!ratingByHand && nameChanged ? ratingFromModel({ ...input, model: input.name }) : null) ?? input.rating;
  return {
    input: { ...input, model: ownModel ?? input.name, rating },
    set: (patch: Partial<ItemInput>) => setInput((f) => ({ ...f, ...patch })),
    setRating: (value: string) => { setRatingByHand(true); setInput((f) => ({ ...f, rating: value })); },
  };
}
export type ItemDraft = ReturnType<typeof useItemDraft>;

export interface DraftProblem {
  field?: 'name' | 'category' | 'supplierId' | 'serial';
  message: string;
}

export function draftProblem(input: ItemInput, unpaid: boolean): DraftProblem | null {
  if (!input.name.trim()) return { field: 'name', message: t('Name is required.') };
  if (!input.category.trim()) return { field: 'category', message: t('Type is required.') };
  if (unpaid && !input.supplierId) return { field: 'supplierId', message: t('Choose the supplier: every Unpaid stock item has one.') };
  return null;
}

export function saveProblem(err: unknown): DraftProblem {
  const raw = err instanceof Error ? err.message : '';
  return { field: /serial number|items_serial_key_unique/i.test(raw) ? 'serial' : undefined, message: errorMessage(err) };
}

export function useDraftProblem(input: ItemInput, unpaid: boolean) {
  const [raised, setRaised] = useState<{ problem: DraftProblem; serial: string | null } | null>(null);
  const field = raised?.problem.field;
  const stands = !field || (field === 'serial' ? input.serial === raised?.serial : draftProblem(input, unpaid)?.field === field);
  return {
    problem: raised && stands ? raised.problem : null,
    setProblem: (problem: DraftProblem | null) => setRaised(problem && { problem, serial: input.serial }),
  };
}

export function createItem(items: ItemsApi, destination: string, input: ItemInput): Promise<Item> {
  return destination === UNPAID
    ? items.create(null, { ...input, condition: 'new' })
    : items.create(destination, { ...input, supplierId: undefined });
}
