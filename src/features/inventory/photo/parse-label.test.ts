import { describe, expect, it } from 'vitest';
import { appleModels } from './apple-models';
import { readLabel } from './parse-label';

const TYPES = ['Laptop', 'Desktop', 'Tablet', 'Monitor'];

describe('Apple model numbers', () => {
  it('names the one model an A-number stands for', () => {
    expect(appleModels('a3113', null)).toEqual([{ family: 'MacBook Air', size: '13', chips: ['M3'] }]);
    expect(appleModels('A2588', null)).toEqual([{ family: 'iPad Air', size: '10.9', chips: ['M1'] }]);
    expect(appleModels('A0000', null)).toEqual([]);
  });

  it('needs the EMC number when two models share an A-number', () => {
    expect(appleModels('A2338', null).map((m) => m.chips)).toEqual([['M1'], ['M2']]);
    expect(appleModels('A2338', '8162')).toEqual([{ family: 'MacBook Pro', size: '13', chips: ['M2'] }]);
    expect(appleModels('A2338', '9999')).toHaveLength(2);
  });
});

describe('reading a label', () => {
  it('names a Mac from the text engraved on it', () => {
    const reading = readLabel('Designed by Apple in California Assembled in China\nModel A3113 EMC 8611 20.3V 3.25A\nSerial FVFSAMPLE01X', 'device', TYPES);
    expect(reading.fields).toEqual({ kind: 'device', category: 'Laptop', name: 'MacBook Air 13" M3', brand: 'Apple', model: 'MacBook Air 13" M3', serial: 'FVFSAMPLE01X', specs: 'M3' });
    expect(Object.keys(reading.marks)).toEqual(['specs']);
    expect(reading.note).toBeNull();
  });

  it('uses the EMC number to tell two models with one A-number apart', () => {
    expect(readLabel('Model A2338 EMC 3578 Serial C02SAMPLE002', 'device', TYPES).fields.model).toBe('MacBook Pro 13" M1');
    expect(readLabel('Model A2338 EMC 8162 Serial C02SAMPLE002', 'device', TYPES).fields.model).toBe('MacBook Pro 13" M2');
  });

  it('fills what is known and leaves the model empty when the numbers stand for several models', () => {
    const shared = readLabel('Model A2338 Serial C02SAMPLE002', 'device', TYPES);
    expect(shared.fields).toMatchObject({ category: 'Laptop', brand: 'Apple', name: 'MacBook Pro 13"', model: '', serial: 'C02SAMPLE002', specs: '' });
    expect(shared.marks.model).toBe('The photo does not say which model this is.');
    expect(shared.note).toBe('A2338 stands for more than one model: MacBook Pro 13" M1, MacBook Pro 13" M2.');
    const twoChips = readLabel('Model A2442 EMC 3650', 'device', TYPES);
    expect(twoChips.fields).toMatchObject({ name: 'MacBook Pro 14"', model: '', serial: null });
    expect(twoChips.note).toBe('A2442 stands for more than one model: MacBook Pro 14" M1 Pro, MacBook Pro 14" M1 Max.');
    expect(Object.keys(twoChips.marks)).toEqual(['serial', 'model', 'specs']);
  });

  it('knows an Intel Mac is Intel even when the processor is not named', () => {
    expect(readLabel('Model A2141 EMC 3347 Serial C02SAMPLE003', 'device', TYPES).fields).toMatchObject({ model: 'MacBook Pro 16" Intel', specs: '' });
  });

  it('takes model, chip, memory, storage and serial from a box label as printed', () => {
    const text = 'MacBook Air\n13.6-inch / Apple M3 chip with 8-core CPU and 10-core GPU / 16GB unified memory / 512GB SSD storage\nPart No. MXXX0LL/A\n(S) Serial No. FVFSAMPLE04Y\nModel A3113';
    const reading = readLabel(text, 'device', TYPES);
    expect(reading.fields).toEqual({ kind: 'device', category: 'Laptop', name: 'MacBook Air 13" M3', brand: 'Apple', model: 'MacBook Air 13" M3', serial: 'FVFSAMPLE04Y', specs: 'M3, 16 GB, 512 GB' });
    expect(reading.marks).toEqual({});
  });

  it('lets the chip printed on a box choose among the chips one number covers', () => {
    const reading = readLabel('MacBook Pro 14-inch\nApple M1 Max chip, 32GB memory, 1TB SSD\nModel A2442 Serial No. C02SAMPLE005', 'device', TYPES);
    expect(reading.fields).toMatchObject({ model: 'MacBook Pro 14" M1 Max', specs: 'M1 Max, 32 GB, 1 TB' });
    expect(reading.note).toBeNull();
  });

  it('reads a box label that carries no A-number', () => {
    const reading = readLabel('iMac 24-inch M4 16GB 256GB SSD\nSerial Number: H4NSAMPLE06', 'device', TYPES);
    expect(reading.fields).toMatchObject({ category: 'Desktop', brand: 'Apple', model: 'iMac 24" M4', serial: 'H4NSAMPLE06', specs: 'M4, 16 GB, 256 GB' });
  });

  it('writes the type the way the inventory already writes it', () => {
    expect(readLabel('iPad Air Model A2588 Serial DMPSAMPLE07', 'device', TYPES).fields).toMatchObject({ category: 'Tablet', model: 'iPad Air 10.9" M1' });
    expect(readLabel('iPad Air Model A2588 Serial DMPSAMPLE07', 'device', ['iPad']).fields.category).toBe('iPad');
  });

  it('reads another brand as printed, and an accessory as an accessory', () => {
    const laptop = readLabel('Lenovo\nProduct Name: ThinkPad T14 Gen 4\nAMD Ryzen 7 PRO, 32GB RAM, 1TB SSD\nS/N: PFSAMPLE8', 'device', TYPES);
    expect(laptop.fields).toMatchObject({ kind: 'device', brand: 'Lenovo', model: 'ThinkPad T14 Gen 4', name: 'ThinkPad T14 Gen 4', serial: 'PFSAMPLE8', specs: 'Ryzen 7 PRO, 32 GB, 1 TB' });
    expect(laptop.marks).toEqual({ category: 'The type was not read.' });
    const monitor = readLabel('LG UltraFine Monitor\nModel: 27UP850-W\nSerial No. 204SAMPLE09', 'device', TYPES);
    expect(monitor.fields).toMatchObject({ kind: 'accessory', category: 'Monitor', brand: 'LG', model: '27UP850-W', serial: '204SAMPLE09' });
  });

  it('leaves everything empty and marked when the text says nothing', () => {
    const reading = readLabel('lorem ipsum 12345', 'accessory', TYPES);
    expect(reading.fields).toEqual({ kind: 'accessory', category: '', name: '', brand: '', model: '', serial: null, specs: '' });
    expect(Object.keys(reading.marks)).toEqual(['serial', 'category', 'brand', 'model', 'specs']);
    expect(reading.score).toBe(0);
    expect(readLabel('Model A9999 Serial C02SAMPLE010', 'device', TYPES).note).toBe('Model A9999 is not in the list of Apple models, so the model was not named.');
  });
});
