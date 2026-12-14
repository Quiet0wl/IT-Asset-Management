import { useState, type FormEvent } from 'react';
import type { Item, ItemInput, ItemKind } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { inUnpaidStock } from '@/lib/derive';
import { t } from '@/i18n/translate';
import { bareColour } from '@/i18n/values';
import { ItemFields } from './ItemFields';
import { UNPAID, createItem, draftProblem, emptyItem, saveProblem, useDraftProblem, useItemDraft } from './item-draft';

interface Props {
  destination: string;
  kind: ItemKind;
  types: string[];
  item?: Item;
  onClose: () => void;
  onSaved?: (item: Item) => void;
}

export function ItemFormDialog({ destination, kind, types, item, onClose, onSaved }: Props) {
  const source = useDataSource();
  const { companies } = useCompany();
  const { run, busy } = useAction();
  const { canEdit } = useSession();
  const [goesTo, setGoesTo] = useState(destination);
  const unpaid = item ? inUnpaidStock(item) : goesTo === UNPAID;
  const draft = useItemDraft(item ? {
    kind: item.kind, category: item.category, name: item.name, brand: item.brand, model: item.model, serial: item.serial,
    specs: item.specs, condition: item.condition, rating: item.rating, color: bareColour(item.color), notes: item.notes,
    supplierId: inUnpaidStock(item) ? item.supplierId : undefined,
  } : { ...emptyItem(kind), condition: destination === UNPAID ? 'new' : 'used' }, item);
  const { problem, setProblem } = useDraftProblem(draft.input, unpaid);
  const isAccessory = draft.input.kind === 'accessory';
  const editablePart = ({ notes, supplierId, ...details }: ItemInput): Partial<ItemInput> => ({
    ...(canEdit('item.details') ? details : {}),
    ...(canEdit('item.notes') ? { notes } : {}),
    ...(canEdit('inventory.unpaid') && supplierId !== undefined ? { supplierId } : {}),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing = draftProblem(draft.input, unpaid);
    setProblem(missing);
    if (missing) return;
    try {
      const saved = await run(
        () => (item ? source.items.update(item.id, editablePart(draft.input)) : createItem(source.items, goesTo, draft.input)),
        { success: item ? t('Item updated') : isAccessory ? t('Accessory added') : t('Device added'), rethrow: true },
      );
      if (saved) { onSaved?.(saved); onClose(); }
    } catch (err) {
      setProblem(saveProblem(err));
    }
  };

  return (
    <Modal
      open
      title={item ? t('Edit {name}', { name: item.name }) : isAccessory ? t('Add accessory') : t('Add device')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{item ? t('Save changes') : t('Add')}</Button></>}
    >
      <ItemFields autoFocus draft={draft} types={types} item={item} unpaid={unpaid} problem={problem} where={item ? undefined : { value: goesTo, onChange: setGoesTo, companies }} />
    </Modal>
  );
}
