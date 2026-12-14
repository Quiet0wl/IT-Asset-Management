import { describe, expect, it } from 'vitest';
import { isMac, ratingFromModel } from './rating';

const mac = (model: string, name = 'Laptop', brand = 'Apple') => ({ name, brand, model });

describe('device rating', () => {
  it('reads the chip of a Mac from its model', () => {
    expect(ratingFromModel(mac('MacBook Air 13" M1'))).toBe('Basic');
    expect(ratingFromModel(mac('MacBook Pro 13" M2'))).toBe('Fair');
    expect(ratingFromModel(mac('MacBook Pro 14" M3 Pro'))).toBe('Good');
    expect(ratingFromModel(mac('MacBook Pro 16" M4 Pro'))).toBe('Excellent');
    expect(ratingFromModel(mac('Mac Studio M5', 'Mac Studio'))).toBe('Excellent');
    expect(ratingFromModel(mac('iMac 27" i5', 'iMac'))).toBe('Old');
    expect(ratingFromModel(mac('MacBook Pro 15" Intel'))).toBe('Old');
  });

  it('leaves the rating alone when the chip cannot be read or the item is not a Mac', () => {
    expect(ratingFromModel(mac('MacBook Pro 14"'))).toBeNull();
    expect(ratingFromModel(mac('A2918', 'MacBook Pro 14'))).toBeNull();
    expect(ratingFromModel({ name: 'Laptop', brand: 'Lenovo', model: 'ThinkPad T14 i7' })).toBeNull();
    expect(ratingFromModel({ name: 'iPad', brand: 'Apple', model: 'iPad Pro 13" M5' })).toBeNull();
    expect(isMac({ name: 'Mac mini', brand: '', model: 'M2' })).toBe(true);
  });
});
