import { useState, type FormEvent } from 'react';
import type { MaintenanceCase } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { FileDrop } from '@/ui/FileDrop';
import { Input } from '@/ui/Input';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { COST_CURRENCY } from '@/lib/format';
import { t } from '@/i18n/translate';

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp';
const MAX_BYTES = 15 * 1024 * 1024;

export function QuotationDialog({ entry, itemName, onClose }: { entry: MaintenanceCase; itemName: string; onClose: () => void }) {
  const source = useDataSource();
  const { run, busy } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [cost, setCost] = useState(entry.cost === null ? '' : String(entry.cost));
  const amount = Number(cost);
  const form = useFormError(
    !file ? t('Choose the quotation file.')
      : cost.trim() === '' || !Number.isFinite(amount) || amount < 0 ? t('Enter the cost in Saudi riyal, as a number.') : null,
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check() || !file) return;
    try {
      await run(() => source.maintenance.saveQuotation(entry.id, { file, cost: amount }), { success: t('Quotation saved for {name}', { name: itemName }), rethrow: true });
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Quotation for {name}', { name: itemName })}
      subtitle={t('After saving it, decide on the Maintenance page whether the device will be repaired or moves to the Damaged list.')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={form.error}
      width={520}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{t('Save quotation')}</Button></>}
    >
      <FileDrop file={file} onChange={(picked) => { setFile(picked); form.fail(null); }} accept={ACCEPT} hint={t('PDF or image of the quotation')} maxBytes={MAX_BYTES} onReject={form.fail} />
      <Field label={t('Cost ({currency})', { currency: t(COST_CURRENCY) })} required hint={t('In Saudi riyal.')}>{(id) => <Input id={id} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />}</Field>
    </Modal>
  );
}
