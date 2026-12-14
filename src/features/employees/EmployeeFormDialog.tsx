import { useMemo, useState, type FormEvent } from 'react';
import type { Employee, EmployeeInput } from '@/data/types';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useEmployeesOfEveryCompany } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { DateInput } from '@/ui/DateInput';
import { companyName } from '@/layout/CompanyTag';
import { errorMessage } from '@/lib/errors';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { findManager } from './org-tree';

interface Props {
  companyId: string;
  employee?: Employee;
  onClose: () => void;
  onSaved?: (employee: Employee) => void;
}

const empty: EmployeeInput = { name: '', employeeNumber: '', email: '', phone: '', nationalId: '', department: '', departmentNumber: '', position: '', positionAr: '', job: '', managerName: '', managerNumber: '', joinedOn: null };

const AS_WRITTEN = 'as-written';

export function EmployeeFormDialog({ companyId, employee, onClose, onSaved }: Props) {
  const source = useDataSource();
  const { companies } = useCompany();
  const { run, busy } = useAction();
  const { canSee, canEdit } = useSession();
  const everyone = useEmployeesOfEveryCompany();
  const part = (key: 'employee.basic' | 'employee.contact' | 'employee.national_id') => ({ shown: !employee || canSee(key), locked: Boolean(employee) && !canEdit(key) });
  const basic = part('employee.basic');
  const contact = part('employee.contact');
  const nationalId = part('employee.national_id');
  const [form, setForm] = useState<EmployeeInput>(employee ? {
    name: employee.name, employeeNumber: employee.employeeNumber, email: employee.email, phone: employee.phone, nationalId: employee.nationalId,
    department: employee.department, departmentNumber: employee.departmentNumber, position: employee.position, positionAr: employee.positionAr, job: employee.job,
    managerName: employee.managerName, managerNumber: employee.managerNumber, joinedOn: employee.joinedOn,
  } : empty);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const set = (key: keyof EmployeeInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const invalid = !form.name.trim() ? t('Name is required.')
    : form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? t('Enter a valid email address or leave it empty.') : null;

  const managers = useMemo(() => {
    const order = (e: Employee) => (e.companyId === companyId ? -1 : companies.findIndex((c) => c.id === e.companyId));
    return everyone.employees.filter((e) => e.status === 'active' && e.id !== employee?.id).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  }, [everyone.employees, companies, companyId, employee?.id]);
  const manager = findManager({ companyId, managerName: form.managerName, managerNumber: form.managerNumber ?? '' }, managers);
  const written = form.managerName || form.managerNumber || '';
  const managerOptions = [
    { value: '', label: t('No manager') },
    ...(written && !manager ? [{ value: AS_WRITTEN, label: written }] : []),
    ...managers.map((e) => ({ value: e.id, label: e.employeeNumber ? `${e.name} (${e.employeeNumber})` : e.name, group: companies.length > 1 ? companyName(companies, e.companyId) : undefined })),
  ];
  const pickManager = (id: string) => {
    if (id === AS_WRITTEN) return;
    const picked = managers.find((e) => e.id === id);
    setForm((f) => ({ ...f, managerName: picked?.name ?? '', managerNumber: picked?.employeeNumber ?? '' }));
  };

  const departments = useMemo(() => [...new Set([employee?.department ?? '', ...everyone.employees.filter((e) => e.companyId === companyId && e.status === 'active').map((e) => e.department)].filter(Boolean))], [everyone.employees, companyId, employee?.department]);

  const editablePart = ({ email, phone, nationalId: id, ...rest }: EmployeeInput): Partial<EmployeeInput> => ({
    ...(basic.locked ? {} : rest),
    ...(contact.locked ? {} : { email, phone }),
    ...(nationalId.locked ? {} : { nationalId: id }),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    setFailure(null);
    if (invalid) return;
    try {
      const saved = await run(
        () => (employee ? source.employees.update(employee.id, editablePart(form)) : source.employees.create(companyId, form)),
        { success: employee ? t('Employee updated') : t('Employee added'), rethrow: true },
      );
      if (saved) { onSaved?.(saved); onClose(); }
    } catch (err) {
      setFailure(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={employee ? t('Edit {name}', { name: employee.name }) : t('Add employee')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={(tried && invalid) || failure}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{employee ? t('Save changes') : t('Add employee')}</Button></>}
    >
      {basic.shown ? <>
        <FieldRow>
          <Field label={t('Full name')} required>{(id) => <Input id={id} autoFocus value={form.name} onChange={set('name')} disabled={basic.locked} />}</Field>
          <Field label={t('Personnel number')} hint={t('Unique within the company.')}>{(id) => <Input id={id} value={form.employeeNumber} onChange={set('employeeNumber')} spellCheck={false} disabled={basic.locked} />}</Field>
        </FieldRow>
        <FieldRow>
          <Field label={t('Position')}>{(id) => <Input id={id} value={form.position} onChange={set('position')} disabled={basic.locked} />}</Field>
          <Field label={t('Position (Arabic)')}>{(id) => <Input id={id} dir="rtl" lang="ar" value={form.positionAr ?? ''} onChange={set('positionAr')} disabled={basic.locked} />}</Field>
        </FieldRow>
        <FieldRow>
          <Field label={t('Department')} hint={t('Pick one from the list or type a new one.')}>{(id) => <DepartmentInput id={id} value={form.department} onChange={(department) => setForm((f) => ({ ...f, department }))} departments={departments} disabled={basic.locked} />}</Field>
          <Field label={t('Department number')}>{(id) => <Input id={id} value={form.departmentNumber ?? ''} onChange={set('departmentNumber')} spellCheck={false} disabled={basic.locked} />}</Field>
        </FieldRow>
      </> : null}
      {contact.shown ? (
        <FieldRow>
          <Field label={t('Email')}>{(id) => <Input id={id} type="email" value={form.email} onChange={set('email')} disabled={contact.locked} />}</Field>
          <Field label={t('Phone')}>{(id) => <Input id={id} type="tel" value={form.phone} onChange={set('phone')} disabled={contact.locked} />}</Field>
        </FieldRow>
      ) : null}
      <FieldRow>
        {nationalId.shown ? <Field label={t('National ID')}>{(id) => <Input id={id} value={form.nationalId} onChange={set('nationalId')} disabled={nationalId.locked} />}</Field> : null}
        {basic.shown ? <Field label={t('Manager')} warning={everyone.error ?? undefined}>{(id) => <Select id={id} value={manager?.id ?? (written ? AS_WRITTEN : '')} onChange={(e) => pickManager(e.target.value)} options={managerOptions} disabled={basic.locked} />}</Field> : null}
      </FieldRow>
      {basic.shown ? (
        <FieldRow>
          <Field label={t('Job')}>{(id) => <Input id={id} value={form.job ?? ''} onChange={set('job')} disabled={basic.locked} />}</Field>
          <Field label={t('Joined on')}>{(id) => <DateInput id={id} value={form.joinedOn ?? ''} onChange={(value) => setForm((f) => ({ ...f, joinedOn: value || null }))} disabled={basic.locked} />}</Field>
        </FieldRow>
      ) : null}
    </Modal>
  );
}

function DepartmentInput({ id, value, onChange, departments, disabled }: { id: string; value: string; onChange: (value: string) => void; departments: string[]; disabled: boolean }) {
  const [text, setText] = useState(() => localValue(value));
  const listId = `${id}-departments`;
  const shown = [...new Set(departments.map((d) => localValue(d)))].sort((a, b) => a.localeCompare(b));
  const type = (typed: string) => {
    setText(typed);
    const wanted = typed.trim().toLowerCase();
    onChange(departments.find((d) => localValue(d).toLowerCase() === wanted) ?? typed);
  };
  return (
    <>
      <Input id={id} list={listId} value={text} onChange={(e) => type(e.target.value)} autoComplete="off" disabled={disabled} />
      <datalist id={listId}>{shown.map((d) => <option key={d} value={d} />)}</datalist>
    </>
  );
}
