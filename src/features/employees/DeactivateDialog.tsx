import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { CustodyForm, Employee, Item } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { DateInput } from '@/ui/DateInput';
import { errorMessage } from '@/lib/errors';
import { isValidDate, today } from '@/lib/dates';
import { itemLabel, plural } from '@/lib/format';
import { t } from '@/i18n/translate';

interface Props {
  employee: Employee;
  held: Item[];
  pending: CustodyForm[];
  mode: 'inactive' | 'delete' | 'approve';
  onClose: () => void;
}

export function DeactivateDialog({ employee, held, pending, mode, onClose }: Props) {
  const source = useDataSource();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const approve = mode === 'approve';
  const inactive = mode === 'inactive' || approve;
  const [on, setOn] = useState(approve && employee.hrInactiveOn ? employee.hrInactiveOn : today());
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const invalid = inactive && !isValidDate(on) ? t('Enter the date.') : null;

  const confirm = async () => {
    setTried(true);
    setFailure(null);
    if (invalid) return;
    try {
      await run(async () => {
        if (approve) await source.employees.approveInactive(employee.id, on);
        else if (inactive) await source.employees.deactivate(employee.id, on);
        else await source.employees.remove(employee.id);
      }, { success: inactive ? t('{name} is inactive', { name: employee.name }) : t('{name} moved to Recovery', { name: employee.name }), rethrow: true });
      onClose();
      if (!approve) navigate('/employees');
    } catch (err) {
      setFailure(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={approve ? t('Approve {name} as inactive', { name: employee.name }) : inactive ? t('Make {name} inactive', { name: employee.name }) : t('Delete {name}', { name: employee.name })}
      subtitle={inactive
        ? `${approve ? `${t('HR shows them as no longer employed.')} ` : ''}${t('They leave every list. Their record and history stay, and they can be made active again from their page.')}`
        : t('They go to Recovery and can be restored from there within 30 days. After that they are removed for good.')}
      onClose={onClose}
      error={(tried && invalid) || failure}
      width={520}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button variant="danger" onClick={() => void confirm()} loading={busy}>{approve ? t('Approve inactive') : inactive ? t('Make inactive') : t('Delete employee')}</Button></>}
    >
      {held.length ? <>
        <p>{held.length === 1 ? t('{items} goes back to stock, with no return form:', { items: plural(held.length, 'item') }) : t('{items} go back to stock, with no return form:', { items: plural(held.length, 'item') })}</p>
        <ul style={{ margin: '8px 0 14px', paddingInlineStart: 18, listStyle: 'disc', color: 'var(--text-2)' }}>{held.map((it) => <li key={it.id}>{itemLabel(it)}</li>)}</ul>
      </> : <p className="muted" style={{ marginBottom: 14 }}>{t('They hold nothing.')}</p>}
      {pending.length ? <p style={{ marginBottom: 14 }}>{pending.length === 1 ? t('{documents} still waiting for a signed copy is cancelled.', { documents: plural(pending.length, 'document') }) : t('{documents} still waiting for a signed copy are cancelled.', { documents: plural(pending.length, 'document') })}</p> : null}
      {inactive ? <Field label={t('Inactive from')} required>{(id) => <DateInput id={id} value={on} onChange={setOn} />}</Field> : null}
    </Modal>
  );
}
