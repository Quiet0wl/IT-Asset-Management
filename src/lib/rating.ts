import type { Item } from '@/data/types';

export const RATINGS = ['Excellent', 'Good', 'Fair', 'Basic', 'Old'] as const;
export type Rating = (typeof RATINGS)[number];

const rank = (rating: string): number => (RATINGS as readonly string[]).indexOf(rating.trim());

export const ratingOrder = (rating: string): number | '' => {
  const place = rank(rating);
  return place < 0 ? '' : place;
};

export function newestBestFirst(a: Pick<Item, 'rating' | 'createdAt'>, b: Pick<Item, 'rating' | 'createdAt'>): number {
  const place = (rating: string) => { const r = rank(rating); return r < 0 ? RATINGS.length : r; };
  return place(a.rating) - place(b.rating) || b.createdAt.localeCompare(a.createdAt);
}

type Described = Pick<Item, 'name' | 'brand' | 'model'>;

export function isMac(item: Described): boolean {
  const brand = item.brand.trim();
  return /mac/i.test(`${item.name} ${item.model}`) && (!brand || /apple/i.test(brand));
}

export function ratingFromModel(item: Described): Rating | null {
  if (!isMac(item)) return null;
  const chip = item.model.match(/\bM(\d{1,2})\b/i);
  if (chip) {
    const generation = Number(chip[1]);
    if (generation >= 4) return 'Excellent';
    return generation === 3 ? 'Good' : generation === 2 ? 'Fair' : generation === 1 ? 'Basic' : null;
  }
  return /\bintel\b|\bi[3579]\b/i.test(item.model) ? 'Old' : null;
}
