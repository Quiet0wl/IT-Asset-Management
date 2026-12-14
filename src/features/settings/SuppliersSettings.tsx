import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useSuppliers } from '@/data/hooks';
import { keys } from '@/data/keys';
import type { Supplier } from '@/data/types';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Modal } from '@/ui/Modal';
import { Field } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading, Panel } from '@/ui/blocks';
import { PlusIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';

export function SuppliersSettings() {
  const { canEdit } = useSession();
  const editable = canEdit('settings.suppliers');
  const source = useDataSource();
  const queryClient = useQueryClient();
  const suppliers = useSuppliers();
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [removing, setRemoving] = useState<Supplier | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.suppliers });

  return (
    <>
      <Panel title={t('Suppliers of Unpaid stock items')} actions={editable ? <Button size="sm" variant="primary" icon={<PlusIcon size={15} />} onClick={() => setEditing('new')}>{t('Add supplier')}</Button> : null}>
        {suppliers.isPending ? <Loading /> : suppliers.error ? <ErrorBlock message={errorMessage(suppliers.error)} onRetry={() => void suppliers.refetch()} />
          : !suppliers.data.length ? <EmptyState title={t('No suppliers yet')}>{editable ? t('Add the first supplier: an item added to Unpaid stock names the supplier it came from.') : t('An administrator adds them here.')}</EmptyState> : (
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Supplier')}</th>{editable ? <th className={tableStyles.actions} /> : null}</tr></thead>
                <tbody>{suppliers.data.map((s) => (
                  <tr key={s.id}>
                    <td><span className={tableStyles.primary}>{localValue(s.name)}</span></td>
                    {editable ? (
                      <td className={tableStyles.actions}>
                        <Button size="sm" onClick={() => setEditing(s)}>{t('Rename')}</Button>
                        <Button size="sm" variant="danger" onClick={() => setRemoving(s)}>{t('Delete')}</Button>
                      </td>
                    ) : null}
                  </tr>
                ))}</tbody>
              </Table>
            </TableWrap>
          )}
      </Panel>
      {editing ? <SupplierDialog supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => void refresh()} /> : null}
      <ConfirmDialog open={Boolean(removing)} title={t('Delete {name}', { name: localValue(removing?.name ?? '') })} message={t('The supplier leaves the list. A supplier that an item still names cannot be deleted.')} confirmLabel={t('Delete')} danger
        onConfirm={async () => { if (removing) { await source.suppliers.remove(removing.id); await refresh(); } }} onClose={() => setRemoving(null)} />
    </>
  );
}

function SupplierDialog({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const source = useDataSource();
  const toast = useToast();
  const [name, setName] = useState(supplier?.name ?? '');
  const form = useFormError(name.trim() ? null : t('Enter the supplier name.'));
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    setBusy(true);
    try {
      if (supplier) await source.suppliers.rename(supplier.id, name); else await source.suppliers.create(name);
      toast.show(supplier ? t('Supplier renamed') : t('{name} added to the suppliers', { name: name.trim() }));
      onSaved();
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={supplier ? t('Rename {name}', { name: supplier.name }) : t('Add supplier')} onClose={onClose} onSubmit={(e) => void submit(e)} error={form.error} width={440}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{supplier ? t('Save') : t('Add supplier')}</Button></>}>
      <Field label={t('Name')} required>{(id) => <Input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}</Field>
    </Modal>
  );
}
