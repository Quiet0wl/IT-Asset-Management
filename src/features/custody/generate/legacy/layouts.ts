import type { LegacyCell, LegacyLayout } from './layout';

// Mirrors public/legacy-templates/nukhbawi.docx; the PDF draws the table on nukhbawi.pdf, which holds the header and footer.
const cell = (span: number, text: string | string[], extra: Partial<LegacyCell> = {}): LegacyCell => ({
  span, lines: Array.isArray(text) ? text : [text], align: 'left', vAlign: 'center', size: 10, ...extra,
});

export const LEGACY_LAYOUT: LegacyLayout = {
  page: [595.3, 841.9], x: 56.7, top: 116, columns: [92, 134, 104, 152], bottomLimit: 752,
  rows: [
    { height: 54, cells: [cell(4, 'Asset Handover Form', { align: 'center', size: 16 })] },
    { height: 24, cells: [cell(2, 'Employee details'), cell(1, 'Date'), cell(1, '{{Date}}')] },
    { height: 22, cells: [cell(1, 'Name'), cell(1, '{{Name}}'), cell(1, 'Designation'), cell(1, '{{Designation}}')] },
    { height: 22, cells: [cell(1, 'Company'), cell(1, 'Nukhbawi Group'), cell(1, 'Contact Number'), cell(1, '{{ContactNumber}}')] },
    { height: 22, cells: [cell(1, 'Department'), cell(1, '{{Department}}'), cell(1, 'ID'), cell(1, '{{ID}}')] },
    { height: 22, cells: [cell(1, 'Item Type'), cell(1, '{{Item Type}}'), cell(1, 'Serial Number'), cell(1, '{{SerialNumber}}')] },
    { height: 26, cells: [cell(1, 'Brand'), cell(1, '{{Brands}}'), cell(1, 'Model Number'), cell(1, '{{ModelNumber}}')] },
    { height: 104, cells: [cell(4, ['Specification:', '', '{{Specification}}'], { vAlign: 'top' })] },
    { height: 26, cells: [cell(4, 'Undertaking:', { vAlign: 'top', noBottom: true })] },
    { height: 84, cells: [cell(4, 'I confirm that I have received the items listed above in the stated condition. I will use them for company work only, keep them safe, and report any loss or damage to the IT department at once. When my employment ends, or when asked, I will hand them back in working order. I accept that the cost of an item lost or damaged through misuse may be deducted from my salary.', { vAlign: 'top', noTop: true })] },
    { height: 16, cells: [cell(4, [], { fill: '#D4D4D4' })] },
    { height: 22, cells: [cell(2, 'Employee Signature', { align: 'center' }), cell(2, 'IT Department Signature', { align: 'center' })] },
    { height: 70, cells: [cell(2, [], { vAlign: 'top' }), cell(2, [], { vAlign: 'top' })] },
  ],
};
