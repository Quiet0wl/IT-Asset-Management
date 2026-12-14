import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MaintenanceCompany, MaintenanceCompanyInput } from '@/data/types';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useMaintenanceCompanies } from '@/data/hooks';
import { keys } from '@/data/keys';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { EmptyState, ErrorBlock, Loading, Toolbar } from '@/ui/blocks';
import { PlusIcon } from '@/ui/icons';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { t } from '@/i18n/translate';

export function MaintenanceCompanies() {
  const { canEdit } = useSession();
  const companies = useMaintenanceCompanies();
  const [editing, setEditing] = useState<MaintenanceCompany | 'new' | null>(null);
  const editable = canEdit('maintenance.companies');

  if (companies.isPending) return <Loading />;
  if (companies.error) return <ErrorBlock message={errorMessage(companies.error)} onRetry={() => void companies.refetch()} />;
  const rows = companies.data;

  return (
    <>
      {editable ? <Toolbar end={<Button variant="primary" icon={<PlusIcon size={16} />} onClick={() => setEditing('new')}>{t('Add maintenance company')}</Button>}>{null}</Toolbar> : null}
      <TableWrap>
        <Table>
          <thead><tr><th>{t('Name (English)')}</th><th>{t('Name (Arabic)')}</th><th>{t('Mobile')}</th><th>{t('Email')}</th>{editable ? <th className={tableStyles.actions} /> : null}</tr></thead>
          <tbody>
            {!rows.length ? <tr><td colSpan={editable ? 5 : 4}><EmptyState title={t('No maintenance companies yet')}>{editable ? t('Add the companies devices are sent to for repair.') : null}</EmptyState></td></tr>
              : rows.map((c) => (
                <tr key={c.id}>
                  <td className={tableStyles.primary}>{c.nameEn}</td>
                  <td dir="rtl" lang="ar">{c.nameAr || <span className="muted">{t('Not set')}</span>}</td>
                  <td className={tableStyles.nowrap}>{c.mobile ? <a href={`tel:${c.mobile}`} dir="ltr">{c.mobile}</a> : <span className="muted">{t('Not set')}</span>}</td>
                  <td>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : <span className="muted">{t('Not set')}</span>}</td>
                  {editable ? <td className={tableStyles.actions}><Button size="sm" onClick={() => setEditing(c)}>{t('Edit')}</Button></td> : null}
                </tr>
              ))}
          </tbody>
        </Table>
      </TableWrap>
      {editing ? <CompanyDialog company={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function CompanyDialog({ company, onClose }: { company: MaintenanceCompany | null; onClose: () => void }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const { run, busy } = useAction();
  const [input, setInput] = useState<MaintenanceCompanyInput>(company ? { nameEn: company.nameEn, nameAr: company.nameAr, mobile: company.mobile, email: company.email } : { nameEn: '', nameAr: '', mobile: '', email: '' });
  const set = (key: keyof MaintenanceCompanyInput) => (e: { target: { value: string } }) => setInput((v) => ({ ...v, [key]: e.target.value }));
  const form = useFormError(!input.nameEn.trim() ? t('Enter the name in English.')
    : input.email.trim() && !EMAIL.test(input.email.trim()) ? t('Enter a valid email address or leave it empty.') : null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    try {
      await run(async () => {
        const saved = company ? await source.maintenanceCompanies.update(company.id, input) : await source.maintenanceCompanies.create(input);
        await queryClient.invalidateQueries({ queryKey: keys.maintenanceCompanies });
        return saved;
      }, { success: company ? t('Maintenance company updated') : t('Maintenance company added'), rethrow: true });
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={company ? t('Edit {name}', { name: company.nameEn }) : t('Add maintenance company')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={form.error}
      width={560}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{company ? t('Save changes') : t('Add maintenance company')}</Button></>}
    >
      <FieldRow>
        <Field label={t('Name (English)')} required>{(id) => <Input id={id} autoFocus value={input.nameEn} onChange={set('nameEn')} />}</Field>
        <Field label={t('Name (Arabic)')}>{(id) => <Input id={id} dir="rtl" lang="ar" value={input.nameAr} onChange={set('nameAr')} />}</Field>
      </FieldRow>
      <FieldRow>
        <Field label={t('Mobile')}>{(id) => <Input id={id} type="tel" dir="ltr" value={input.mobile} onChange={set('mobile')} />}</Field>
        <Field label={t('Email')}>{(id) => <Input id={id} type="email" dir="ltr" value={input.email} onChange={set('email')} />}</Field>
      </FieldRow>
    </Modal>
  );
}
