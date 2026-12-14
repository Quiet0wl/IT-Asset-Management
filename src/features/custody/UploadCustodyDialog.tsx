import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Employee, IntakeSummary, Item, ItemInput } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { DateInput } from '@/ui/DateInput';
import { Select } from '@/ui/Select';
import { Textarea } from '@/ui/Textarea';
import { Checkbox } from '@/ui/Checkbox';
import { FileDrop } from '@/ui/FileDrop';
import { IconButton } from '@/ui/IconButton';
import { Pill } from '@/ui/Pill';
import { Loading } from '@/ui/blocks';
import { CloseIcon, WarningIcon } from '@/ui/icons';
import { errorMessage } from '@/lib/errors';
import { isValidDate, today } from '@/lib/dates';
import { holderMap } from '@/lib/derive';
import { itemLabel, plural } from '@/lib/format';
import { num, t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { typesInUse } from '@/lib/derive';
import { TypeInput } from '@/features/inventory/TypeInput';
import { serialKey } from '@/lib/serials';
import { extractText, INTAKE_ACCEPT, INTAKE_MAX_BYTES } from './intake/extract-text';
import { findSerials, type FoundFields } from './intake/find-serials';
import { matchSerials, type SerialMatch } from './intake/match-serials';
import { buildReviewLines, linesToCommit, suggestEmployee, type ReviewLine } from './intake/plan';
import styles from './custody.module.css';

interface Props {
  companyId: string;
  employees: Employee[];
  items: Item[];
  assignments: Parameters<typeof holderMap>[0];
  onClose: () => void;
}

type Step = { kind: 'file' } | { kind: 'reading'; message: string } | { kind: 'review' };

function parseDocumentDate(value: string | undefined): string {
  if (!value) return today();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isValidDate(value) ? value : today();
  const m = value.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (!m) return today();
  const year = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
  const iso = `${year}-${m[1]!.padStart(2, '0')}-${m[2]!.padStart(2, '0')}`.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, d, mo) => `${y}-${mo}-${d}`);
  return isValidDate(iso) ? iso : today();
}

