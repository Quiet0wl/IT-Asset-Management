import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AR, AR_PLURALS, AREAS } from './ar';

const SOURCE = join(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === 'i18n' ? [] : files(path);
  return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
});
const code = files(SOURCE).map((path) => ({ path, text: readFileSync(path, 'utf-8') }));

function literals(fn: string, argument: 0 | 1): Array<{ key: string; path: string }> {
  const found: Array<{ key: string; path: string }> = [];
  const head = argument === 0 ? `\\b${fn}\\(\\s*` : `\\b${fn}\\(\\s*[^,()]+(?:\\([^()]*\\))?\\s*,\\s*`;
  const string = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|\x60((?:[^\x60\\$]|\\.)*)\x60`;
  const pattern = new RegExp(head + `(?:${string})`, 'g');
  for (const { path, text } of code) {
    for (const m of text.matchAll(pattern)) {
      const raw = m[1] ?? m[2] ?? m[3] ?? '';
      found.push({ key: raw.replace(/\\(['"`\\])/g, '$1'), path: path.slice(SOURCE.length + 1) });
    }
  }
  return found;
}

const places = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('the Arabic dictionary', () => {
  it('has every text the site asks for', () => {
    const missing = [...literals('t', 0), ...literals('tx', 0)].filter(({ key }) => !(key in AR));
    expect(missing.map(({ key, path }) => `${path}: ${key}`)).toEqual([]);
  });

  it('has the Arabic forms of every counted noun', () => {
    const missing = [...literals('tn', 1), ...literals('plural', 1)].filter(({ key }) => !(key in AR_PLURALS));
    expect(missing.map(({ key, path }) => `${path}: ${key}`)).toEqual([]);
  });

  it('keeps the {places} of each text', () => {
    const wrong = Object.entries(AR).filter(([english, arabic]) => places(english).join() !== places(arabic).join());
    expect(wrong).toEqual([]);
  });

  it('writes each text in one area only', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [area, { strings, plurals }] of Object.entries(AREAS)) {
      for (const key of [...Object.keys(strings), ...Object.keys(plurals ?? {}).map((k) => `plural:${k}`)]) {
        if (seen.has(key)) twice.push(`${key} (${seen.get(key)} and ${area})`);
        else seen.set(key, area);
      }
    }
    expect(twice).toEqual([]);
  });

  it('is written in Arabic', () => {
    const latinOnly = Object.entries(AR).filter(([english, arabic]) => english !== 'English' && !/[؀-ۿ]/.test(arabic));
    expect(latinOnly.map(([english]) => english)).toEqual([]);
  });
});
