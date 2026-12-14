import { useState, type FormEvent } from 'react';
import type { Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useMaintenanceCompanies } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { Textarea } from '@/ui/Textarea';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { itemLabel } from '@/lib/format';
import { localValue } from '@/i18n/values';
import { t } from '@/i18n/translate';

interface Props {
  item: Item;
  holderName: string | null;
  stock: Item[];
  onClose: () => void;
}

export function MoveToMaintenanceDialog({ item, holderName, stock, onClose }: Props) {
  const source = useDataSource();
  const { run, busy } = useAction();
  const companies = useMaintenanceCompanies();
  const [problem, setProblem] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [withTemporary, setWithTemporary] = useState(false);
  const [temporaryId, setTemporaryId] = useState('');
  const form = useFormError(!problem.trim() ? t('Describe the problem.') : !companyId ? t('Choose the maintenance company.') : withTemporary && !temporaryId ? t('Choose the temporary device.') : null);
  const candidates = stock.filter((it) => it.id !== item.id);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    try {
      await run(() => source.maintenance.enter({ itemId: item.id, problem, maintenanceCompanyId: companyId, temporaryItemId: withTemporary ? temporaryId : null }), { success: t('{name} is in maintenance', { name: item.name }), rethrow: true });
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Move {name} to maintenance', { name: item.name })}
      subtitle={holderName
        ? t('It stays linked to {holder} and its acknowledgement stays as it is. Today is recorded as the day it entered.', { holder: holderName })
        : t('It leaves the stock and shows as Maintenance everywhere. Today is recorded as the day it entered.')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={form.error}
      width={520}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{t('Move to maintenance')}</Button></>}
    >
      <Field label={t('Problem')} required>{(id) => <Textarea id={id} rows={3} autoFocus value={problem} onChange={(e) => setProblem(e.target.value)} />}</Field>
      <Field label={t('Maintenance company')} required warning={companies.error ? errorMessage(companies.error) : undefined}
        hint={companies.data && !companies.data.length ? t('No maintenance companies yet: add them on the Maintenance page.') : undefined}>
        {(id) => <Select id={id} value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={companies.isPending}
          options={[{ value: '', label: companies.isPending ? t('Loading…') : t('Choose the company') }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: localValue(c.nameEn, c.nameAr) }))]} />}
      </Field>
      {holderName ? <>
        <Checkbox checked={withTemporary} onChange={(e) => setWithTemporary(e.target.checked)} label={t('{name} received a temporary device', { name: holderName })} />
        {withTemporary ? (
          <Field label={t('Temporary device')} required hint={candidates.length ? t('From the stock of the same company. It is linked to the employee as Temporary, with no acknowledgement.') : t('Nothing is in stock to give.')}>
            {(id) => <Select id={id} value={temporaryId} onChange={(e) => setTemporaryId(e.target.value)} options={[{ value: '', label: t('Choose the item') }, ...candidates.map((it) => ({ value: it.id, label: itemLabel(it) }))]} />}
          </Field>
        ) : null}
      </> : null}
    </Modal>
  );
}