export function UploadCustodyDialog({ companyId, employees, items, assignments, onClose }: Props) {
  const source = useDataSource();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const [step, setStep] = useState<Step>({ kind: 'file' });
  const [file, setFile] = useState<File | null>(null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<IntakeSummary | null>(null);
  const [fields, setFields] = useState<FoundFields>({});
  const [lines, setLines] = useState<ReviewLine[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [issuedOn, setIssuedOn] = useState(today());
  const [signed, setSigned] = useState(true);
  const [notes, setNotes] = useState('');

  const holders = useMemo(() => holderMap(assignments, employees), [assignments, employees]);
  const active = employees.filter((e) => e.status === 'active');
  const companyById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const types = useMemo(() => typesInUse(items), [items]);

  const read = async () => {
    if (!file) return;
    setError(null);
    let text = '';
    let method: IntakeSummary['method'] = 'failed';
    let failure: string | undefined;
    try {
      setStep({ kind: 'reading', message: t('Opening the file') });
      const extracted = await extractText(file, (message) => setStep({ kind: 'reading', message }));
      text = extracted.text;
      method = extracted.method;
    } catch (err) {
      failure = errorMessage(err);
    }
    const found = findSerials(text);
    const keys = found.serials.map((s) => s.key);
    let elsewhere: Item[] = [];
    if (keys.length) {
      try {
        elsewhere = (await source.items.findBySerialKeys(keys)).filter((it) => it.companyId !== companyId);
      } catch {
        elsewhere = [];
      }
    }
    const matches = matchSerials(found.serials, items, elsewhere);
    setLines(buildReviewLines(matches, found.fields));
    setFields(found.fields);
    setSummary({
      fileName: file.name, fileType: file.type || file.name.split('.').pop() || '', method, serialsFound: found.serials.map((s) => s.raw),
      fields: Object.fromEntries(Object.entries(found.fields).filter(([, v]) => v)) as Record<string, string>, textLength: text.length, error: failure,
    });
    setEmployeeId(suggestEmployee(found.fields, employees)?.id ?? active[0]?.id ?? '');
    setIssuedOn(parseDocumentDate(found.fields.date));
    setStep({ kind: 'review' });
  };

  const update = (id: string, patch: Partial<ReviewLine>) => setLines((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const updateNew = (id: string, patch: Partial<ItemInput>) => setLines((list) => list.map((l) => (l.id === id ? { ...l, newItem: { ...l.newItem, ...patch } } : l)));
  const remove = (id: string) => setLines((list) => list.filter((l) => l.id !== id));
  const addLine = () => {
    const match: SerialMatch = { candidate: { raw: '', key: '', score: 0, labelled: false, position: 0 }, kind: 'none' };
    setLines((list) => [...list, {
      id: `manual-${Date.now()}`, serial: '', match, action: 'create', itemId: null,
      newItem: { kind: 'device', category: '', name: '', brand: '', model: '', serial: '', specs: '', condition: 'used', rating: '', color: '', notes: '' },
    }]);
  };

  const kept = lines.filter((l) => l.action !== 'skip');
  const problem = (): string | null => {
    if (!employeeId) return t('Pick the employee this document belongs to.');
    if (!isValidDate(issuedOn)) return t('Enter the issue date.');
    for (const l of kept) {
      if (l.action === 'link' && !l.itemId) return t('Pick an item for every line you link, or set it to create or skip.');
      if (l.action === 'create' && !l.newItem.name.trim()) return t('Give every new item a name.');
      if (l.action === 'link' && l.itemId) {
        const holder = holders.get(l.itemId);
        if (holder && holder.id !== employeeId) return t('{item} is held by {name}. Items leave an employee only through a signed return; skip this line.', { item: companyById.get(l.itemId)?.name ?? t('An item'), name: holder.name });
      }
    }
    const linked = kept.filter((l) => l.action === 'link').map((l) => l.itemId);
    if (new Set(linked).size !== linked.length) return t('The same item is linked more than once.');
    const newSerials = kept.filter((l) => l.action === 'create').map((l) => serialKey(l.newItem.serial)).filter(Boolean);
    if (new Set(newSerials).size !== newSerials.length) return t('Two new items have the same serial number.');
    return null;
  };
  const invalid = step.kind === 'review' ? problem() : null;

  const commit = async () => {
    if (!file || !summary) return;
    setTried(true);
    if (invalid) return;
    setError(null);
    const needsReview = summary.method === 'failed' || kept.length === 0;
    try {
      const form = await run(() => source.custody.intake({
        employeeId, issuedOn, signed, file, lines: linesToCommit(lines), intake: summary, needsReview, notes,
      }), { success: needsReview ? t('Acknowledgement saved for review') : t('Acknowledgement saved'), rethrow: true });
      if (form) { onClose(); navigate(`/acknowledgements/${form.id}`); }
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const linkable = items.filter((it) => it.status !== 'retired');
  const matchLabel = (l: ReviewLine) => {
    switch (l.match.kind) {
      case 'exact': return <Pill tone="ok">{t('Matches {item}', { item: itemLabel(l.match.item!) })}</Pill>;
      case 'possible': return <Pill tone="warn">{t('Possible match: {item}', { item: itemLabel(l.match.item!) })}</Pill>;
      case 'cross_company': return <Pill tone="warn">{t('Found in another company')}</Pill>;
      default: return l.serial ? <Pill tone="accent">{t('Not in inventory')}</Pill> : <Pill>{t('Added by hand')}</Pill>;
    }
  };

  return (
    <Modal
      open
      title={t('Acknowledgement intake')}
      subtitle={step.kind === 'review' ? t('Check what was read, correct anything, then save.') : t('The serial numbers are read automatically and matched to the inventory.')}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={760}
      footer={step.kind === 'file' ? <><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button variant="primary" onClick={() => void read()} disabled={!file}>{t('Read document')}</Button></>
        : step.kind === 'review' ? <>
          <Button variant="ghost" onClick={() => { setStep({ kind: 'file' }); setLines([]); setTried(false); }}>{t('Back')}</Button>
          <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" onClick={() => void commit()} loading={busy}>{t('Save acknowledgement')}</Button>
        </> : null}
    >
      {step.kind === 'file' ? (
        <FileDrop file={file} onChange={(next) => { setFile(next); setError(null); }} accept={INTAKE_ACCEPT} hint={t('PDF, DOCX, or a photo or scan (PNG, JPG, WebP)')} maxBytes={INTAKE_MAX_BYTES} onReject={setError} />
      ) : null}

      {step.kind === 'reading' ? (
        <div className={styles.progress}><Loading label={step.message} /><span className={styles.progressNote}>{t('Everything happens in your browser.')}</span></div>
      ) : null}

      {step.kind === 'review' && summary ? (
        <>
          <div className={styles.summary}>
            <span><b>{summary.fileName}</b></span>
            <span>{summary.method === 'failed' ? t('Could not be read') : summary.method === 'ocr' ? t('Read by text recognition') : summary.method === 'docx' ? t('Read from the Word document') : t('Read from the PDF text')}</span>
            <span>{summary.serialsFound.length === 1 ? tx('{count} serial found', { count: <b>{num(summary.serialsFound.length)}</b> }) : tx('{count} serials found', { count: <b>{num(summary.serialsFound.length)}</b> })}</span>
            {fields.name ? <span>{tx('Name read: {name}', { name: <b>{fields.name}</b> })}</span> : null}
          </div>
          {summary.error ? <div className={styles.warn}><WarningIcon size={18} /><span>{summary.error} {t('The document is still stored and the acknowledgement is marked for review; add the items by hand below.')}</span></div> : null}
          {!summary.error && !lines.length ? <div className={styles.warn}><WarningIcon size={18} /><span>{t('No serial number was found in the document. Add the items by hand, or save the acknowledgement for review.')}</span></div> : null}

          <FieldRow>
            <Field label={t('Employee')} required hint={fields.name && !suggestEmployee(fields, employees) ? t('The document says "{name}", which matches nobody.', { name: fields.name }) : undefined}>
              {(id) => <Select id={id} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} options={[{ value: '', label: t('Choose…') }, ...active.map((e) => ({ value: e.id, label: e.name, keywords: e.employeeNumber }))]} />}
            </Field>
            <Field label={t('Issue date')} required>{(id) => <DateInput id={id} value={issuedOn} onChange={setIssuedOn} />}</Field>
          </FieldRow>
          <Checkbox checked={signed} onChange={(e) => setSigned(e.target.checked)} label={t('This copy is signed')} />

          <div className={styles.lines}>
            {lines.map((l) => {
              const linkedItem = l.itemId ? companyById.get(l.itemId) : undefined;
              const holder = linkedItem ? holders.get(linkedItem.id) : undefined;
              return (
                <div key={l.id} className={styles.line}>
                  <div className={styles.lineHead}>
                    <span className={styles.lineSerial}>{l.serial || t('New line')}</span>
                    {matchLabel(l)}
                    {l.match.kind === 'cross_company' && l.match.item ? <span className={styles.lineNote}>{t('{item} belongs to another company and cannot be linked here.', { item: itemLabel(l.match.item) })}</span> : null}
                    <IconButton label={t('Remove line')} className={styles.lineRemove} onClick={() => remove(l.id)}><CloseIcon size={15} /></IconButton>
                  </div>
                  <div className={styles.lineGrid}>
                    <Field label={t('Action')}>{(id) => <Select id={id} value={l.action} onChange={(e) => update(l.id, { action: e.target.value as ReviewLine['action'] })} options={[
                      { value: 'link', label: l.match.item && l.match.kind !== 'cross_company' ? t('Link to {name}', { name: l.match.item.name }) : t('Link to an existing item') },
                      { value: 'create', label: t('Create a new item') },
                      { value: 'skip', label: t('Skip this line') },
                    ]} />}</Field>
                    {l.action === 'link' ? (
                      <Field label={t('Item')}>{(id) => <Select id={id} value={l.itemId ?? ''} onChange={(e) => update(l.id, { itemId: e.target.value || null })} options={[{ value: '', label: t('Choose an item…') }, ...linkable.map((it) => ({ value: it.id, label: itemLabel(it) }))]} />}</Field>
                    ) : null}
                    {l.action === 'create' ? <>
                      <Field label={t('Kind')}>{(id) => <Select id={id} value={l.newItem.kind} onChange={(e) => updateNew(l.id, { kind: e.target.value as ItemInput['kind'] })} options={[{ value: 'device', label: t('Device') }, { value: 'accessory', label: t('Accessory') }]} />}</Field>
                      <Field label={t('Type')}>{(id) => <TypeInput id={id} value={l.newItem.category} onChange={(category) => updateNew(l.id, { category })} types={types} />}</Field>
                      <Field label={t('Name')} required>{(id) => <Input id={id} value={l.newItem.name} onChange={(e) => updateNew(l.id, { name: e.target.value })} />}</Field>
                      <Field label={t('Serial')}>{(id) => <Input id={id} value={l.newItem.serial ?? ''} onChange={(e) => { updateNew(l.id, { serial: e.target.value }); update(l.id, { serial: e.target.value }); }} spellCheck={false} />}</Field>
                      <Field label={t('Brand')}>{(id) => <Input id={id} value={l.newItem.brand} onChange={(e) => updateNew(l.id, { brand: e.target.value })} />}</Field>
                      <Field label={t('Model')}>{(id) => <Input id={id} value={l.newItem.model} onChange={(e) => updateNew(l.id, { model: e.target.value })} />}</Field>
                      <Field label={t('Specification')}>{(id) => <Input id={id} value={l.newItem.specs} onChange={(e) => updateNew(l.id, { specs: e.target.value })} />}</Field>
                    </> : null}
                  </div>
                  {l.action === 'link' && holder && holder.id !== employeeId ? (
                    <span className={styles.lineNote}>{tx('Held by {name}: it can only leave them through a signed return.', { name: <Link to={`/employees/${holder.id}`}>{holder.name}</Link> })}</span>
                  ) : null}
                  {l.action === 'link' && linkedItem && linkedItem.status === 'retired' ? <span className={styles.lineNote}>{t('This item is retired.')}</span> : null}
                </div>
              );
            })}
          </div>
          <div><Button size="sm" onClick={addLine}>{t('Add an item by hand')}</Button></div>
          <Field label={t('Notes')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <p className="muted" style={{ fontSize: 13 }}>{t('Items in stock go on hold under the employee, or straight to assigned when the document is already signed.')} {t('{lines} will be saved.', { lines: plural(lines.filter((l) => l.action !== 'skip').length, 'line') })}</p>
        </>
      ) : null}
    </Modal>
  );
}
