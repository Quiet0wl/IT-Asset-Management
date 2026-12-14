import { describe, expect, it } from 'vitest';
import { docxHasSignature } from './docx';
import { cellBelow, cellOf, hasInk, type Bitmap, type Rect } from './ink';
import { employeeBox, findLabel, EMPLOYEE_LABEL, type PageWord } from './locate';

function page(width: number, height: number, paper = 255): Bitmap {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(paper) };
}
function dot(b: Bitmap, x: number, y: number, value = 20): void {
  if (x < 0 || y < 0 || x >= b.width || y >= b.height) return;
  const i = (y * b.width + x) * 4;
  b.data[i] = value; b.data[i + 1] = value; b.data[i + 2] = value;
}
function frame(b: Bitmap, r: Rect, value = 20): void {
  for (let x = r.x0; x <= r.x1; x++) { dot(b, x, r.y0, value); dot(b, x, r.y0 + 1, value); dot(b, x, r.y1, value); dot(b, x, r.y1 + 1, value); }
  for (let y = r.y0; y <= r.y1; y++) { dot(b, r.x0, y, value); dot(b, r.x0 + 1, y, value); dot(b, r.x1, y, value); dot(b, r.x1 + 1, y, value); }
}
function sign(b: Bitmap, r: Rect): void {
  const width = r.x1 - r.x0;
  for (let t = 0; t < width * 0.6; t += 0.25) {
    const x = Math.round(r.x0 + width * 0.2 + t);
    const y = Math.round((r.y0 + r.y1) / 2 + Math.sin(t / 9) * (r.y1 - r.y0) * 0.25);
    dot(b, x, y); dot(b, x, y + 1); dot(b, x + 1, y);
  }
}
function near(found: Rect, ideal: Rect, by = 4): void {
  for (const edge of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs(found[edge] - ideal[edge]), `${edge}: ${found[edge]} for ${ideal[edge]}`).toBeLessThanOrEqual(by);
}
const word = (text: string, x0: number, y0: number, w = 80, h = 18): PageWord => ({ text, x0, y0, x1: x0 + w, y1: y0 + h });

describe('signature check: pixels', () => {
  it('finds the cell of a label by its ruling lines, dark or light grey', () => {
    const cell = { x0: 100, y0: 120, x1: 380, y1: 220 };
    const label = { x0: 180, y0: 150, x1: 300, y1: 168 };
    for (const grey of [20, 205]) {
      const b = page(600, 400);
      frame(b, cell, grey);
      near(cellOf(b, label, { width: 300, height: 120 }), cell);
    }
    expect(cellOf(page(600, 400), label, { width: 100, height: 50 })).toEqual({ x0: 80, y0: 100, x1: 400, y1: 218 });
  });

  it('takes only a line across the whole width for the edge of a cell, also on a tilted scan', () => {
    const b = page(700, 500);
    const row = { x0: 100, y0: 100, x1: 500, y1: 130 };
    const box = { x0: 100, y0: 130, x1: 500, y1: 270 };
    frame(b, row);
    frame(b, box);
    for (let x = 180; x < 420; x++) { dot(b, x, 160, 150); dot(b, x, 161, 150); dot(b, x, 235); }
    near(cellBelow(b, cellOf(b, { x0: 240, y0: 106, x1: 360, y1: 124 }, { width: 350, height: 70 }), 240), box);

    const tilted = page(700, 500);
    const slope = (x: number) => Math.round((x - 100) * 0.0175);
    for (let x = 100; x <= 500; x++) for (const y of [100, 130, 270]) { dot(tilted, x, y + slope(x)); dot(tilted, x, y + slope(x) + 1); }
    for (let y = 100; y <= 277; y++) for (const x of [100, 500]) { dot(tilted, x, y); dot(tilted, x + 1, y); }
    near(cellBelow(tilted, cellOf(tilted, { x0: 240, y0: 109, x1: 360, y1: 127 }, { width: 350, height: 70 }), 240), { x0: 100, y0: 134, x1: 500, y1: 270 }, 9);
  });

  it('tells an empty box from a signed one, on white or grey paper', () => {
    for (const paper of [255, 205]) {
      const b = page(600, 400, paper);
      const cell = { x0: 100, y0: 120, x1: 380, y1: 220 };
      frame(b, cell);
      expect(hasInk(b, cell)).toBe(false);
      sign(b, cell);
      expect(hasInk(b, cell)).toBe(true);
    }
  });

  it('does not take dust, a leftover border or the printed text for a signature', () => {
    const b = page(600, 400);
    const cell = { x0: 100, y0: 120, x1: 380, y1: 220 };
    for (const [x, y] of [[150, 150], [151, 150], [300, 200], [340, 140]] as const) dot(b, x, y);
    for (let x = 100; x <= 380; x++) dot(b, x, 135);
    expect(hasInk(b, cell)).toBe(false);
    const printed = { x0: 110, y0: 190, x1: 240, y1: 212 };
    for (let x = 112; x < 236; x += 2) for (let y = 194; y < 208; y += 2) dot(b, x, y);
    expect(hasInk(b, cell, [printed])).toBe(false);
    expect(hasInk(b, cell)).toBe(true);
  });
});

