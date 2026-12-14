export interface LegacyCell {
  span: number;
  lines: string[];
  align: 'left' | 'center';
  vAlign: 'top' | 'center';
  size: number;
  fill?: string;
  noTop?: boolean;
  noBottom?: boolean;
}

export interface LegacyRow {
  height: number;
  cells: LegacyCell[];
}

export interface LegacyLayout {
  page: [number, number];
  x: number;
  top: number;
  columns: number[];
  bottomLimit: number;
  rows: LegacyRow[];
}
