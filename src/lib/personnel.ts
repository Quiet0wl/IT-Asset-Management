const KIND_ORDER = 'ETC';

export function personnelOrder(number: string): string {
  const clean = number.trim().toUpperCase();
  if (!clean) return '';
  const match = /^(.*?)([A-Z])(\d+)\D*$/.exec(clean);
  if (!match) return `9 ${clean}`;
  const [, prefix = '', letter = '', digits = ''] = match;
  const rank = KIND_ORDER.indexOf(letter);
  return `${rank < 0 ? KIND_ORDER.length : rank} ${digits.padStart(12, '0')} ${prefix}${letter}`;
}
