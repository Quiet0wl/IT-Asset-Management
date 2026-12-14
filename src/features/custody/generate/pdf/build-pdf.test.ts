import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { DocumentData, DocumentItem } from '../document-data';
import { buildDocumentPdf } from './build-pdf';
import type { Branding } from '../branding';
import { FONT_FILES, type FontFiles } from '../fonts';

const publicDir = fileURLToPath(new URL('../../../../../public/', import.meta.url));

async function fonts(): Promise<FontFiles> {
  const entries = await Promise.all(Object.entries(FONT_FILES).map(async ([key, file]) => [key, new Uint8Array(await readFile(join(publicDir, 'fonts', file)))]));
  return Object.fromEntries(entries) as FontFiles;
}

const item = (index: number, type: string, brand: string, spec: string, serial: string, condition = 'Used'): DocumentItem => ({ index, type, brand, spec, serial, condition, qty: 1 });

const ITEMS = [
  item(1, 'MacBook Pro 16', 'Apple', 'A2991, M3 Max, 36 GB, 1 TB', 'NUKHBAWI1X9K2L3M', 'New'),
  item(2, 'Dell XPS 13', 'Dell', '9340, Core Ultra 7, 16 GB, 512 GB', 'DX13ABC'),
  item(3, 'LG UltraFine 27', 'LG', '27UQ850, 27 inch, 4K', 'LG27X0012'),
  item(4, 'Logitech MX Master 3S', 'Logitech', '910-006559, Graphite', '2311LZ0K8W', 'New'),
  item(5, 'USB-C 96W power adapter', 'Apple', 'A2166', '', 'New'),
];

function data(items: DocumentItem[], company: string, legal = ''): DocumentData {
  return {
    kind: 'acknowledgement',
    FormNumber: `${company.toUpperCase()}-2026-0007`, Company: company, Date: '04/11/2026', Name: 'Bader Al-Hamdan', EmployeeNumber: 'F1001',
    ID: '1012345678', Department: 'Information Technology', Designation: 'IT Lead', ContactNumber: '0501234567', items,
    CompanyLegalName: legal,
  };
}

async function save(name: string, bytes: Uint8Array): Promise<void> {
  const dir = process.env.ACK_SAMPLES_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), bytes);
}

describe('acknowledgement PDF', () => {
  it('renders Nukhbawi forms with 1 and 5 items on one page, with logo, company name and footer', async () => {
    const files = await fonts();
    const logo = { bytes: new Uint8Array(await readFile(join(publicDir, 'branding', 'nukhbawi.png'))), type: 'png' as const };
    const branding: Branding = { accent: '#525252', companyName: 'Nukhbawi', logo };
    const legal = 'شركة النخبوي القابضة';
    const one = await buildDocumentPdf(data(ITEMS.slice(0, 1), 'Nukhbawi', legal), branding, files);
    const five = await buildDocumentPdf(data(ITEMS, 'Nukhbawi', legal), branding, files);
    await save('nukhbawi-1-item.pdf', one);
    await save('nukhbawi-5-items.pdf', five);
    expect((await PDFDocument.load(one)).getPageCount()).toBe(1);
    const fiveDoc = await PDFDocument.load(five);
    expect(fiveDoc.getPageCount()).toBe(1);
    expect(fiveDoc.getTitle()).toBe('NUKHBAWI-2026-0007 Asset Acknowledgement');
    expect(five.length).toBeLessThan(400_000);
  });

  it('prints the company name alone and an empty footer when there is no logo and no legal name', async () => {
    const files = await fonts();
    const bytes = await buildDocumentPdf(data(ITEMS.slice(0, 2), 'Lamsa'), { accent: '#666666', companyName: 'Lamsa', logo: null }, files);
    await save('lamsa-no-branding.pdf', bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it('continues the asset table on a second page with its header when there are many items', async () => {
    const files = await fonts();
    const many = Array.from({ length: 28 }, (_, i) => item(i + 1, `Device ${i + 1}`, 'Brand', 'Model, spec', `SN${String(i).padStart(6, '0')}`));
    const bytes = await buildDocumentPdf(data(many, 'Lamsa'), { accent: '#666666', companyName: 'Lamsa', logo: null }, files);
    await save('lamsa-28-items.pdf', bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });
});
