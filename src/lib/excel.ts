import { safeFilename } from './download';

export type SheetRow = string[];

export async function readSheet(file: File): Promise<SheetRow[]> {
  const XLSX = await import('xlsx');
  const isCsv = /\.csv$/i.test(file.name);
  const workbook = isCsv
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const first = workbook.SheetNames[0];
  if (!first) return [];
  const sheet = workbook.Sheets[first];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false });
  return rows.map((row) => row.map((cell) => String(cell ?? '').trim()));
}

export async function readWorkbook(file: File): Promise<Record<string, SheetRow[]>> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const out: Record<string, SheetRow[]> = {};
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false });
    out[name] = rows.map((row) => row.map((cell) => String(cell ?? '').trim()));
  }
  return out;
}

export async function exportRows(rows: Array<Record<string, string | number | null>>, sheetName: string, filename: string): Promise<void> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), sheetName.slice(0, 31));
  XLSX.writeFile(workbook, safeFilename(filename));
}
