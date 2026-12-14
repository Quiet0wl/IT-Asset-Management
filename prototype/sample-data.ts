import type {
  ActivityEntry, Assignment, Company, Condition, CustodyForm, CustodyItem, DocumentKind, Employee, Item, ItemKind, ItemStatus, LineStatus,
  MaintenanceCase, MaintenanceCompany, ManagedUser, ReturnReason, Supplier,
} from '@/data/types';
import { CURRENT_FORM_FROM, isAcknowledgementKind } from '@/lib/derive';
import { ackConditionOf, itemLabel } from '@/lib/format';
import { ratingFromModel } from '@/lib/rating';
import type { MemorySeed } from './memory-source/store';
import { sampleDynamics } from './dynamics-sample';


const company = (id: string, name: string, color: string, sortOrder: number, legalName: string): Company => ({
  id, name, code: name.toUpperCase(), color, sortOrder, logoPath: 'builtin/nukhbawi.png', legalName,
});

export const COMPANIES: Company[] = [
  company('co-nukhbawi', 'Nukhbawi', '#262626', 1, 'شركة النخبوي القابضة'),
  company('co-rakeez', 'Rakeez', '#333333', 2, 'شركة ركيز لتقنية المعلومات'),
  company('co-midad', 'Midad', '#404040', 3, 'شركة مداد للإعلام'),
  company('co-afaq', 'Afaq', '#4D4D4D', 4, 'شركة آفاق للهندسة'),
  company('co-sanad', 'Sanad', '#595959', 5, 'شركة سند للخدمات المخبرية'),
  company('co-lamsa', 'Lamsa', '#666666', 6, 'شركة لمسة للتصميم'),
  company('co-masar', 'Masar', '#737373', 7, 'شركة مسار للفعاليات'),
  company('co-wahj', 'Wahj', '#808080', 8, 'شركة وهج للنقل'),
  company('co-nawa', 'Nawa', '#8C8C8C', 9, 'شركة نواة للإنتاج'),
  company('co-rasm', 'Rasm', '#999999', 10, 'شركة رسم للعلامات التجارية'),
  company('co-wasl', 'Wasl', '#A6A6A6', 11, 'شركة وصل للخدمات اللوجستية'),
];

const SUPPLIERS: Supplier[] = [{ id: 'sup-northgate', name: 'Northgate Devices' }, { id: 'sup-bluedune', name: 'Blue Dune Supplies' }];

const CIRCUIT_CORNER: MaintenanceCompany = { id: 'mco-circuit', nameEn: 'Circuit Corner Repairs', nameAr: 'ركن الدوائر للصيانة', mobile: '+966500000000', email: 'repairs@circuit.example' };

const at = (date: string, time = '09:00') => `${date}T${time}:00.000Z`;
const SERIES: Record<DocumentKind, string> = { acknowledgement: '', legacy: 'LG-', return: 'RT-', clearance: 'CL-' };

interface Ghost { id: null; name: string; companyId: string }

function deviceType(name: string): string {
  if (/macbook|latitude|elitebook|probook|thinkpad|xps|precision/i.test(name)) return 'Laptop';
  if (/imac|mac mini|optiplex|prodesk|thinkcentre/i.test(name)) return 'Desktop';
  if (/ipad|tab /i.test(name)) return 'Tablet';
  if (/iphone|galaxy a/i.test(name)) return 'Phone';
  if (/zebra/i.test(name)) return 'Scanner';
  return 'Device';
}

class Builder {
  employees: Employee[] = [];
  items: Item[] = [];
  assignments: Assignment[] = [];
  forms: CustodyForm[] = [];
  custodyItems: CustodyItem[] = [];
  activity: ActivityEntry[] = [];
  private n = 0;
  private counters = new Map<string, number>();

