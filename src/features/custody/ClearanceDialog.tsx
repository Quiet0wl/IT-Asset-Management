import { useState } from 'react';
import { Link } from 'react-router';
import type { CustodyForm, Employee, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field, FieldRow } from '@/ui/Field';
import { DateInput } from '@/ui/DateInput';
import { Textarea } from '@/ui/Textarea';
import { errorMessage } from '@/lib/errors';
import { isValidDate, today } from '@/lib/dates';
import { ackConditionOf, documentLabel, itemLabel, plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { useCreateDocument } from './useCreateDocument';

export function ClearanceDialog({ employee, assigned, onClose }: { employee: Employee; assigned: Item[]; onClose: () => void }) {
  const source = useDataSource();
  const { create, busy } = useCreateDocument();
  const [issuedOn, setIssuedOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustodyForm | null>(null);

  const invalid = isValidDate(issuedOn) ? null : t('Enter the issue date.');

  const confirm = async () => {
    setTried(true);
    if (invalid) return;
    setError(null);
    try {
      const result = await create({
        make: () => source.custody.createClearance({ employeeId: employee.id, issuedOn, notes }),
        employee, lines: assigned.map((item) => ({ item, condition: ackConditionOf(item.condition) })),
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
      title={t('Clearance for {name}', { name: employee.name })}
      subtitle={t('Covers everything they hold. When the signed clearance is uploaded, every item returns to stock and the employee is marked as left.')}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={520}
      footer={created ? <><Link to={`/acknowledgements/${created.id}`} onClick={onClose}>{t('Open {document}', { document: documentLabel(created) })}</Link><Button variant="ghost" onClick={onClose}>{t('Close')}</Button></> : <>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm()} loading={busy}>{t('Generate clearance')}</Button>
      </>}
    >
      <p>{t('{items} will be on the clearance:', { items: plural(assigned.length, 'item') })}</p>
      <ul style={{ margin: '8px 0 16px', paddingInlineStart: 18, listStyle: 'disc', color: 'var(--text-2)' }}>
        {assigned.map((it) => <li key={it.id}>{itemLabel(it)}</li>)}
      </ul>
      <FieldRow>
        <Field label={t('Issue date')} required>{(id) => <DateInput id={id} value={issuedOn} onChange={setIssuedOn} />}</Field>
      </FieldRow>
      <Field label={t('Notes')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
    </Modal>
  );
}