describe('signature check: the employee box', () => {
  it('reads the label of each form, not the look-alikes', () => {
    const words = [
      word('EMPLOYEE', 40, 40), word('INFORMATION', 130, 40),
      word('IT', 40, 300, 20), word('EMPLOYEE', 70, 300), word('الموظف', 330, 300), word('EMPLOYEE', 420, 300),
    ];
    expect(findLabel(words, EMPLOYEE_LABEL.return)).toEqual({ x0: 420, y0: 300, x1: 500, y1: 318 });
    expect(findLabel([word('RECEIVING', 40, 300), word('EMPLOYEE', 130, 300)], EMPLOYEE_LABEL.acknowledgement)).toEqual({ x0: 40, y0: 300, x1: 210, y1: 318 });
    expect(findLabel([word('Employee', 40, 300), word('Signature', 130, 300)], EMPLOYEE_LABEL.legacy)).not.toBeNull();
    expect(findLabel([word('Employee', 40, 300), word('number', 130, 300)], EMPLOYEE_LABEL.legacy)).toBeNull();
  });

  it('still places the label of the old form when OCR misreads it or a signature covers part of it', () => {
    const legacy = EMPLOYEE_LABEL.legacy;
    const director = [word('Director', 500, 300), word('Signature', 590, 300)];
    expect(findLabel([word('Employee', 40, 300), word('Signatyfe', 130, 300)], legacy)).toEqual({ x0: 40, y0: 300, x1: 210, y1: 318 });
    expect(findLabel([word('EmployeeSignature', 40, 300, 170)], legacy)).toEqual({ x0: 40, y0: 300, x1: 210, y1: 318 });
    expect(findLabel([word('Employee', 40, 300), ...director], legacy)).toEqual({ x0: 40, y0: 300, x1: 120, y1: 318 });
    expect(findLabel([word('employee', 40, 322), ...director], legacy)).toEqual({ x0: 40, y0: 322, x1: 120, y1: 340 });
    expect(findLabel([word('pployee', 40, 300), word('Signature', 130, 300), ...director], legacy)).toEqual({ x0: 40, y0: 300, x1: 210, y1: 318 });
    expect(findLabel([word('xxxxx', 40, 300), word('Signature', 130, 300), ...director], legacy)).toEqual({ x0: 130, y0: 300, x1: 210, y1: 318 });
    expect(findLabel(director, legacy)).toBeNull();
    expect(findLabel([word('Employee', 40, 100), ...director], legacy)).toBeNull();
  });

  it('checks the cell under the label on the old form', () => {
    const b = page(800, 600);
    frame(b, { x0: 60, y0: 380, x1: 360, y1: 410 });
    const box = { x0: 60, y0: 410, x1: 360, y1: 480 };
    frame(b, box);
    const words = [word('Employee', 130, 386), word('Signature', 215, 386)];
    const located = employeeBox(b, words, 'legacy');
    near(located!.box, box);
    expect(hasInk(b, located!.box, located!.printed)).toBe(false);
    sign(b, box);
    expect(hasInk(b, located!.box, located!.printed)).toBe(true);
    expect(employeeBox(b, [word('Shared', 500, 386)], 'legacy')).toBeNull();
  });

  it('checks the cell around the label on the current forms, leaving out its printed "Signature /" line', () => {
    const b = page(800, 600);
    const cell = { x0: 60, y0: 400, x1: 400, y1: 500 };
    frame(b, cell);
    const label = [word('RECEIVING', 70, 410), word('EMPLOYEE', 160, 410)];
    const line = word('Signature', 70, 474, 60, 16);
    for (let x = 70; x < 200; x += 2) for (let y = 476; y < 488; y += 2) dot(b, x, y);
    const located = employeeBox(b, [...label, line], 'acknowledgement');
    near(located!.box, { ...cell, y0: 430 });
    expect(hasInk(b, located!.box, located!.printed)).toBe(false);
    sign(b, { x0: 60, y0: 432, x1: 400, y1: 470 });
    expect(hasInk(b, located!.box, located!.printed)).toBe(true);
  });
});

describe('signature check: Word files', () => {
  const cell = (inner: string) => `<w:tc><w:p><w:r>${inner}</w:r></w:p></w:tc>`;
  const text = (t: string) => `<w:t>${t}</w:t>`;
  const picture = '<w:drawing><wp:inline/></w:drawing>';
  const table = (...rows: string[]) => `<w:tbl>${rows.map((r) => `<w:tr>${r}</w:tr>`).join('')}</w:tbl>`;

  it('looks under the label on the old form', () => {
    const labels = cell(text('Employee Signature')) + cell(text('Shared Services Director Signature'));
    expect(docxHasSignature(table(labels, cell('') + cell(picture)), 'legacy')).toBe(false);
    expect(docxHasSignature(table(labels, cell(picture) + cell('')), 'legacy')).toBe(true);
  });

  it('looks in the employee cell on the current forms', () => {
    const it = cell(text('IT EMPLOYEE') + picture);
    expect(docxHasSignature(table(it + cell(text('EMPLOYEE'))), 'return')).toBe(false);
    expect(docxHasSignature(table(it + cell(text('الموظف') + text(' EMPLOYEE') + picture)), 'return')).toBe(true);
    expect(docxHasSignature(table(cell(text('RECEIVING EMPLOYEE') + picture) + cell(text('SHARED SERVICES DIRECTOR'))), 'acknowledgement')).toBe(true);
    expect(docxHasSignature('<w:p/>', 'acknowledgement')).toBe(false);
  });
});