  employee(companyId: string, name: string, position: string, department: string, extra: Partial<Employee> = {}): Employee {
    const id = `emp-${++this.n}`;
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '');
    const e: Employee = {
      id, companyId, name, employeeNumber: String(1000 + this.n), position, positionAr: '', departmentNumber: '', job: '', department, managerName: '', managerNumber: '', email: `${slug}@example.com`,
      phone: `05${String(10000000 + this.n * 7919).slice(0, 8)}`, nationalId: `1${String(100000000 + this.n * 1234567).slice(0, 9)}`,
      status: 'active', joinedOn: '2024-02-01', leftOn: null, hrInactive: false, hrInactiveOn: null, createdAt: at('2025-11-02'), updatedAt: at('2025-11-02'), ...extra,
    };
    this.employees.push(e);
    return e;
  }

  item(companyId: string | null, kind: ItemKind, name: string, brand: string, model: string, serial: string | null, specs: string, condition: Condition = 'used', extra: Partial<Item> = {}): Item {
    const id = `item-${++this.n}`;
    const it: Item = {
      id, companyId, supplierId: null, kind, category: kind === 'accessory' ? 'Other' : deviceType(name), name, brand, model, serial, specs, condition, rating: '', color: '',
      status: 'in_stock', source: 'import', notes: '', createdAt: at('2025-11-02', '10:00'), updatedAt: at('2025-11-02', '10:00'), ...extra,
    };
    this.items.push(it);
    return it;
  }

  hold(item: Item, employee: Employee | Ghost, assignedOn: string, formId: string | null): Assignment {
    const a: Assignment = {
      id: `asg-${++this.n}`, itemId: item.id, employeeId: employee.id, employeeName: employee.name, custodyFormId: formId, assignedOn, returnedOn: null,
      conditionOut: item.condition, conditionIn: null, returnReason: null, createdAt: at(assignedOn),
    };
    this.assignments.push(a);
    return a;
  }

  returned(item: Item, employee: Employee | Ghost, assignedOn: string, returnedOn: string, reason: ReturnReason, formId: string | null = null, conditionOut: Condition = 'used'): void {
    this.assignments.push({
      id: `asg-${++this.n}`, itemId: item.id, employeeId: employee.id, employeeName: employee.name, custodyFormId: formId, assignedOn, returnedOn,
      conditionOut, conditionIn: item.condition, returnReason: reason, createdAt: at(assignedOn),
    });
  }

  form(employee: Employee | Ghost, items: Item[], issuedOn: string, status: CustodyForm['status'], kind: DocumentKind = 'acknowledgement', extra: Partial<CustodyForm> = {}): CustodyForm {
    const companyId = extra.companyId ?? employee.companyId;
    const code = COMPANIES.find((c) => c.id === companyId)?.code ?? 'XX';
    const year = issuedOn.slice(0, 4);
    const key = `${code}-${kind}-${year}`;
    const seq = (this.counters.get(key) ?? 0) + 1;
    this.counters.set(key, seq);
    const f: CustodyForm = {
      id: `cf-${this.forms.length + 1}`, companyId, employeeId: employee.id, employeeName: employee.name, number: `${code}-${SERIES[kind]}${year}-${String(seq).padStart(4, '0')}`, cancelledNumber: null,
      kind, status, origin: 'generated', issuedOn, generatedPath: null, signedPath: null, signedOn: null, needsReview: false, intake: null, notes: '',
      linkedFormId: null, supersededByFormId: null, fromCompanyId: null, sourceFile: null, fromImport: false, imported: false, createdAt: at(issuedOn, '11:00'), updatedAt: at(issuedOn, '11:00'), ...extra,
    };
    this.forms.push(f);
    const lineStatus: LineStatus = status === 'void' ? 'released' : extra.fromCompanyId || extra.linkedFormId !== undefined && kind === 'acknowledgement' && status !== 'signed' ? 'waiting' : 'live';
    for (const it of items) {
      this.custodyItems.push({ custodyFormId: f.id, itemId: it.id, linkSource: 'manual', condition: ackConditionOf(it.condition), lineStatus, chosenCondition: null, releasedOn: null, releasedByFormId: null });
    }
    return f;
  }

  release(form: CustodyForm, item: Item, on: string, by: CustodyForm | null): void {
    this.custodyItems = this.custodyItems.map((l) => (l.custodyFormId === form.id && l.itemId === item.id ? { ...l, lineStatus: 'released', releasedOn: on, releasedByFormId: by?.id ?? null } : l));
  }

  state(item: Item, status: ItemStatus): void {
    item.status = status;
  }

  log(companyId: string, occurredAt: string, actor: string, action: string, entityType: string, entityId: string | null, entityLabel: string, extra: Partial<ActivityEntry> = {}): void {
    this.activity.push({
      id: this.activity.length + 1, occurredAt, actorId: actor === 'System' ? 'user-fahad@nukhbawi.example' : `user-${actor.toLowerCase()}@nukhbawi.example`, actorLabel: actor === 'System' ? 'Fahad' : actor,
      source: actor === 'System' ? 'system' : 'user', action, entityType, entityId, entityLabel, companyId, employeeId: null, changes: null, details: null, batchId: null, ...extra,
    });
  }

  move(companyId: string, occurredAt: string, item: Item, from: ItemStatus, to: ItemStatus, employee: Employee | Ghost, document: string | null, admin = false): void {
    this.log(companyId, occurredAt, 'Fahad', 'state_changed', 'item', item.id, itemLabel(item), {
      employeeId: employee.id, changes: { status: { from, to } }, details: { employee: employee.name, document, admin_delete: admin },
    });
  }
}

