import { useState, type FormEvent } from 'react';
import type { MaintenanceCase, MaintenancePayer } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { FileDrop } from '@/ui/FileDrop';
import { Input } from '@/ui/Input';
import { Segmented } from '@/ui/blocks';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { COST_CURRENCY } from '@/lib/format';
import { t } from '@/i18n/translate';

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp';
const MAX_BYTES = 15 * 1024 * 1024;

export function InvoiceDialog({ entry, itemName, holderName, onClose }: { entry: MaintenanceCase; itemName: string; holderName: string | null; onClose: () => void }) {
  const source = useDataSource();
  const { run, busy } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [cost, setCost] = useState(entry.cost === null ? '' : String(entry.cost));
  const [paidBy, setPaidBy] = useState<MaintenancePayer | null>(entry.employeeId ? null : 'company');
  const amount = Number(cost);
  const form = useFormError(
    !file ? t('Choose the invoice file.')
      : cost.trim() === '' || !Number.isFinite(amount) || amount < 0 ? t('Enter the amount in Saudi riyal, as a number.')
        : !paidBy ? t('Choose who paid.') : null,
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check() || !file || !paidBy) return;
    try {
      await run(() => source.maintenance.saveInvoice(entry.id, { file, cost: amount, paidBy }), { success: t('{name} is out of maintenance', { name: itemName }), rethrow: true });
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Repair invoice for {name}', { name: itemName })}
      subtitle={holderName
        ? t('Saving it takes the device out of maintenance: it goes back to {holder} under the same acknowledgement.', { holder: holderName })
        : t('Saving it takes the device out of maintenance: it returns to stock.')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={form.error}
      width={520}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{t('Save invoice')}</Button></>}
    >
      <FileDrop file={file} onChange={(picked) => { setFile(picked); form.fail(null); }} accept={ACCEPT} hint={t('PDF or image of the invoice')} maxBytes={MAX_BYTES} onReject={form.fail} />
      <Field label={t('Amount ({currency})', { currency: t(COST_CURRENCY) })} required hint={t('In Saudi riyal.')}>{(id) => <Input id={id} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />}</Field>
      {entry.employeeId ? (
        <Field label={t('Paid by')} required>{() => <Segmented label={t('Paid by')} value={paidBy ?? ''} onChange={(next) => setPaidBy(next as MaintenancePayer)} options={[
          { value: 'company', label: t('The company') },
          { value: 'employee', label: t('The employee') },
        ]} />}</Field>
      ) : <p className="muted">{t('The device was in stock: the company paid.')}</p>}
    </Modal>
  );
}
