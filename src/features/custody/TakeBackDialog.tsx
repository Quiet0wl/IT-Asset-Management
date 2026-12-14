import { useState } from 'react';
import { Link } from 'react-router';
import type { Condition, CustodyForm, Employee, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { DateInput } from '@/ui/DateInput';
import { Textarea } from '@/ui/Textarea';
import { Segmented } from '@/ui/blocks';
import { errorMessage } from '@/lib/errors';
import { isValidDate, today } from '@/lib/dates';
import { ackConditionOf, CONDITION_LABEL, CONDITIONS, documentLabel, KIND_LABEL, plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { useCreateDocument } from './useCreateDocument';
import styles from './custody.module.css';

interface Props {
  holderName: string;
  employee?: Employee;
  items: Item[];
  preselected?: string[];
  onClose: () => void;
}

export function TakeBackDialog({ holderName, employee, items, preselected, onClose }: Props) {
  const source = useDataSource();
  const { run, busy: taking } = useAction();
  const { create, busy: creating } = useCreateDocument();
  const [withForm, setWithForm] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set(preselected ?? items.map((it) => it.id)));
  const [on, setOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [conditions, setConditions] = useState<Record<string, Condition>>({});
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustodyForm | null>(null);

  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const pickable = (it: Item) => !withForm || it.status === 'assigned';
  const taken = items.filter((it) => selected.has(it.id) && pickable(it));
  const lines = taken.flatMap((it) => { const condition = conditions[it.id]; return condition ? [{ itemId: it.id, condition }] : []; });
  const invalid = !taken.length ? t('Pick at least one item.')
    : lines.length < taken.length ? t('Choose the condition each item comes back in: {items} still without one.', { items: plural(taken.length - lines.length, 'item') })
      : !isValidDate(on) ? t('Enter the date.') : null;

  const confirm = async () => {
    setTried(true);
    if (invalid) return;
    setError(null);
    try {
      if (!withForm || !employee) {
        await run(() => source.custody.takeBack(lines, on), { success: t('{items} back in stock', { items: plural(lines.length, 'item') }), rethrow: true });
        onClose();
        return;
      }
      const chosen = Object.fromEntries(lines.map((line) => [line.itemId, line.condition]));
      const result = await create({
        make: () => source.custody.createReturn({ employeeId: employee.id, itemIds: taken.map((it) => it.id), issuedOn: on, notes, conditions: chosen }),
        employee, lines: taken.map((item) => ({ item, condition: ackConditionOf(chosen[item.id] ?? item.condition) })),
      }, (form) => t('{document} created', { document: documentLabel(form) }));
      setCreated(result.form);
      if (result.pdfError) setError(result.pdfError); else onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Take items back from {name}', { name: holderName })}
      subtitle={withForm
        ? t('A return form is made. The items stay with the employee until its signed copy is uploaded; then they go back to stock, in the condition chosen here.')
        : t('The items go straight to stock and their acknowledgement is closed. No return form is created. Choose the condition each one comes back in: New is offered only for an item that is still New.')}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={600}
      footer={created ? <><Link to={`/acknowledgements/${created.id}`} onClick={onClose}>{t('Open {document}', { document: documentLabel(created) })}</Link><Button variant="ghost" onClick={onClose}>{t('Close')}</Button></> : <>
        <span className="muted">{t('{items} selected', { items: plural(taken.length, 'item') })}</span>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm()} loading={taking || creating} disabled={!taken.length}>{withForm ? t('Generate return') : t('Take back to stock')}</Button>
      </>}
    >
      {employee ? (
        <Field label={t('Return form')}>{() => <Segmented label={t('Return form')} value={withForm ? 'form' : 'none'} onChange={(next) => setWithForm(next === 'form')} options={[
          { value: 'none', label: t('No return form') },
          { value: 'form', label: t('With a return form') },
        ]} />}</Field>
      ) : null}
      <div className={styles.pickList}>
        {items.map((it) => {
          const allowed = pickable(it);
          const ticked = selected.has(it.id) && allowed;
          return (
            <div key={it.id}>
              <div className={styles.pickRow}>
                <Checkbox checked={ticked} disabled={!allowed} onChange={() => toggle(it.id)}
                  label={<><span className={styles.pickName}>{it.name}</span><span className={styles.pickSub}>{t(KIND_LABEL[it.kind])}{it.serial ? `, ${it.serial}` : ''}{allowed ? '' : `, ${t('on hold: no return form')}`}</span></>} />
                <Select aria-label={t('Condition of {name}', { name: it.name })} className={styles.pickAsked} value={conditions[it.id] ?? ''} disabled={!ticked}
                  onChange={(e) => setConditions((c) => ({ ...c, [it.id]: e.target.value as Condition }))}
                  options={CONDITIONS.filter((c) => c === 'used' || it.condition === 'new').map((c) => ({ value: c, label: t(CONDITION_LABEL[c]) }))} />
              </div>
              {tried && ticked && !conditions[it.id] ? <div className={styles.pickError} role="alert">{t('Choose the condition it comes back in.')}</div> : null}
            </div>
          );
        })}
      </div>
      <Field label={withForm ? t('Issue date') : t('Taken back on')} required>{(id) => <DateInput id={id} value={on} onChange={setOn} />}</Field>
      {withForm ? <Field label={t('Notes')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field> : null}
    </Modal>
  );
}
