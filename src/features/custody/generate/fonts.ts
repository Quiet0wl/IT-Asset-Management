import { AppError } from '@/lib/errors';

export interface FontFiles {
  sans: Uint8Array;
  sansBold: Uint8Array;
  mono: Uint8Array;
  arabic: Uint8Array;
  arabicBold: Uint8Array;
}

export const FONT_FILES: Record<keyof FontFiles, string> = {
  sans: 'IBMPlexSans-Regular.ttf',
  sansBold: 'IBMPlexSans-Bold.ttf',
  mono: 'IBMPlexMono-Regular.ttf',
  arabic: 'IBMPlexSansArabic-Regular.ttf',
  arabicBold: 'IBMPlexSansArabic-Bold.ttf',
};

let cached: Promise<FontFiles> | undefined;

async function fetchFont(file: string): Promise<Uint8Array> {
  const response = await fetch(`/fonts/${file}`);
  if (!response.ok) throw new AppError(`The PDF font ${file} is missing from the build.`);
  return new Uint8Array(await response.arrayBuffer());
}

export function loadFontFiles(): Promise<FontFiles> {
  if (!cached) {
    cached = (async () => {
      const entries = Object.entries(FONT_FILES) as Array<[keyof FontFiles, string]>;
      const bytes = await Promise.all(entries.map(([, file]) => fetchFont(file)));
      return Object.fromEntries(entries.map(([key], i) => [key, bytes[i]])) as unknown as FontFiles;
    })();
    cached.catch(() => { cached = undefined; });
  }
  return cached;
}
