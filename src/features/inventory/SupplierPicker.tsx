import { useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { errorMessage } from '@/lib/errors';
import styles from './inventory.module.css';

interface Props {
  id: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled: boolean;
  onChange: (supplierId: string) => void;
}

export function SupplierPicker({ id, value, options, disabled, onChange }: Props) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const { canEdit } = useSession();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayAdd = !disabled && canEdit('settings.suppliers', 'inventory.unpaid');

  const add = async () => {
    if (!name?.trim()) { setProblem(t('Enter the supplier name.')); return; }
    setBusy(true);
    setProblem(null);
    try {
      const supplier = await source.suppliers.create(name);
      await queryClient.invalidateQueries({ queryKey: keys.suppliers });
      onChange(supplier.id);
      setName(null);
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); void add(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(null); setProblem(null); }
  };

  if (name !== null) {
    return (
      <div className={styles.supplierNew}>
        <div className={styles.supplierRow}>
          <Input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} placeholder={t('Supplier name')} aria-invalid={Boolean(problem)} />
          <Button size="sm" variant="primary" onClick={() => void add()} loading={busy}>{t('Add')}</Button>
          <Button size="sm" variant="ghost" onClick={() => { setName(null); setProblem(null); }}>{t('Cancel')}</Button>
        </div>
        {problem ? <span className={styles.supplierProblem} role="alert">{problem}</span> : null}
      </div>
    );
  }
  return (
    <div className={styles.supplierRow}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} options={options} disabled={disabled} />
      {mayAdd ? <Button size="sm" onClick={() => setName('')}>{t('New supplier')}</Button> : null}
    </div>
  );
}
