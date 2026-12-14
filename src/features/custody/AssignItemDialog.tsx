import { useMemo, useState } from 'react';
import type { Employee, Item } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useEmployeesOfEveryCompany, useItems } from '@/data/hooks';
import { companyName } from '@/layout/CompanyTag';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { Loading } from '@/ui/blocks';
import { errorMessage } from '@/lib/errors';
import { itemLabel } from '@/lib/format';
import { t } from '@/i18n/translate';
import { NewCustodyDialog } from './NewCustodyDialog';

export function AssignItemDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const { companies } = useCompany();
  const everyone = useEmployeesOfEveryCompany();
  const [employeeId, setEmployeeId] = useState('');
  const [employee, setEmployee] = useState<Employee | null>(null);

  const active = useMemo(() => {
    const place = new Map(companies.map((c, i) => [c.id, c.id === item.companyId ? -1 : i]));
    return everyone.employees.filter((e) => e.status === 'active')
      .sort((a, b) => (place.get(a.companyId) ?? 0) - (place.get(b.companyId) ?? 0) || a.name.localeCompare(b.name));
  }, [everyone.employees, companies, item.companyId]);
  const picked = active.find((e) => e.id === employeeId);

  if (employee) return <AssignToEmployee item={item} employee={employee} onClose={onClose} />;

  return (
    <Modal
      open
      title={t('Hand {item} to an employee', { item: itemLabel(item) })}
      subtitle={t('Choose the employee. The acknowledgement is made next, with this item already on it.')}
      onClose={onClose}
      error={everyone.error}
      width={480}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="primary" onClick={() => setEmployee(picked ?? null)} disabled={!picked}>{t('Continue')}</Button>
      </>}
    >
      <Field label={t('Employee')} required>
        {(id) => <Select id={id} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} disabled={everyone.isPending} placeholder={everyone.isPending ? t('Loading…') : t('Choose the employee')}
          options={active.map((e) => ({ value: e.id, label: e.employeeNumber ? `${e.name} (${e.employeeNumber})` : e.name, keywords: e.employeeNumber, group: companyName(companies, e.companyId), color: companies.find((c) => c.id === e.companyId)?.color }))} />}
      </Field>
    </Modal>
  );
}

function AssignToEmployee({ item, employee, onClose }: { item: Item; employee: Employee; onClose: () => void }) {
  const own = useItems(employee.companyId);
  if (own.data) return <NewCustodyDialog employee={employee} stock={own.data.filter((it) => it.status === 'in_stock')} preselected={[item]} onClose={onClose} />;
  return (
    <Modal open title={t('New asset acknowledgement for {name}', { name: employee.name })} onClose={onClose} error={own.error ? errorMessage(own.error) : null} width={680}>
      {own.error ? null : <Loading />}
    </Modal>
  );
}
