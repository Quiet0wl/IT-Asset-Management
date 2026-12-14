import { describe, expect, it } from 'vitest';
import { companyOfName, kindOfName, planDocuments } from './match';

const companies = ['Afaq', 'Sanad', 'Nukhbawi', 'Midad', 'Wahj', 'Masar', 'Lamsa', 'Nawa', 'Rakeez', 'Wasl', 'Rasm'].map((name) => ({ id: `co-${name}`, name }));
const file = (name: string, size = 1000) => ({ name, size });
const at = (path: string, size?: number) => ({ path, file: file(path.split('/').pop()!, size) });

describe('company documents: what a name stands for', () => {
  it('reads the document from the folder name, whatever its spelling', () => {
    expect(['Commercial Registration', 'commercial_registration', 'CR', 'VAT Certificate', 'vat', 'National Address', 'national-address', 'Company Documents', 'Afaq'].map(kindOfName))
      .toEqual(['commercial_registration', 'commercial_registration', 'commercial_registration', 'vat_certificate', 'vat_certificate', 'national_address', 'national_address', null, null]);
  });

  it('reads the company from the file name, exactly or contained', () => {
    expect(companyOfName('Afaq.pdf', companies)?.name).toBe('Afaq');
    expect(companyOfName('rasm.JPG', companies)?.name).toBe('Rasm');
    expect(companyOfName('Lamsa VAT 2026.pdf', companies)?.name).toBe('Lamsa');
    expect(companyOfName('Unknown.pdf', companies)).toBeNull();
    expect(companyOfName('Lamsa and Rakeez.pdf', companies)).toBeNull();
  });
});

describe('company documents: one folder dropped, every file in its place', () => {
  const names = companies.map((c) => c.name);
  const folder = [
    ...names.map((n) => at(`Company Documents/Commercial Registration/${n}.pdf`)),
    ...names.map((n) => at(`Company Documents/VAT Certificate/${n}.pdf`)),
    ...names.map((n, i) => at(`Company Documents/National Address/${n}.${i % 2 ? 'jpg' : 'pdf'}`)),
  ];

  it('places all 33 files of the folder, JPG included', () => {
    const plan = planDocuments(folder, companies, []);
    expect(plan.placed).toHaveLength(33);
    expect(plan.notPlaced).toEqual([]);
    expect(plan.placed.find((p) => p.path.endsWith('National Address/Sanad.jpg'))).toMatchObject({ companyId: 'co-Sanad', kind: 'national_address', replaces: false });
  });

  it('says which places already hold a document', () => {
    const plan = planDocuments(folder, companies, [{ companyId: 'co-Nukhbawi', kind: 'vat_certificate' }]);
    expect(plan.placed.filter((p) => p.replaces).map((p) => p.path)).toEqual(['Company Documents/VAT Certificate/Nukhbawi.pdf']);
  });

  it('keeps out what does not match, with the reason, and skips the computer\'s own files', () => {
    const plan = planDocuments([
      at('Company Documents/notes.txt'), at('Company Documents/Thumbs.db'), at('Company Documents/.DS_Store'), at('Company Documents/Nukhbawi.pdf'),
      at('Company Documents/VAT Certificate/Somebody.pdf'), at('Company Documents/VAT Certificate/Rakeez.pdf', 30 * 1024 * 1024),
      at('Company Documents/VAT Certificate/Lamsa.pdf'), at('Company Documents/VAT Certificate/old/Lamsa.pdf'),
    ], companies, []);
    expect(plan.placed).toEqual([]);
    expect(plan.notPlaced.map((n) => [n.path, n.reason])).toEqual([
      ['Company Documents/notes.txt', 'Not a PDF or an image (JPG, PNG, WebP)'],
      ['Company Documents/Nukhbawi.pdf', 'No Commercial Registration, VAT Certificate or National Address folder above it'],
      ['Company Documents/VAT Certificate/Somebody.pdf', 'The file name is not the name of one of the companies'],
      ['Company Documents/VAT Certificate/Rakeez.pdf', 'Larger than 20 MB'],
      ['Company Documents/VAT Certificate/Lamsa.pdf', 'More than one file for the VAT Certificate of Lamsa'],
      ['Company Documents/VAT Certificate/old/Lamsa.pdf', 'More than one file for the VAT Certificate of Lamsa'],
    ]);
  });

  it('takes the document from the file name when files are picked without their folder', () => {
    const plan = planDocuments([at('Midad National Address.jpg'), at('Afaq.pdf')], companies, []);
    expect(plan.placed.map((p) => [p.companyId, p.kind])).toEqual([['co-Midad', 'national_address']]);
    expect(plan.notPlaced.map((n) => n.path)).toEqual(['Afaq.pdf']);
  });
});
