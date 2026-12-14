import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Company, CompanyPatch } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { COMPANY_CODE } from '@/data/builtin-logo';
import { t } from '@/i18n/translate';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { useToast } from '@/ui/Toast';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { isHexColor } from '@/lib/color';
import { CompanyLogo } from './CompanyLogo';
import styles from './settings.module.css';

const LOGO_ACCEPT = '.png,.jpg,.jpeg,.svg';
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export function CompanyFormDialog({ company, onClose }: { company: Company; onClose: () => void }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Required<CompanyPatch>>({ code: company.code, color: company.color, legalName: company.legalName });
  const [logoPath, setLogoPath] = useState(company.logoPath);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const code = form.code.trim().toUpperCase();
  const color = form.color.trim().toUpperCase();
  const message = useFormError(!COMPANY_CODE.test(code) ? t('The code must be 2 to 10 letters or digits, for example NUKHBAWI.') : !isHexColor(color) ? t('Enter a colour like #525252.') : null);
  const set = (key: keyof CompanyPatch) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: keys.companies });
    await queryClient.invalidateQueries({ queryKey: keys.activity });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.check()) return;
    setBusy(true);
    try {
      await source.companies.update(company.id, { ...form, code, color });
      await refresh();
      toast.show(t('{name} updated', { name: company.name }));
      onClose();
    } catch (err) {
      message.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const onLogoFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    if (!/\.(png|jpe?g|svg)$/i.test(file.name)) { message.fail(t('The logo must be a PNG, JPG or SVG file.')); return; }
    if (file.size > MAX_LOGO_BYTES) { message.fail(t('The logo is larger than 2 MB.')); return; }
    message.fail(null);
    setLogoBusy(true);
    try {
      const updated = await source.companies.uploadLogo(company.id, file);
      setLogoPath(updated.logoPath);
      await refresh();
      toast.show(t('{name} logo uploaded', { name: company.name }));
    } catch (err) {
      message.fail(errorMessage(err));
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    setLogoBusy(true);
    try {
      await source.companies.removeLogo(company.id);
      setLogoPath(null);
      await refresh();
      toast.show(t('{name} logo removed', { name: company.name }));
    } catch (err) {
      message.fail(errorMessage(err));
    } finally {
      setLogoBusy(false);
    }
  };

  return (
    <Modal
      open
      title={t('Edit {name}', { name: company.name })}
      subtitle={t('The code numbers acknowledgements. The logo and the company name go in the header of the PDF, the legal name in its footer.')}
      onClose={onClose}
      onSubmit={(e) => void submit(e)}
      error={message.error}
      width={620}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{t('Save changes')}</Button></>}
    >
      <FieldRow>
        <Field label={t('Code')} required hint={t("Acknowledgements are numbered {code}-YEAR-0001, 0002…, with the year of each document's date.", { code: form.code.trim().toUpperCase() || 'CODE' })}>
          {(id) => <Input id={id} value={form.code} onChange={set('code')} maxLength={10} spellCheck={false} style={{ textTransform: 'uppercase' }} />}
        </Field>
        <Field label={t('Accent colour')} required>
          {(id) => <span className={styles.swatchCell}>
            <input type="color" className={styles.colorInput} value={isHexColor(form.color) ? form.color : company.color} onChange={(e) => setForm((f) => ({ ...f, color: e.target.value.toUpperCase() }))} aria-label={t('{name} colour', { name: company.name })} />
            <Input id={id} value={form.color} onChange={set('color')} className={styles.hexInput} spellCheck={false} />
          </span>}
        </Field>
      </FieldRow>
      <div className={styles.logoRow}>
        <CompanyLogo company={{ ...company, logoPath }} size={56} />
        <div className={styles.logoActions}>
          <span className="muted">{logoPath ? t('Printed next to "{name}" in the header.', { name: company.name }) : t('No logo yet: the header shows "{name}" on its own.', { name: company.name })}</span>
          <span className={styles.template}>
            <Button size="sm" onClick={() => fileInput.current?.click()} loading={logoBusy}>{logoPath ? t('Replace logo') : t('Upload logo')}</Button>
            {logoPath ? <Button size="sm" variant="ghost" onClick={() => setRemoving(true)} loading={logoBusy}>{t('Remove')}</Button> : null}
          </span>
        </div>
        <input ref={fileInput} type="file" accept={LOGO_ACCEPT} hidden onChange={(e) => void onLogoFile(e.target.files?.[0])} />
      </div>
      <ConfirmDialog open={removing} title={t('Remove the logo of {name}', { name: company.name })} message={t('The header of its documents shows "{name}" on its own until another logo is uploaded.', { name: company.name })} confirmLabel={t('Remove logo')} danger
        onConfirm={removeLogo} onClose={() => setRemoving(false)} />
      <Field label={t('Legal name')} hint={t('Printed in the footer of the acknowledgement. Leave empty for no footer.')}>{(id) => <Input id={id} value={form.legalName} onChange={set('legalName')} dir="auto" />}</Field>
    </Modal>
  );
}
