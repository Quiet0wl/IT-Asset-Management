export type SortOrder = '' | 'az' | 'za';

export function sortByName<T extends { name: string }>(list: T[], sort: SortOrder): T[] {
  if (sort === 'az') return [...list].sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'za') return [...list].sort((a, b) => b.name.localeCompare(a.name));
  return list;
}
