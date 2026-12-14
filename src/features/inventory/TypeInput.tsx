import { Input } from '@/ui/Input';
import { t } from '@/i18n/translate';

export function TypeInput({ id, value, onChange, types, invalid, disabled }: { id: string; value: string; onChange: (value: string) => void; types: string[]; invalid?: boolean; disabled?: boolean }) {
  const listId = `${id}-types`;
  return (
    <>
      <Input id={id} list={listId} value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('Laptop, Monitor, Mouse…')} autoComplete="off" aria-invalid={invalid} disabled={disabled} />
      <datalist id={listId}>{types.map((type) => <option key={type} value={type} />)}</datalist>
    </>
  );
}