export function sampleData(): MemorySeed {
  const b = new Builder();
  const nukhbawi = 'co-nukhbawi';

  const areej = b.employee(nukhbawi, 'Areej Al-Mutlaq', 'IT Manager', 'Information Technology', { employeeNumber: 'LS-0101', nationalId: '1098765432', phone: '+966501234567', managerName: 'Waleed Al-Saif', positionAr: 'مديرة تقنية المعلومات', departmentNumber: '1040', job: 'Manager' });
  const anas = b.employee(nukhbawi, 'Anas Al-Tamimi', 'Graphic Designer', 'Marketing', { employeeNumber: 'LS-0118', managerName: 'Jumana Al-Barrak' });
  const dima = b.employee(nukhbawi, 'Dima Al-Shehri', 'Sales Executive', 'Sales', { employeeNumber: 'LS-0122', managerName: 'Hatem Al-Mutairi' });
  const mansour = b.employee(nukhbawi, 'Mansour Al-Qadi', 'Accountant', 'Finance', { employeeNumber: 'LS-0109', managerName: 'Waleed Al-Saif' });
  const hessa = b.employee(nukhbawi, 'Hessa Al-Rasheed', 'HR Specialist', 'Human Resources', { employeeNumber: 'LS-0131', managerName: 'Waleed Al-Saif' });
  const ibrahim = b.employee(nukhbawi, 'Ibrahim Al-Fahad', 'Operations Lead', 'Operations', { employeeNumber: 'LS-0104', managerName: 'Waleed Al-Saif' });
  const jumana = b.employee(nukhbawi, 'Jumana Al-Barrak', 'Content Writer', 'Marketing', { employeeNumber: 'LS-0127', managerName: 'Waleed Al-Saif' });
  const waleed = b.employee(nukhbawi, 'Waleed Al-Saif', 'Project Manager', 'Operations', { employeeNumber: 'LS-0102' });
  const hatem = b.employee(nukhbawi, 'Hatem Al-Mutairi', 'Sales Manager', 'Sales', { employeeNumber: 'LS-0107', status: 'left', leftOn: '2026-02-28', joinedOn: '2023-06-01', managerName: 'Waleed Al-Saif' });
  const shahad = b.employee(nukhbawi, 'Shahad Al-Sulami', 'Office Administrator', 'Administration', { employeeNumber: 'LS-0140', joinedOn: '2026-05-10', managerName: 'Hessa Al-Rasheed' });
  const raed: Ghost = { id: null, name: 'Raed Al-Omari', companyId: nukhbawi };

  const mbp = b.item(nukhbawi, 'device', 'MacBook Pro 14', 'Apple', 'MacBook Pro 14" M3 Pro', 'C02XK1R2JGH5', '18 GB, 512 GB', 'used', { rating: 'Good', color: 'Space Black' });
  const imac = b.item(nukhbawi, 'device', 'iMac 24', 'Apple', 'iMac 24" M3', 'H4N2P7LQ9XV1', '16 GB, 256 GB', 'used', { rating: 'Good', color: 'Silver' });
  b.item(nukhbawi, 'device', 'iPhone 15', 'Apple', 'A3090', 'F7GX2K9PQ1M3', '128 GB, Black', 'used', { source: 'manual', createdAt: at('2026-04-20'), updatedAt: at('2026-04-20') });
  const ipad = b.item(nukhbawi, 'device', 'iPad Air 11', 'Apple', 'A2902', 'DMPQ3V7XJ2L8', '256 GB, Wi-Fi', 'used', { source: 'intake', createdAt: at('2026-01-10'), updatedAt: at('2026-01-10') });
  const dell5540 = b.item(nukhbawi, 'device', 'Dell Latitude 5540', 'Dell', 'Latitude 5540', '7XQ4R23', 'i7-1365U, 16 GB, 512 GB');
  const optiplex = b.item(nukhbawi, 'device', 'Dell OptiPlex 7010', 'Dell', 'OptiPlex 7010', '9HB2K41', 'i5-13500, 16 GB, 512 GB');
  const hp840 = b.item(nukhbawi, 'device', 'HP EliteBook 840 G10', 'HP', '840 G10', '5CG3271XYZ', 'i5-1335U, 16 GB, 512 GB', 'used', { source: 'manual' });
  const prodesk = b.item(nukhbawi, 'device', 'HP ProDesk 400 G9', 'HP', '400 G9', '8CC2140ABC', 'i5-12500, 8 GB, 256 GB');
  const t14 = b.item(nukhbawi, 'device', 'Lenovo ThinkPad T14 Gen 4', 'Lenovo', '21HD', 'PF4K8M2X', 'Ryzen 7 PRO 7840U, 32 GB, 1 TB', 'used', { source: 'manual', createdAt: at('2026-05-02'), updatedAt: at('2026-05-02') });
  const m70q = b.item(nukhbawi, 'device', 'Lenovo ThinkCentre M70q', 'Lenovo', '12E3', 'MJ0B7Q3Z', 'i5-13400T, 16 GB, 512 GB');
  const air = b.item(nukhbawi, 'device', 'MacBook Air 13', 'Apple', 'MacBook Air 13" M2', 'C02YT4W8NMK2', '8 GB, 256 GB', 'used', { rating: 'Fair', color: 'Midnight?' });
  const mini = b.item(nukhbawi, 'device', 'Mac mini', 'Apple', 'Mac mini M4', 'H9QW3TX5R7P2', '16 GB, 512 GB', 'used', { rating: 'Excellent' });
  b.item(nukhbawi, 'device', 'iMac 27', 'Apple', 'iMac 27" i5', 'C02IMAC27I5X', '16 GB, 1 TB', 'used', { rating: 'Old', color: 'Silver', source: 'manual' });
  b.item(null, 'device', 'iPad Pro 13', 'Apple', 'iPad Pro 13" M5', 'DMPQ9X2NOCOMP', '256 GB, Wi-Fi + Cellular', 'used', { color: 'Silver', source: 'import', notes: 'Seen in the stock count; company not known yet.' });
  const iphone14 = b.item(nukhbawi, 'device', 'iPhone 14', 'Apple', 'A2882', 'G6HJ8K2M4N5P', '128 GB, Blue');
  const latitude3540 = b.item(nukhbawi, 'device', 'Dell Latitude 3540', 'Dell', 'Latitude 3540', '3KD7P91', 'i5-1335U, 8 GB, 256 GB', 'used', { status: 'retired', notes: 'Screen cracked beyond repair, written off June 2026.' });
  b.item(nukhbawi, 'device', 'Samsung Galaxy Tab S9', 'Samsung', 'SM-X710', null, '128 GB, Wi-Fi', 'used', { source: 'manual', notes: 'Serial sticker missing, check the settings screen.' });

  const mouse = b.item(nukhbawi, 'accessory', 'Magic Mouse', 'Apple', 'A1657', 'MM2X7Q4R9', 'Black', 'used', { category: 'Mouse' });
  const keyboard = b.item(nukhbawi, 'accessory', 'Magic Keyboard', 'Apple', 'A2449', 'MK9PL3T6V', 'Touch ID, Arabic layout', 'used', { category: 'Keyboard' });
  const monitorDell = b.item(nukhbawi, 'accessory', 'Dell UltraSharp U2722D', 'Dell', 'U2722D', 'CN0F7H2K', '27 inch, QHD', 'used', { category: 'Monitor' });
  b.item(nukhbawi, 'accessory', 'USB-C 96W power adapter', 'Apple', 'A2166', null, '', 'used', { category: 'Charger', source: 'manual' });
  const dock = b.item(nukhbawi, 'accessory', 'ThinkPad USB-C Dock Gen 2', 'Lenovo', '40AS', '1F2G3H4J', '90W', 'used', { category: 'Dock' });
  const jabra = b.item(nukhbawi, 'accessory', 'Jabra Evolve2 65', 'Jabra', 'Evolve2 65', '2B4D6F8H', 'USB-C, stereo', 'used', { category: 'Headset' });
  const mx = b.item(nukhbawi, 'accessory', 'Logitech MX Master 3S', 'Logitech', '910-006559', '2311LZ0K8W', 'Graphite', 'used', { category: 'Mouse' });
  b.item(nukhbawi, 'accessory', 'HP E24 G5', 'HP', 'E24 G5', 'CNK3250QRS', '24 inch, FHD', 'used', { category: 'Monitor', source: 'manual' });
  const bag = b.item(nukhbawi, 'accessory', 'Laptop backpack 15', 'Targus', 'TSB911', null, '', 'used', { category: 'Bag', source: 'manual' });

  const hatemAck = b.form(hatem, [mbp, dell5540], '2025-11-05', 'signed', 'acknowledgement', { signedOn: '2025-11-06' });
  const hatemCl = b.form(hatem, [mbp, dell5540], '2026-02-25', 'signed', 'clearance', { signedOn: '2026-02-28' });
  for (const it of [mbp, dell5540]) { b.release(hatemAck, it, '2026-02-28', hatemCl); b.release(hatemCl, it, '2026-02-28', hatemCl); b.returned(it, hatem, '2025-11-05', '2026-02-28', 'clearance', hatemAck.id); }

  const raedAck = b.form(raed, [prodesk], '2025-12-03', 'signed', 'acknowledgement', { signedOn: '2025-12-04' });
  b.release(raedAck, prodesk, '2026-04-14', null);
  b.returned(prodesk, raed, '2025-12-03', '2026-04-14', 'admin_delete', raedAck.id);

  const areejAck = b.form(areej, [mbp, mouse, keyboard], '2026-03-12', 'signed', 'acknowledgement', { signedOn: '2026-03-15' });
  for (const it of [mbp, mouse, keyboard]) { b.hold(it, areej, '2026-03-12', areejAck.id); b.state(it, 'assigned'); }

  const mansourAck = b.form(mansour, [dell5540, monitorDell], '2026-03-02', 'generated');
  for (const it of [dell5540, monitorDell]) { b.hold(it, mansour, '2026-03-02', mansourAck.id); b.state(it, 'on_hold'); }

  const dimaAck = b.form(dima, [ipad], '2026-01-18', 'signed', 'acknowledgement', {
    origin: 'uploaded', signedOn: '2026-01-18',
    intake: { fileName: 'Dima Al-Shehri acknowledgement.pdf', fileType: 'application/pdf', method: 'text', serialsFound: ['DMPQ3V7XJ2L8'], fields: { name: 'Dima Al-Shehri', id: '1104938271', brand: 'Apple', model: 'iPad Air 11' }, textLength: 1420 },
  });
  b.custodyItems[b.custodyItems.length - 1]!.linkSource = 'auto_created';
  b.hold(ipad, dima, '2026-01-18', dimaAck.id); b.state(ipad, 'assigned');
  const dimaMove = b.form(dima, [ipad], '2026-10-28', 'generated', 'acknowledgement', { companyId: 'co-rakeez', fromCompanyId: nukhbawi });

  const ibrahimAck = b.form(ibrahim, [m70q, dock], '2026-03-01', 'draft');
  for (const it of [m70q, dock]) { b.hold(it, ibrahim, '2026-03-01', ibrahimAck.id); b.state(it, 'on_hold'); }

  const waleedAck = b.form(waleed, [iphone14], '2026-06-02', 'signed', 'acknowledgement', {
    origin: 'uploaded', signedOn: '2026-06-02', needsReview: true,
    intake: { fileName: 'scan_0042.jpg', fileType: 'image/jpeg', method: 'ocr', serialsFound: [], fields: { name: 'Waleed Al-Saif' }, textLength: 212 },
  });
  b.hold(iphone14, waleed, '2026-06-02', waleedAck.id); b.state(iphone14, 'assigned');

  const anasAck = b.form(anas, [imac, mx], '2025-12-01', 'signed', 'acknowledgement', { signedOn: '2025-12-02' });
  for (const it of [imac, mx]) b.hold(it, anas, '2025-12-01', anasAck.id);
  b.state(imac, 'assigned');
  const anasRt = b.form(anas, [mx], '2026-10-20', 'generated', 'return');
  b.state(mx, 'pending_return');

  const jumanaAck = b.form(jumana, [air], '2025-11-22', 'signed', 'acknowledgement', { signedOn: '2025-11-24' });
  const jumanaRt = b.form(jumana, [air], '2026-09-01', 'signed', 'return', { signedOn: '2026-09-03' });
  b.release(jumanaAck, air, '2026-09-03', jumanaRt); b.release(jumanaRt, air, '2026-09-03', jumanaRt);
  b.returned(air, jumana, '2025-11-22', '2026-09-03', 'manual', jumanaAck.id);

  const hessaAck = b.form(hessa, [hp840, bag], '2026-02-03', 'signed', 'acknowledgement', { signedOn: '2026-02-04' });
  const hessaRt = b.form(hessa, [bag], '2026-07-10', 'signed', 'return', { signedOn: '2026-07-11' });
  b.release(hessaAck, bag, '2026-07-11', hessaRt); b.release(hessaRt, bag, '2026-07-11', hessaRt);
  b.returned(bag, hessa, '2026-02-03', '2026-07-11', 'manual', hessaAck.id);
  b.hold(hp840, hessa, '2026-02-03', hessaAck.id); b.state(hp840, 'pending_return');
  const transferRt = b.form(hessa, [hp840], '2026-11-01', 'generated', 'return');
  const transferAck = b.form(shahad, [hp840], '2026-11-01', 'draft', 'acknowledgement', { linkedFormId: transferRt.id });
  transferRt.linkedFormId = transferAck.id;

  b.log(nukhbawi, at('2025-11-02', '10:02'), 'Fahad', 'created', 'item', mbp.id, itemLabel(mbp));
  b.log(nukhbawi, at('2025-11-05', '09:30'), 'Fahad', 'created', 'custody_form', hatemAck.id, hatemAck.number, { employeeId: hatem.id });
  b.move(nukhbawi, at('2025-11-05', '09:31'), mbp, 'in_stock', 'on_hold', hatem, hatemAck.number);
  b.move(nukhbawi, at('2025-11-06', '14:00'), mbp, 'on_hold', 'assigned', hatem, hatemAck.number);
  b.log(nukhbawi, at('2026-01-10', '14:20'), 'System', 'auto_created', 'item', ipad.id, itemLabel(ipad));
  b.log(nukhbawi, at('2026-01-10', '14:20'), 'System', 'auto_linked', 'custody_form', dimaAck.id, dimaAck.number, { employeeId: dima.id, details: { item_id: ipad.id, item: itemLabel(ipad), link_source: 'auto_created' } });
  b.log(nukhbawi, at('2026-02-25', '10:00'), 'Fahad', 'created', 'custody_form', hatemCl.id, hatemCl.number, { employeeId: hatem.id });
  b.log(nukhbawi, at('2026-02-28', '16:00'), 'Fahad', 'custody_signed', 'custody_form', hatemCl.id, hatemCl.number, { employeeId: hatem.id, changes: { status: { from: 'generated', to: 'signed' } } });
  b.move(nukhbawi, at('2026-02-28', '16:00'), mbp, 'pending_return', 'in_stock', hatem, hatemCl.number);
  b.move(nukhbawi, at('2026-02-28', '16:00'), dell5540, 'pending_return', 'in_stock', hatem, hatemCl.number);
  b.log(nukhbawi, at('2026-02-28', '16:00'), 'Fahad', 'employee_left', 'employee', hatem.id, hatem.name, { employeeId: hatem.id, changes: { status: { from: 'active', to: 'left' }, leftOn: { from: null, to: '2026-02-28' } } });
  b.log(nukhbawi, at('2026-03-02', '09:10'), 'Fahad', 'created', 'custody_form', mansourAck.id, mansourAck.number, { employeeId: mansour.id });
  b.move(nukhbawi, at('2026-03-02', '09:10'), dell5540, 'in_stock', 'on_hold', mansour, mansourAck.number);
  b.move(nukhbawi, at('2026-03-02', '09:10'), monitorDell, 'in_stock', 'on_hold', mansour, mansourAck.number);
  b.log(nukhbawi, at('2026-03-12', '11:00'), 'Fahad', 'created', 'custody_form', areejAck.id, areejAck.number, { employeeId: areej.id });
  b.move(nukhbawi, at('2026-03-12', '11:00'), mbp, 'in_stock', 'on_hold', areej, areejAck.number);
  b.log(nukhbawi, at('2026-03-15', '13:45'), 'Fahad', 'custody_signed', 'custody_form', areejAck.id, areejAck.number, { employeeId: areej.id, changes: { status: { from: 'generated', to: 'signed' } } });
  b.move(nukhbawi, at('2026-03-15', '13:45'), mbp, 'on_hold', 'assigned', areej, areejAck.number);
  b.log(nukhbawi, at('2026-04-14', '12:00'), 'Lulwa', 'admin_delete', 'employee', null, raed.name, { details: { employee: raed.name, admin_delete: true } });
  b.move(nukhbawi, at('2026-04-14', '12:00'), prodesk, 'assigned', 'in_stock', raed, null, true);
  b.log(nukhbawi, at('2026-05-02', '10:15'), 'Fahad', 'created', 'item', t14.id, itemLabel(t14));
  b.log(nukhbawi, at('2026-05-10', '08:40'), 'Lulwa', 'created', 'employee', shahad.id, shahad.name, { employeeId: shahad.id });
  b.log(nukhbawi, at('2026-06-02', '15:30'), 'Fahad', 'created', 'custody_form', waleedAck.id, waleedAck.number, { employeeId: waleed.id });
  b.move(nukhbawi, at('2026-06-30', '17:10'), latitude3540, 'in_stock', 'retired', { id: null, name: '', companyId: nukhbawi }, null);
  b.log(nukhbawi, at('2026-07-10', '09:00'), 'Fahad', 'created', 'custody_form', hessaRt.id, hessaRt.number, { employeeId: hessa.id });
  b.move(nukhbawi, at('2026-07-10', '09:00'), bag, 'assigned', 'pending_return', hessa, hessaRt.number);
  b.move(nukhbawi, at('2026-07-11', '15:00'), bag, 'pending_return', 'in_stock', hessa, hessaRt.number);
  b.log(nukhbawi, at('2026-09-01', '10:00'), 'Fahad', 'created', 'custody_form', jumanaRt.id, jumanaRt.number, { employeeId: jumana.id });
  b.move(nukhbawi, at('2026-09-03', '10:00'), air, 'pending_return', 'in_stock', jumana, jumanaRt.number);
  b.log(nukhbawi, at('2026-09-14', '12:12'), 'Fahad', 'kind_changed', 'item', mini.id, itemLabel(mini), { changes: { kind: { from: 'accessory', to: 'device' } } });
  b.log(nukhbawi, at('2026-10-21', '09:50'), 'Lulwa', 'updated', 'employee', anas.id, anas.name, { employeeId: anas.id, changes: { position: { from: 'Junior Designer', to: 'Graphic Designer' } } });
  b.log(nukhbawi, at('2026-10-20', '11:00'), 'Fahad', 'created', 'custody_form', anasRt.id, anasRt.number, { employeeId: anas.id });
  b.move(nukhbawi, at('2026-10-20', '11:00'), mx, 'assigned', 'pending_return', anas, anasRt.number);
  b.log('co-rakeez', at('2026-10-28', '11:00'), 'Fahad', 'created', 'custody_form', dimaMove.id, dimaMove.number, { employeeId: dima.id });
  b.log(nukhbawi, at('2026-11-01', '09:30'), 'Fahad', 'created', 'custody_form', transferRt.id, transferRt.number, { employeeId: hessa.id });
  b.log(nukhbawi, at('2026-11-01', '09:30'), 'Fahad', 'created', 'custody_form', transferAck.id, transferAck.number, { employeeId: shahad.id });
  b.move(nukhbawi, at('2026-11-01', '09:30'), hp840, 'assigned', 'pending_return', hessa, transferRt.number);

  const mariam = b.employee(nukhbawi, 'Mariam Al-Hazmi', 'Copywriter', 'Marketing', { employeeNumber: 'LS-0144', joinedOn: '2024-08-18', managerName: 'Jumana Al-Barrak', positionAr: 'كاتبة محتوى', departmentNumber: '4030', job: 'Writer' });
  const mariamAir = b.item(nukhbawi, 'device', 'MacBook Air 13" M1', 'Apple', 'MacBook Air 13" M1', 'C02LEGACYM1A', '', 'used', { rating: 'Basic', color: 'Space Gray' });
  const mariamMouse = b.item(nukhbawi, 'accessory', 'Magic Mouse', 'Apple', 'Magic Mouse', null, '', 'used', { category: 'Mouse' });
  const mariamLegacy = b.form(mariam, [mariamAir, mariamMouse], '2024-08-20', 'generated', 'legacy');
  for (const it of [mariamAir, mariamMouse]) { b.hold(it, mariam, '2024-08-20', mariamLegacy.id); b.state(it, 'on_hold'); }
  const talal = b.employee(nukhbawi, 'Talal Al-Subaie', 'Motion Designer', 'Production', { employeeNumber: 'LS-0113', joinedOn: '2023-03-05', managerName: 'Waleed Al-Saif', positionAr: 'مصمم موشن', departmentNumber: '4020', job: 'Designer' });
  const talalMac = b.item(nukhbawi, 'device', 'MacBook Pro 16" M4 Pro', 'Apple', 'MacBook Pro 16" M4 Pro', 'C02LEGACYM4P', '', 'used', { rating: 'Excellent', color: 'Space Black' });
  const talalLegacy = b.form(talal, [talalMac], '2023-03-06', 'signed', 'legacy', { origin: 'uploaded', signedOn: '2023-03-06', sourceFile: 'Nukhbawi - Talal Al-Subaie - 2023-03-06.pdf' });
  b.hold(talalMac, talal, '2023-03-06', talalLegacy.id); b.state(talalMac, 'assigned');
  b.log(nukhbawi, at('2026-11-20', '10:00'), 'Fahad', 'created', 'custody_form', talalLegacy.id, talalLegacy.number, { employeeId: talal.id });
  b.move(nukhbawi, at('2026-11-20', '10:00'), talalMac, 'in_stock', 'assigned', talal, talalLegacy.number);
  b.log(nukhbawi, at('2026-11-20', '10:05'), 'Fahad', 'created', 'custody_form', mariamLegacy.id, mariamLegacy.number, { employeeId: mariam.id });
  b.move(nukhbawi, at('2026-11-20', '10:05'), mariamAir, 'in_stock', 'on_hold', mariam, mariamLegacy.number);

  const nouf = b.employee(nukhbawi, 'Nouf Al-Shammari', 'Media Buyer', 'Media', { employeeNumber: 'LS-0128', joinedOn: '2023-09-10', managerName: 'Jumana Al-Barrak' });
  const noufMonitor = b.item(nukhbawi, 'accessory', 'LG 27UP850', 'LG', 'LG 27UP850', 'LGAUDIT27UP1', '27 inch, 4K', 'used', { category: 'Monitor' });
  const noufLegacy = b.form(nouf, [noufMonitor], '2023-09-12', 'generated', 'legacy');
  b.hold(noufMonitor, nouf, '2023-09-12', noufLegacy.id); b.state(noufMonitor, 'on_hold');
  b.log(nukhbawi, at('2026-11-20', '10:10'), 'Fahad', 'created', 'custody_form', noufLegacy.id, noufLegacy.number, { employeeId: nouf.id });
  b.move(nukhbawi, at('2026-11-20', '10:10'), noufMonitor, 'in_stock', 'on_hold', nouf, noufLegacy.number);

  const [northgate, bluedune] = SUPPLIERS.map((s) => s.id);
  const unpaidItem = (kind: ItemKind, name: string, serial: string, specs: string, supplierId: string | undefined, extra: Partial<Item> = {}) =>
    b.item(null, kind, name, 'Apple', name, serial, specs, 'new', { supplierId: supplierId ?? null, source: 'manual', createdAt: at('2026-11-18'), updatedAt: at('2026-11-18'), ...(kind === 'device' ? { rating: ratingFromModel({ name, brand: 'Apple', model: name }) ?? '' } : {}), ...extra });
  unpaidItem('device', 'MacBook Pro 14" M4', 'UNPAIDMBP14M4', '24 GB, 1 TB', northgate, { color: 'Space Black' });
  unpaidItem('device', 'MacBook Air 13" M4', 'UNPAIDMBA13M4', '16 GB, 256 GB', northgate, { color: 'Sky Blue' });
  unpaidItem('device', 'iPad Air 11" M3', 'UNPAIDIPADA11', '128 GB, Wi-Fi', bluedune, { color: 'Blue' });
  unpaidItem('accessory', 'Apple Pencil Pro', 'UNPAIDPENCIL1', '', bluedune, { category: 'Stylus' });
  b.item(nukhbawi, 'device', 'MacBook Pro 14" M4', 'Apple', 'MacBook Pro 14" M4', 'C02NUKHBAWIMBP14M4', '16 GB, 512 GB', 'used', { rating: 'Excellent', color: 'Silver', source: 'manual' });
  const loaned = b.item(nukhbawi, 'device', 'MacBook Air 15" M4', 'Apple', 'MacBook Air 15" M4', 'UNPAIDMBA15M4', '16 GB, 512 GB', 'new', { supplierId: northgate ?? null, rating: 'Excellent', color: 'Midnight', source: 'manual', createdAt: at('2026-11-05'), updatedAt: at('2026-11-14') });
  const loanAck = b.form(hessa, [loaned], '2026-11-10', 'signed', 'legacy', { signedOn: '2026-11-10' });
  const loanRt = b.form(hessa, [loaned], '2026-11-14', 'signed', 'return', { signedOn: '2026-11-14' });
  b.release(loanAck, loaned, '2026-11-14', loanRt); b.release(loanRt, loaned, '2026-11-14', loanRt);
  b.returned(loaned, hessa, '2026-11-10', '2026-11-14', 'manual', loanAck.id, 'new');
  b.log(nukhbawi, at('2026-11-10', '12:00'), 'Fahad', 'company_moved', 'item', loaned.id, itemLabel(loaned), { employeeId: hessa.id, details: { employee: hessa.name, document: loanAck.number, reason: 'acknowledgement', from_company: 'Unpaid stock', to_company: 'Nukhbawi' } });
  b.move(nukhbawi, at('2026-11-10', '12:00'), loaned, 'on_hold', 'assigned', hessa, loanAck.number);
  b.move(nukhbawi, at('2026-11-14', '15:00'), loaned, 'pending_return', 'in_stock', hessa, loanRt.number);

  const maintenance: MaintenanceCase[] = [];
  const files = new Map<string, Blob>();
  const inMaintenance = (item: Item, list: MaintenanceCase['list'], problem: string, enteredOn: string, extra: Partial<MaintenanceCase> = {}): void => {
    maintenance.push({
      id: `mc-${maintenance.length + 1}`, itemId: item.id, companyId: nukhbawi, list, problem, enteredOn, employeeId: null, employeeName: '', temporaryItemId: null, quotationPath: null,
      repairPlace: '', cost: null, repairApproved: false, maintenanceCompanyId: CIRCUIT_CORNER.id, returnedOn: null, invoicePath: null, invoiceCost: null, paidBy: null,
      closedOn: null, createdAt: at(enteredOn), ...extra,
    });
    b.state(item, list === 'damaged' ? 'damaged' : 'maintenance');
  };
  const step = (date: string, item: Item, name: string, details: Record<string, unknown>, employee?: Employee): void =>
    b.log(nukhbawi, at(date, '11:30'), 'Fahad', 'maintenance', 'item', item.id, itemLabel(item), { employeeId: employee?.id ?? null, details: { step: name, ...details } });
  const quotation = (name: string, text: string): string => { const path = `maintenance/sample/${name}.txt`; files.set(path, new Blob([text], { type: 'text/plain' })); return path; };
  const loanPhone = b.item(nukhbawi, 'device', 'iPhone 13', 'Apple', 'A2633', 'TEMPIPHONE13X', '128 GB, Midnight', 'used', { source: 'manual' });
  b.hold(loanPhone, waleed, '2026-11-20', null);
  b.state(loanPhone, 'temporary');
  inMaintenance(iphone14, 'repairable', 'Screen cracked; touch does not respond in the lower half.', '2026-11-20', { employeeId: waleed.id, employeeName: waleed.name, temporaryItemId: loanPhone.id });
  step('2026-11-20', iphone14, 'entered', { problem: 'Screen cracked; touch does not respond in the lower half.', maintenance_company: CIRCUIT_CORNER.nameEn, employee: waleed.name, temporary: itemLabel(loanPhone) }, waleed);
  step('2026-11-20', loanPhone, 'temporary_given', { employee: waleed.name, instead_of: itemLabel(iphone14) }, waleed);
  inMaintenance(optiplex, 'repairable', 'Power supply failed: it does not turn on.', '2026-11-03', {
    quotationPath: quotation('optiplex-quotation', 'Sample quotation. Dell OptiPlex 7010: replace the power supply. 450 SAR.'), cost: 450, repairApproved: true,
  });
  step('2026-11-03', optiplex, 'entered', { problem: 'Power supply failed: it does not turn on.', maintenance_company: CIRCUIT_CORNER.nameEn, employee: '', temporary: null });
  step('2026-11-06', optiplex, 'quotation', { cost: 450 });
  step('2026-11-07', optiplex, 'repair_approved', { maintenance_company: CIRCUIT_CORNER.nameEn, cost: 450 });
  inMaintenance(jabra, 'damaged', 'Left earcup has no sound.', '2026-10-05', {
    quotationPath: quotation('headset-quotation', 'Sample quotation. Jabra Evolve2 65: replace the left driver. 380 SAR.'), cost: 380,
  });
  step('2026-10-05', jabra, 'entered', { problem: 'Left earcup has no sound.', maintenance_company: CIRCUIT_CORNER.nameEn, employee: '', temporary: null });
  step('2026-10-09', jabra, 'quotation', { cost: 380 });
  step('2026-10-10', jabra, 'moved_to_damaged', { employee: '' });

  const others: Array<[string, Array<[string, string, string, string?]>, Array<[ItemKind, string, string, string, string, string]>]> = [
    ['co-lamsa', [['Bader Al-Hamdan', 'IT Lead', 'Information Technology'], ['Ruba Al-Ajmi', 'Finance Manager', 'Finance', 'Ghadeer Al-Anzi'], ['Nawaf Al-Khaldi', 'Analyst', 'Strategy', 'Ruba Al-Ajmi']], [['device', 'MacBook Pro 16', 'Apple', 'MacBook Pro 16" M3 Max', 'LAMSA1X9K2L3M', '36 GB, 1 TB'], ['device', 'Dell XPS 13', 'Dell', '9340', 'DX13ABC', 'Core Ultra 7, 16 GB'], ['accessory', 'LG UltraFine 27', 'LG', '27UQ850', 'LG27X0012', '27 inch, 4K']]],
    ['co-rakeez', [['Abeer Al-Harthi', 'Creative Director', 'Creative'], ['Osama Al-Juhani', 'Account Manager', 'Clients', 'Abeer Al-Harthi']], [['device', 'iMac 27', 'Apple', 'A2115', 'RAKEEZ27IMAC01', 'Intel i9, 32 GB'], ['device', 'iPad Pro 12.9', 'Apple', 'A2764', 'RAKEEZIPADP129', '256 GB, Wi-Fi + Cellular']]],
    ['co-midad', [['Mishal Al-Dawsari', 'Store Manager', 'Retail'], ['Lamees Al-Wadai', 'Cashier', 'Retail', 'Mishal Al-Dawsari'], ['Hamad Al-Muhanna', 'Logistics', 'Operations', 'Mishal Al-Dawsari']], [['device', 'HP ProBook 450 G10', 'HP', '450 G10', 'MD450G10001', 'i5, 8 GB, 256 GB'], ['device', 'Zebra TC52', 'Zebra', 'TC52', 'ZBTC52K001', 'Handheld scanner'], ['accessory', 'Brother QL-820', 'Brother', 'QL-820NWB', 'BRQL82001', 'Label printer']]],
    ['co-afaq', [['Amal Al-Ghamdi', 'Architect', 'Design'], ['Muath Al-Sharif', 'Site Engineer', 'Projects']], [['device', 'Dell Precision 5680', 'Dell', '5680', 'AFP5680X1', 'i9, 64 GB, RTX 3500'], ['device', 'iPad Air 11', 'Apple', 'A2902', 'AFIPAD11AIR', '128 GB']]],
    ['co-sanad', [['Bashayer Al-Yami', 'Lab Supervisor', 'Laboratory'], ['Saad Al-Malki', 'Technician', 'Laboratory']], [['device', 'Lenovo ThinkPad E14', 'Lenovo', '21JK', 'SNE14LAB01', 'i5, 16 GB'], ['accessory', 'Logitech C920', 'Logitech', 'C920', 'SNC920W01', '1080p webcam']]],
    ['co-masar', [['Ghadeer Al-Anzi', 'Event Manager', 'Events'], ['Sultan Al-Nemer', 'Coordinator', 'Events', 'Ghadeer Al-Anzi']], [['device', 'MacBook Air 15', 'Apple', 'A2941', 'MASARAIR15A', 'M2, 16 GB'], ['accessory', 'JBL Flip 6', 'JBL', 'Flip 6', 'MSRFLIP6001', 'Portable speaker']]],
    ['co-wahj', [['Ziyad Al-Qurashi', 'Fleet Manager', 'Fleet'], ['Yazeed Al-Otaibi', 'Dispatcher', 'Operations']], [['device', 'Samsung Galaxy A54', 'Samsung', 'SM-A546', 'WHA54000123', '128 GB'], ['device', 'Samsung Galaxy A54', 'Samsung', 'SM-A546', 'WHA54000124', '128 GB']]],
    ['co-nawa', [['Lujain Al-Harbi', 'Studio Manager', 'Studio']], [['device', 'MacBook Pro 14', 'Apple', 'A2918', 'NWMBP14X001', 'M3, 16 GB']]],
    ['co-rasm', [['Fawaz Al-Ruwaili', 'Brand Strategist', 'Strategy'], ['Joud Al-Bishi', 'Designer', 'Creative']], [['device', 'iMac 24', 'Apple', 'A2873', 'RSIMAC24001', 'M3, 16 GB'], ['accessory', 'Wacom Intuos Pro', 'Wacom', 'PTH-660', 'RSWACOM0001', 'Medium tablet']]],
    ['co-wasl', [['Majid Al-Shahrani', 'Warehouse Lead', 'Warehouse']], [['device', 'HP ProDesk 400 G9', 'HP', '400 G9', 'WSPD400G901', 'i5, 8 GB']]],
  ];
  for (const [companyId, people, things] of others) {
    const emps = people.map(([name, position, dept, manager]) => b.employee(companyId, name, position, dept, manager ? { managerName: manager } : {}));
    const heldBy = new Map<Employee, Item[]>();
    things.forEach(([kind, name, brand, model, serial, specs], i) => {
      const it = b.item(companyId, kind, name, brand, model, serial, specs, 'used', kind === 'device' ? { rating: ratingFromModel({ name, brand, model }) ?? '' } : kind === 'accessory' ? { category: /monitor|ultrafine/i.test(name) ? 'Monitor' : /webcam/i.test(specs) ? 'Webcam' : /speaker/i.test(specs) ? 'Speaker' : /printer|label/i.test(`${name} ${specs}`) ? 'Printer' : /tablet/i.test(specs) ? 'Drawing tablet' : 'Other' } : {});
      const holder = emps[i % emps.length];
      if (holder && i % 3 !== 2) heldBy.set(holder, [...(heldBy.get(holder) ?? []), it]);
    });
    for (const [holder, items] of heldBy) {
      const f = b.form(holder, items, '2026-02-10', 'signed', 'acknowledgement', { signedOn: '2026-02-11' });
      for (const it of items) { b.hold(it, holder, '2026-02-10', f.id); b.state(it, 'assigned'); }
    }
    const first = emps[0];
    if (first) b.log(companyId, at('2026-02-10', '10:00'), 'Fahad', 'created', 'employee', first.id, first.name, { employeeId: first.id });
  }

  b.item('co-rakeez', 'device', 'MacBook Pro 14" M4', 'Apple', 'MacBook Pro 14" M4', 'RAKEEZMBP14M4X', '24 GB, 1 TB', 'used', { rating: 'Excellent', color: 'Space Black', source: 'manual' });
  b.item('co-lamsa', 'device', 'MacBook Air 13" M3', 'Apple', 'MacBook Air 13" M3', 'LAMSAMBA13M3X', '16 GB, 512 GB', 'used', { rating: 'Good', color: 'Starlight', source: 'manual' });
  b.item('co-nawa', 'accessory', 'Wacom Cintiq 16', 'Wacom', 'DTK-1660', 'NWCINTIQ1601', '15.6 inch pen display', 'used', { category: 'Pen display', source: 'manual' });

  const users: ManagedUser[] = [
    { id: 'user-owner@nukhbawi.example', email: 'owner@nukhbawi.example', displayName: 'Owner', position: 'IT Manager', role: 'admin', isOwner: true, createdAt: at('2025-11-01'), lastSignInAt: at('2026-11-28', '08:00') },
    { id: 'user-fahad@nukhbawi.example', email: 'fahad@nukhbawi.example', displayName: 'Fahad', position: 'IT Specialist', role: 'admin', isOwner: false, createdAt: at('2025-11-01'), lastSignInAt: at('2026-11-04', '08:12') },
    { id: 'user-lulwa@nukhbawi.example', email: 'lulwa@nukhbawi.example', displayName: 'Lulwa', position: 'IT Support', role: 'admin', isOwner: false, createdAt: at('2026-01-15'), lastSignInAt: at('2026-10-21', '09:48') },
    { id: 'user-finance@nukhbawi.example', email: 'finance@nukhbawi.example', displayName: 'Finance viewer', position: 'Accountant', role: 'viewer', isOwner: false, createdAt: at('2026-03-01'), lastSignInAt: null },
    { id: 'user-procurement-manager@nukhbawi.example', email: 'procurement-manager@nukhbawi.example', displayName: 'Turki', position: 'Procurement Manager', role: 'procurement_manager', isOwner: false, createdAt: at('2026-11-20'), lastSignInAt: null },
    { id: 'user-procurement@nukhbawi.example', email: 'procurement@nukhbawi.example', displayName: 'Haya', position: 'Procurement Officer', role: 'procurement', isOwner: false, createdAt: at('2026-11-20'), lastSignInAt: null },
    { id: 'user-abrar@nukhbawi.example', email: 'abrar@nukhbawi.example', displayName: 'Abrar', position: 'HR Coordinator', role: 'viewer', isOwner: false, createdAt: at('2026-11-28'), lastSignInAt: null },
  ];

  const before2027 = new Set(b.forms.filter((f) => f.issuedOn < CURRENT_FORM_FROM).map((f) => f.id));
  const imported = new Set(b.forms
    .filter((f) => isAcknowledgementKind(f.kind) && (f.status === 'draft' || f.status === 'generated') && !f.linkedFormId && !f.fromCompanyId && f.id !== mansourAck.id)
    .map((f) => f.id));
  const forms = b.forms.map((f) => ({ ...f, number: before2027.has(f.id) ? 'N/A' : f.number, fromImport: imported.has(f.id), imported: imported.has(f.id) || f.sourceFile !== null }));
  for (const line of b.custodyItems) {
    const form = b.forms.find((f) => f.id === line.custodyFormId);
    const item = b.items.find((it) => it.id === line.itemId);
    if (form && item && imported.has(form.id) && line.lineStatus === 'live' && item.status === 'on_hold') {
      item.status = 'assigned';
      item.companyId = form.companyId;
    }
  }

  const oldNumbers = new Set(b.forms.filter((f) => before2027.has(f.id)).map((f) => f.number));
  const importedNumbers = new Set(b.forms.filter((f) => imported.has(f.id)).map((f) => f.number));
  const activity = b.activity
    .filter((e) => !(e.action === 'state_changed' && importedNumbers.has(String(e.details?.document)) && e.changes?.status?.from === 'on_hold' && e.changes.status.to === 'assigned'))
    .map((e): ActivityEntry => ({
      ...e,
      entityLabel: e.entityType === 'custody_form' && oldNumbers.has(e.entityLabel) ? 'N/A' : e.entityLabel,
      details: e.details && oldNumbers.has(String(e.details.document)) ? { ...e.details, document: 'N/A' } : e.details,
      changes: e.changes?.status?.to === 'on_hold' && importedNumbers.has(String(e.details?.document)) ? { ...e.changes, status: { from: e.changes.status.from, to: 'assigned' } } : e.changes,
    }));

  const employees = b.employees.map((e) => {
    const manager = b.employees.find((m) => m.companyId === e.companyId && m.name === e.managerName) ?? b.employees.find((m) => m.name === e.managerName);
    return e.managerName && manager ? { ...e, managerNumber: manager.employeeNumber } : e;
  });

  return {
    companies: COMPANIES, employees, items: b.items, assignments: b.assignments, custodyForms: forms, custodyItems: b.custodyItems,
    activity: [...activity].sort((x, y) => y.occurredAt.localeCompare(x.occurredAt)), users, suppliers: SUPPLIERS, maintenance, maintenanceCompanies: [CIRCUIT_CORNER], files,
    oldNumbers: Object.fromEntries(b.forms.filter((f) => before2027.has(f.id)).map((f) => [f.id, f.number])),
    dynamics: sampleDynamics(employees.filter((e) => e.companyId === nukhbawi), 'NUKHBAWI'),
  };
}
