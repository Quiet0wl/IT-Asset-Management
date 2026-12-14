import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { CustodyForm, Employee, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field, FieldRow } from '@/ui/Field';
import { DateInput } from '@/ui/DateInput';
import { Select } from '@/ui/Select';
import { Textarea } from '@/ui/Textarea';
import { errorMessage } from '@/lib/errors';
import { isValidDate, today } from '@/lib/dates';
import { oldFormLimit } from '@/lib/derive';
import { ackConditionOf, documentLabel, itemLabel, plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { useGenerateDocument } from './generate/useGenerateCustody';

interface Props {
  items: Item[];
  holder: Employee;
  candidates: Employee[];
  onClose: () => void;
}

export function TransferDialog({ items, holder, candidates, onClose }: Props) {
  const source = useDataSource();
  const navigate = useNavigate();
  const generate = useGenerateDocument();
  const { run, busy } = useAction();
  const [toEmployeeId, setToEmployeeId] = useState('');
  const [issuedOn, setIssuedOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustodyForm | null>(null);

  const to = candidates.find((e) => e.id === toEmployeeId);
  const invalid = !to ? t('Choose the new employee.') : !isValidDate(issuedOn) ? t('Enter the issue date.') : oldFormLimit(issuedOn, items.length);

  const confirm = async () => {
    setTried(true);
    if (!to || invalid) return;
    setError(null);
    const lines = items.map((item) => ({ item, condition: ackConditionOf(item.condition) }));
    let acknowledgement: CustodyForm | undefined;
    try {
      acknowledgement = await run(() => source.custody.createTransfer({ itemIds: items.map((it) => it.id), toEmployeeId: to.id, issuedOn, notes }), { rethrow: true });
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    if (!acknowledgement) return;
    const form = acknowledgement;
    setCreated(form);
    try {
      await run(() => generate.save(form, to, lines), { success: t('{document} created', { document: documentLabel(form) }), rethrow: true });
      onClose();
      navigate(`/acknowledgements/${form.id}`);
    } catch (err) {
      setError(t('{document} was saved, but the PDF could not be generated: {error}', { document: documentLabel(form), error: errorMessage(err) }));
    }
  };

  return (
    <Modal
      open
      title={t('Transfer {items} from {name}', { items: plural(items.length, 'item'), name: holder.name })}
      subtitle={items.length <= 3 ? items.map(itemLabel).join(', ') : t('{items} and {count} more', { items: items.slice(0, 2).map(itemLabel).join(', '), count: items.length - 2 })}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={520}
      footer={created ? <><Link to={`/acknowledgements/${created.id}`} onClick={onClose}>{t('Open {document}', { document: documentLabel(created) })}</Link><Button variant="ghost" onClick={onClose}>{t('Close')}</Button></> : <>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!candidates.length || !toEmployeeId}>{t('Transfer')}</Button>
      </>}
    >
      <p className="muted" style={{ marginBottom: 12 }}>{t('The items leave {name} with no return form and go on hold under the new employee until the signed acknowledgement is uploaded.', { name: holder.name })}</p>
      <Field label={t('New employee')} required>{(id) => <Select id={id} value={toEmployeeId} onChange={(e) => setToEmployeeId(e.target.value)} placeholder={candidates.length ? t('Choose the new employee') : t('No other active employee in this company')} disabled={!candidates.length}
        options={candidates.map((e) => ({ value: e.id, label: e.employeeNumber ? `${e.name} (${e.employeeNumber})` : e.name, keywords: e.employeeNumber }))} />}</Field>
      <FieldRow>
        <Field label={t('Issue date')} required>{(id) => <DateInput id={id} value={issuedOn} onChange={setIssuedOn} />}</Field>
      </FieldRow>
      <Field label={t('Notes')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
    </Modal>
  );
}
