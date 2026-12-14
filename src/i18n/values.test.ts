import { describe, expect, it } from 'vitest';
import { bareColour, colour, localValue, splitBilingual } from './values';

describe('values shown in either language', () => {
  it('splits an English and Arabic value whether its dash has spaces or not, and never at a dash inside a language', () => {
    expect(splitBilingual('Community management - إدارة التفاعل')).toEqual({ english: 'Community management', arabic: 'إدارة التفاعل' });
    expect(splitBilingual('Marketing and Sales-التسويق والمبيعات')).toEqual({ english: 'Marketing and Sales', arabic: 'التسويق والمبيعات' });
    expect(splitBilingual('التسويق-Marketing')).toEqual({ english: 'Marketing', arabic: 'التسويق' });
    expect(splitBilingual('E-commerce - التجارة الإلكترونية')).toEqual({ english: 'E-commerce', arabic: 'التجارة الإلكترونية' });
    expect(splitBilingual('Front-end Developer')).toBeNull();
    expect(splitBilingual('Sales')).toBeNull();
  });

  it('shows a colour stored with a question mark without it', () => {
    expect(bareColour('Space Gray?')).toBe('Space Gray');
    expect(bareColour('Silver ?')).toBe('Silver');
    expect(colour('Midnight')).toBe('Midnight');
    expect(colour('Space Gray?')).toBe('Space Gray');
  });

  it('shows a value of both languages in the language of the site only (English here), and any other value as it is', () => {
    expect(localValue('General Administration - الادارة العامة')).toBe('General Administration');
    expect(localValue('Marketing and Sales-التسويق والمبيعات')).toBe('Marketing and Sales');
    expect(localValue('Sales')).toBe('Sales');
    expect(localValue('', 'مصمم')).toBe('مصمم');
    expect(localValue('Designer', 'مصمم')).toBe('Designer');
  });
});
