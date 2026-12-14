import type { Item } from '@/data/types';
import { itemType } from '@/lib/derive';
import { memoryAndStorage, sameSizes } from '@/lib/specs';

export interface OwnStockMatch {
  same: Item[];
  otherSizes: Item[];
  similar: Item[];
}

const words = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const modelOf = (item: Item): string => words(item.model || item.name);
const sizesOf = (item: Item) => memoryAndStorage(item.specs);

export function ownStockMatch(picked: Item, ownStock: Item[], matchSizes: boolean): OwnStockMatch {
  const model = modelOf(picked);
  const sameModel = model ? ownStock.filter((own) => modelOf(own) === model) : [];
  const same = matchSizes ? sameModel.filter((own) => sameSizes(sizesOf(own), sizesOf(picked))) : sameModel;
  if (same.length) return { same, otherSizes: [], similar: [] };
  const type = words(itemType(picked));
  const similar = type ? ownStock.filter((own) => own.kind === picked.kind && words(itemType(own)) === type && !sameModel.includes(own)) : [];
  return { same, otherSizes: sameModel, similar };
}
