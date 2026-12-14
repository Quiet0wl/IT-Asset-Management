export interface Sizes { memory: number | null; storage: number | null }

const SIZE = /(\d+(?:\.\d+)?)\s*(TB|GB)\b/gi;
const MEMORY_WORD = /^\s*(?:of\s+)?(?:unified\s+)?(?:memory|ram|ddr)/i;
const STORAGE_WORD = /^\s*(?:of\s+)?(?:ssd|storage|hdd|flash|nvme)/i;
const LARGEST_MEMORY_GB = 128;

export function memoryAndStorage(text: string): Sizes {
  const out: Sizes = { memory: null, storage: null };
  const plain: number[] = [];
  for (const match of text.matchAll(SIZE)) {
    const gb = Number(match[1]) * (match[2]?.toUpperCase() === 'TB' ? 1024 : 1);
    const after = text.slice((match.index ?? 0) + match[0].length);
    if (MEMORY_WORD.test(after)) out.memory ??= gb;
    else if (STORAGE_WORD.test(after)) out.storage ??= gb;
    else plain.push(gb);
  }
  plain.sort((a, b) => a - b);
  if (out.memory === null && out.storage === null) {
    if (plain.length >= 2) { out.memory = plain[0] ?? null; out.storage = plain[plain.length - 1] ?? null; }
    else if (plain.length === 1) { const only = plain[0] ?? 0; if (only <= LARGEST_MEMORY_GB) out.memory = only; else out.storage = only; }
  } else if (out.memory === null) {
    out.memory = plain[0] ?? null;
  } else if (out.storage === null) {
    out.storage = plain[plain.length - 1] ?? null;
  }
  return out;
}

export const sameSizes = (a: Sizes, b: Sizes): boolean => a.memory === b.memory && a.storage === b.storage;

const sizeText = (gb: number): string => (gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024} TB` : `${gb} GB`);

export function specLine(chip: string, sizes: Sizes): string {
  return [chip.trim(), sizes.memory === null ? '' : sizeText(sizes.memory), sizes.storage === null ? '' : sizeText(sizes.storage)].filter(Boolean).join(', ');
}
