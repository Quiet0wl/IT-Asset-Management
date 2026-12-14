import { useState } from 'react';
import type { CustodyForm } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { DateInput } from '@/ui/DateInput';
import { FileDrop } from '@/ui/FileDrop';
import { WarningIcon } from '@/ui/icons';
import { errorMessage } from '@/lib/errors';
import { formatDate, isValidDate, today } from '@/lib/dates';
import { INTAKE_ACCEPT, INTAKE_MAX_BYTES } from './intake/extract-text';
import { checkSignature } from './signature/check';
import { t } from '@/i18n/translate';
import { documentLabel } from '@/lib/format';
import { signEffect } from './effects';
import styles from './custody.module.css';

export function UploadSignedDialog({ form, replace = false, onClose }: { form: CustodyForm; replace?: boolean; onClose: () => void }) {
  const source = useDataSource();
  const { run, busy } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [signedOn, setSignedOn] = useState(today());
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const pick = (next: File | null) => { setFile(next); setWarning(null); setError(null); };

  const invalid = !file ? t('Choose the signed file.')
    : replace ? null
      : !isValidDate(signedOn) ? t('Enter the signature date.')
        : signedOn < form.issuedOn ? t('The signature date cannot be earlier than the issue date of the document ({date}).', { date: formatDate(form.issuedOn) }) : null;

  const save = async (signed: File) => {
    try {
      if (replace) await run(() => source.custody.replaceSigned(form.id, signed), { success: t('Signed copy of {document} replaced', { document: documentLabel(form) }), rethrow: true });
      else await run(() => source.custody.uploadSigned(form.id, signed, signedOn), { success: t('Signed copy of {document} saved', { document: documentLabel(form) }), rethrow: true });
      onClose();
    } catch (err) {
      setWarning(null);
      setError(errorMessage(err));
    }
  };

  const confirm = async () => {
    setTried(true);
    if (!file || invalid) return;
    setError(null);
    setChecking(t('Checking the employee signature'));
    let found = false;
    try {
      found = (await checkSignature(file, form.kind, setChecking)) === 'found';
      if (!found) setWarning(t('No signature found in the employee box.'));
    } catch (err) {
      setWarning(t('The file could not be checked for a signature: {error}', { error: errorMessage(err) }));
    } finally {
      setChecking(null);
    }
    if (found) await save(file);
  };

  const working = busy || checking !== null;
  return (
    <Modal
      open
      title={replace ? t('Replace the signed copy of {document}', { document: documentLabel(form) }) : t('Upload signed copy of {document}', { document: documentLabel(form) })}
      subtitle={replace ? t('The file you choose takes the place of the signed copy kept with the document. Nothing else changes: the signature date, the document and its items stay as they are.') : signEffect(form)}
      onClose={onClose}
      error={(tried ? invalid : null) ?? error}
      width={500}
      footer={warning && file
        ? <><Button variant="ghost" onClick={() => setWarning(null)} disabled={busy}>{t('Go back')}</Button><Button variant="primary" onClick={() => void save(file)} loading={busy}>{t('Save anyway')}</Button></>
        : <><Button variant="ghost" onClick={onClose} disabled={working}>{t('Cancel')}</Button><Button variant="primary" onClick={() => void confirm()} loading={working} disabled={!file}>{replace ? t('Replace signed copy') : t('Save signed copy')}</Button></>}
    >
      <FileDrop file={file} onChange={pick} accept={INTAKE_ACCEPT} hint={t('PDF, DOCX or a photo')} maxBytes={INTAKE_MAX_BYTES} onReject={setError} />
      {replace ? null : <Field label={t('Signed on')} required>{(id) => <DateInput id={id} value={signedOn} min={form.issuedOn} onChange={setSignedOn} />}</Field>}
      {checking ? <p className="muted" role="status">{checking}…</p> : null}
      {warning ? (
        <div className={styles.warn} role="alert">
          <WarningIcon size={16} />
          <div><b>{warning}</b> {t('Go back to choose another file, or save this one anyway.')}</div>
        </div>
      ) : null}
    </Modal>
  );
}
