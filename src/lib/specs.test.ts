import { describe, expect, it } from 'vitest';
import { memoryAndStorage, sameSizes, specLine } from './specs';

describe('memory and storage in a specification', () => {
  it('takes sizes with their word as written', () => {
    expect(memoryAndStorage('Apple M3 chip, 16GB unified memory, 512GB SSD storage')).toEqual({ memory: 16, storage: 512 });
    expect(memoryAndStorage('1TB SSD, 32 GB RAM')).toEqual({ memory: 32, storage: 1024 });
  });

  it('takes the smaller of two bare sizes as the memory', () => {
    expect(memoryAndStorage('18 GB, 512 GB')).toEqual({ memory: 18, storage: 512 });
    expect(memoryAndStorage('Ryzen 7 PRO 7840U, 32 GB, 1 TB')).toEqual({ memory: 32, storage: 1024 });
  });

  it('reads a single bare size as memory up to 128 GB and as storage above', () => {
    expect(memoryAndStorage('M2, 16 GB')).toEqual({ memory: 16, storage: null });
    expect(memoryAndStorage('256 GB, Wi-Fi')).toEqual({ memory: null, storage: 256 });
    expect(memoryAndStorage('27 inch, QHD')).toEqual({ memory: null, storage: null });
  });

  it('compares and writes them', () => {
    expect(sameSizes(memoryAndStorage('16 GB, 512 GB'), memoryAndStorage('16GB memory / 512GB SSD'))).toBe(true);
    expect(sameSizes(memoryAndStorage('16 GB, 512 GB'), memoryAndStorage('24 GB, 512 GB'))).toBe(false);
    expect(specLine('M3', { memory: 16, storage: 1024 })).toBe('M3, 16 GB, 1 TB');
    expect(specLine('M3', { memory: null, storage: null })).toBe('M3');
  });
});
