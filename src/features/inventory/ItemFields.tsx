import { useEffect, useRef } from 'react';
import { useSession } from '@/app/providers/SessionProvider';
import type { Company, Condition, Item, ItemInput } from '@/data/types';
import { useSuppliers } from '@/data/hooks';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { Textarea } from '@/ui/Textarea';
import { UNPAID_STOCK } from '@/lib/derive';
import { CONDITION_LABEL } from '@/lib/format';
import { RATINGS } from '@/lib/rating';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { SupplierPicker } from './SupplierPicker';
import { TypeInput } from './TypeInput';
import { UNPAID, type DraftProblem, type ItemDraft } from './item-draft';
import styles from './inventory.module.css';

interface Props {
  draft: ItemDraft;
  types: string[];
  item?: Item;
  unpaid: boolean;
  where?: { value: string; onChange: (destination: string) => void; companies: Company[] };
  warnings?: Partial<Record<keyof ItemInput, string>>;
  problem?: DraftProblem | null;
  autoFocus?: boolean;
}

export function ItemFields({ draft, types, item, unpaid, where, warnings = {}, problem, autoFocus }: Props) {
  const suppliers = useSuppliers();
  const { canEdit } = useSession();
  const { input, set } = draft;
  const locked = { details: Boolean(item) && !canEdit('item.details'), notes: Boolean(item) && !canEdit('item.notes'), supplier: Boolean(item) && !canEdit('inventory.unpaid') };
  const isAccessory = input.kind === 'accessory';
  const text = (key: 'name' | 'brand' | 'specs' | 'color' | 'notes') => (e: { target: { value: string } }) => set({ [key]: e.target.value });
  const wrong = (field: DraftProblem['field']) => (problem && problem.field === field ? problem.message : undefined);

  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const line = fields.current?.querySelector('[role="alert"]');
    if (!problem || !line) return;
    if (problem.field) line.parentElement?.querySelector<HTMLElement>('input, button')?.focus();
    line.scrollIntoView({ block: 'nearest' });
  }, [problem]);

  const conditions: Condition[] = unpaid ? ['new'] : item?.condition === 'new' ? ['new', 'used'] : ['used'];
  const ratingOptions = [...new Set(['', ...RATINGS, input.rating])].map((r) => ({ value: r, label: r ? t(r) : t('No rating') }));
  const supplierOptions = [{ value: '', label: suppliers.isPending ? t('Loading…') : t('Choose the supplier') }, ...(suppliers.data ?? []).map((s) => ({ value: s.id, label: localValue(s.name) }))];
  const supplierHint = suppliers.error ? t('The suppliers could not be loaded.') : undefined;
  const supplier = (
    <Field label={t('Supplier')} required hint={supplierHint} error={wrong('supplierId')}>
      {(id) => <SupplierPicker id={id} value={input.supplierId ?? ''} options={supplierOptions} disabled={locked.supplier} onChange={(supplierId) => set({ supplierId: supplierId || null })} />}
    </Field>
  );
  const destinations = where ? [
    ...(canEdit('inventory.unpaid') ? [{ value: UNPAID, label: t(UNPAID_STOCK) }] : []),
    ...(canEdit('inventory.stock') ? where.companies.map((c) => ({ value: c.id, label: c.name })) : []),
  ] : [];
  const goTo = (destination: string) => {
    where?.onChange(destination);
    set(destination === UNPAID ? { condition: 'new' } : { condition: 'used', supplierId: undefined });
  };

  return (
    <div ref={fields} className={styles.fields}>
      {problem && !problem.field ? <p className={styles.formError} role="alert">{problem.message}</p> : null}
      {where ? (
        <FieldRow>
          <Field label={t('Goes to')} required>
            {(id) => <Select id={id} value={where.value} onChange={(e) => goTo(e.target.value)} options={destinations} />}
          </Field>
          {unpaid ? supplier : null}
        </FieldRow>
      ) : unpaid ? supplier : null}
      <FieldRow>
        <Field label={t('Name')} required hint={isAccessory ? undefined : t('For a Mac, include the chip (M1, M3, Intel…): the rating follows it.')} warning={warnings.name} error={wrong('name')}>
          {(id) => <Input id={id} autoFocus={autoFocus} disabled={locked.details} value={input.name} onChange={text('name')} placeholder={isAccessory ? 'Magic Mouse' : 'MacBook Pro 14 M3'} aria-invalid={Boolean(wrong('name'))} />}
        </Field>
        <Field label={t('Type')} required warning={warnings.category} error={wrong('category')}>{(id) => <TypeInput id={id} value={input.category} onChange={(category) => set({ category })} types={types} invalid={Boolean(wrong('category'))} disabled={locked.details} />}</Field>
      </FieldRow>
      <FieldRow>
        <Field label={t('Brand')} warning={warnings.brand}>{(id) => <Input id={id} value={input.brand} onChange={text('brand')} disabled={locked.details} />}</Field>
        <Field label={t('Serial number')} hint={t('Unique across all companies. Leave empty if the item has none.')} warning={warnings.serial} error={wrong('serial')}>
          {(id) => <Input id={id} value={input.serial ?? ''} onChange={(e) => set({ serial: e.target.value })} spellCheck={false} aria-invalid={Boolean(wrong('serial'))} disabled={locked.details} />}
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label={t('Condition')} hint={conditions.length > 1 ? t('Once Used, it cannot be set back to New.') : undefined}>
          {(id) => <Select id={id} value={unpaid ? 'new' : input.condition} disabled={conditions.length === 1 || locked.details} onChange={(e) => set({ condition: e.target.value as Condition })} options={conditions.map((c) => ({ value: c, label: t(CONDITION_LABEL[c]) }))} />}
        </Field>
        <Field label={t('Rating')}>{(id) => <Select id={id} value={input.rating} onChange={(e) => draft.setRating(e.target.value)} options={ratingOptions} disabled={locked.details} />}</Field>
      </FieldRow>
      <FieldRow>
        <Field label={t('Colour')}>{(id) => <Input id={id} value={input.color} onChange={text('color')} disabled={locked.details} />}</Field>
        <Field label={t('Specification')} warning={warnings.specs}>{(id) => <Input id={id} value={input.specs} onChange={text('specs')} disabled={locked.details} placeholder={isAccessory ? t('Size, wattage…') : t('Processor, memory, storage, screen size…')} />}</Field>
      </FieldRow>
      <Field label={t('Notes')}>{(id) => <Textarea id={id} value={input.notes} onChange={text('notes')} rows={2} disabled={locked.notes} />}</Field>
    </div>
  );
}
