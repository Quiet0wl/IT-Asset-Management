import { DOCX_TYPE } from '@/lib/download';
import { SHEET_COLUMNS } from '@/features/settings/fullimport/parse';

const EMPLOYEES = [
  ['LM-0201', 'Sarah Al-Zahrani', 'Nukhbawi', 'sarah.al-zahrani@example.com', '+966500000201', '1011111201', 'Media Planner', 'مخطط إعلامي', '4010', 'Media', 'Planner', '2023-04-02', 'Areej Al-Mutlaq'],
  ['LM-0202', 'Rayan Al-Qahtani', 'Nukhbawi', 'rayan.al-qahtani@example.com', '+966500000202', '1011111202', 'Video Editor', 'محرر فيديو', '4020', 'Production', 'Editor', '2024-09-15', 'Areej Al-Mutlaq'],
  ['NK-0301', 'Rahaf Al-Jaber', 'Lamsa', 'rahaf.al-jaber@example.com', '+966500000301', '1011111301', 'Accountant', 'محاسب', '1010', 'Finance', 'Accountant', '2022-01-10', 'Ruba Al-Ajmi'],
];

const SIGNED = [
  ['Nukhbawi - Sarah Al-Zahrani - 2024-05-12.pdf', 'Nukhbawi', 'LM-0201', '2024-05-12'],
  ['Lamsa - Rahaf Al-Jaber - 2023-02-01.pdf', 'Lamsa', 'NK-0301', '2023-02-01'],
];

const ITEMS = [
  ['Nukhbawi', 'SMPL-MBA-0001', 'Device', 'Laptop', 'Apple', 'MacBook Air 13" M3', 'Midnight', 'New', 'Good', 'Assigned', 'LM-0201', 'Nukhbawi - Sarah Al-Zahrani - 2024-05-12.pdf', '2024-05-12', ''],
  ['Nukhbawi', '', 'Accessory', 'Mouse', 'Apple', 'Magic Mouse', '', 'New', '', 'Assigned', 'LM-0201', 'Nukhbawi - Sarah Al-Zahrani - 2024-05-12.pdf', '2024-05-12', 'No serial on the signed form'],
  ['Lamsa', 'SMPL-MBP-0002', 'Device', 'Laptop', 'Apple', 'MacBook Pro 16" i7', 'Space Gray', 'Used', 'Old', 'Assigned', 'NK-0301', 'Lamsa - Rahaf Al-Jaber - 2023-02-01.pdf', '2023-02-01', ''],
  ['Nukhbawi', 'SMPL-MBP-0003', 'Device', 'Laptop', 'Apple', 'MacBook Pro 14" M4', 'Space Black', 'Used', 'Excellent', 'On hold (legacy)', 'LM-0202', '', '2024-09-20', 'No signed acknowledgement found'],
  ['Nukhbawi', 'SMPL-MON-0004', 'Accessory', 'Monitor', 'LG', 'LG 27MR400-B 27"', '', 'Used', '', 'On hold (legacy)', 'LM-0202', '', '2024-09-20', 'No signed acknowledgement found'],
  ['Nukhbawi', 'SMPL-MBA-0005', 'Device', 'Laptop', 'Apple', 'MacBook Air 13" M1', 'Silver', 'Used', 'Basic', 'In stock', '', '', '2025-01-05', 'Confirmed in stock'],
  ['', 'SMPL-IPD-0006', 'Device', 'iPad', 'Apple', 'iPad Pro 13" M5', 'Silver', 'Used', '', 'In stock', '', '', '2025-01-05', 'Seen in the stock count; company not known yet'],
  ['', 'SMPL-MBA-0008', 'Device', 'Laptop', 'Apple', 'MacBook Air 15" M4', 'Sky Blue', 'New', 'Excellent', 'Unpaid stock', '', '', '', 'Still sealed', 'Harbour Lane Tech'],
];

async function workbook(): Promise<File> {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([SHEET_COLUMNS.Employees, ...EMPLOYEES]), 'Employees');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([SHEET_COLUMNS.Items, ...ITEMS]), 'Items');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([SHEET_COLUMNS.Documents, ...SIGNED]), 'Documents');
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([bytes], 'Sample import.xlsx', { type: DOCX_TYPE.replace('wordprocessingml.document', 'spreadsheetml.sheet') });
}

async function archive(): Promise<File> {
  const [{ default: PizZip }, { PDFDocument, StandardFonts }] = await Promise.all([import('pizzip'), import('pdf-lib')]);
  const zip = new PizZip();
  for (const [name, company] of SIGNED) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    page.drawText(`Sample signed acknowledgement: ${name}`, { x: 60, y: 760, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
    zip.file(`Signed copies/${company}/${name}`, await doc.save());
  }
  return new File([zip.generate({ type: 'arraybuffer' })], 'Sample signed copies.zip', { type: 'application/zip' });
}

export async function sampleImportFiles(): Promise<{ workbook: File; archive: File }> {
  const [book, zip] = await Promise.all([workbook(), archive()]);
  return { workbook: book, archive: zip };
}
