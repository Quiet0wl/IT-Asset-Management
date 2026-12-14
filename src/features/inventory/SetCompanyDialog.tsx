import { useState } from 'react';
import type { Company, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useInvalidateCompany } from '@/data/hooks';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { t } from '@/i18n/translate';

export function SetCompanyDialog({ item, companies, onDone, onClose }: { item: Item; companies: Company[]; onDone: (companyId: string) => void; onClose: () => void }) {
  const source = useDataSource();
  const invalidate = useInvalidateCompany();
  const toast = useToast();
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    const target = companies.find((c) => c.id === companyId);
    if (!target) { setError(t('Choose the company.')); return; }
    setBusy(true);
    setError(null);
    try {
      await source.items.setCompany(item.id, target.id);
      await invalidate();
      toast.show(t('{name} now belongs to {company}', { name: item.name, company: target.name }));
      onDone(target.id);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={t('Set the company of {name}', { name: item.name })}
      subtitle={t('The item joins that company\'s inventory. It cannot be changed afterwards except through a company transfer.')}
      onClose={onClose}
      error={error}
      width={440}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button variant="primary" onClick={() => void confirm()} loading={busy}>{t('Set company')}</Button></>}
    >
      <Field label={t('Company')} required>{(id) => <Select id={id} value={companyId} onChange={(e) => { setCompanyId(e.target.value); setError(null); }} options={companies.map((c) => ({ value: c.id, label: c.name }))} />}</Field>
    </Modal>
  );
}
