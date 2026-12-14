export interface ArabicPlural {
  zero?: string;
  one: string;
  two: string;
  few: string;
  many: string;
  other: string;
}

export interface ArabicArea {
  strings: Record<string, string>;
  plurals?: Record<string, ArabicPlural>;
}
