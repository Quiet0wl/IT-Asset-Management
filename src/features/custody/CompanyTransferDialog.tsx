import { useState } from 'react';
import { Link } from 'react-router';
import type { Company, CustodyForm, Employee, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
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
import { useCreateDocument } from './useCreateDocument';

interface Props {
  employee: Employee;
  assigned: Item[];
  companies: Company[];
  onClose: () => void;
}

export function CompanyTransferDialog({ employee, assigned, companies, onClose }: Props) {
  const source = useDataSource();
  const { create, busy } = useCreateDocument();
  const targets = companies.filter((c) => c.id !== employee.companyId);
  const [toCompanyId, setToCompanyId] = useState(targets[0]?.id ?? '');
  const [issuedOn, setIssuedOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CustodyForm | null>(null);

  const to = targets.find((c) => c.id === toCompanyId);
  const invalid = !to ? t('Choose the company.') : !isValidDate(issuedOn) ? t('Enter the issue date.') : oldFormLimit(issuedOn, assigned.length);

  const confirm = async () => {
    setTried(true);
    if (!to || invalid) return;
    setError(null);
    try {
      const result = await create({
        make: () => source.custody.createCompanyTransfer({ employeeId: employee.id, toCompanyId: to.id, issuedOn, notes }),
        employee, lines: assigned.map((item) => ({ item, condition: ackConditionOf(item.condition) })),
      }, (form) => t('{document} created under {company}', { document: documentLabel(form), company: to.name }));
      setCreated(result.form);
      if (result.pdfError) setError(result.pdfError); else onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Transfer {name} to another company', { name: employee.name })}
      subtitle={t('One acknowledgement is generated under the new company, with its numbering, logo and legal name. Nothing moves until its signed copy is uploaded.')}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={520}
      footer={created ? <><Link to={`/acknowledgements/${created.id}`} onClick={onClose}>{t('Open {document}', { document: documentLabel(created) })}</Link><Button variant="ghost" onClick={onClose}>{t('Close')}</Button></> : <>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!targets.length}>{t('Generate acknowledgement')}</Button>
      </>}
    >
      <Field label={t('New company')} required>{(id) => <Select id={id} value={toCompanyId} onChange={(e) => setToCompanyId(e.target.value)} options={targets.map((c) => ({ value: c.id, label: c.name }))} />}</Field>
      <p>{t('{items} will move with the employee:', { items: plural(assigned.length, 'assigned item') })}</p>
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
