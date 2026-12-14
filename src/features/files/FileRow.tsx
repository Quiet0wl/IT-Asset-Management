import { useRef, useState } from 'react';
import type { CompanyDocument } from '@/data/types';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Menu } from '@/ui/Menu';
import { DownloadIcon, ExternalIcon, FileIcon, MoreIcon, UploadIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { formatDate } from '@/lib/dates';
import { DOCUMENT_ACCEPT, documentExtension, fileSize } from '@/lib/document-files';
import { downloadBlob, safeFilename } from '@/lib/download';
import { errorMessage } from '@/lib/errors';
import { useIsPhone } from '@/lib/useIsPhone';
import styles from './files.module.css';

export type StoredFile = Pick<CompanyDocument, 'fileName' | 'contentType' | 'sizeBytes' | 'uploadedAt'>;

const fileKind = (file: StoredFile): string => (file.contentType === 'application/pdf' ? 'PDF' : 'Image');

interface FileRowProps {
  label: string;
  downloadName: string;
  file: StoredFile | undefined;
  editable: boolean;
  upload: (file: File) => Promise<void>;
  url: () => Promise<string>;
  download: () => Promise<Blob>;
  replaceTitle: string;
  remove?: { title: string; message: string; run: () => Promise<void> };
}

export function FileRow({ label, downloadName, file, editable, upload, url, download, replaceTitle, remove }: FileRowProps) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const phone = useIsPhone();

  const picked = async (picked: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!picked) return;
    if (file) { setReplacing(picked); return; }
    setBusy(true);
    try { await upload(picked); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
  };

  const open = async () => {
    const win = window.open('about:blank', '_blank');
    try {
      const address = await url();
      if (win) win.location.href = address; else window.location.assign(address);
    } catch (err) {
      win?.close();
      toast.error(errorMessage(err));
    }
  };

  const save = async () => {
    if (!file) return;
    try {
      downloadBlob(await download(), safeFilename(`${downloadName}.${documentExtension(file.fileName)}`));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const more = [
    { label: t('Download'), onSelect: () => void save() },
    ...(editable ? [{ label: t('Replace'), onSelect: () => input.current?.click() }] : []),
    ...(editable && remove ? [{ label: t('Delete'), onSelect: () => setRemoving(true), danger: true }] : []),
  ];

  return (
    <li className={styles.row}>
      <FileIcon className={file ? styles.iconOn : styles.iconOff} />
      <div className={styles.text}>
        <span className={styles.label}>{label}</span>
        {file
          ? <button type="button" className={styles.fileName} onClick={() => void open()} title={t('Open {name}', { name: file.fileName })}>{file.fileName}</button>
          : <span className={styles.missing}>{t('Not uploaded')}</span>}
        {file ? <span className={styles.meta}>{t('{kind}, {size}, uploaded {date}', { kind: t(fileKind(file)), size: fileSize(file.sizeBytes), date: formatDate(file.uploadedAt) })}</span> : null}
      </div>
      <div className={styles.actions}>
        {file ? <>
          <Button size="sm" icon={<ExternalIcon size={14} />} onClick={() => void open()}>{t('Open')}</Button>
          {phone ? (
            <Menu
              align="left"
              trigger={(props) => <Button size="sm" icon={<MoreIcon size={14} />} aria-label={t('More for the {document}', { document: label })} loading={busy} {...props} />}
              items={more}
            />
          ) : <>
            <Button size="sm" icon={<DownloadIcon size={14} />} onClick={() => void save()}>{t('Download')}</Button>
            {editable ? <Button size="sm" onClick={() => input.current?.click()} loading={busy}>{t('Replace')}</Button> : null}
            {editable && remove ? <Button size="sm" variant="danger" onClick={() => setRemoving(true)}>{t('Delete')}</Button> : null}
          </>}
        </> : editable ? <Button size="sm" variant="primary" icon={<UploadIcon size={14} />} onClick={() => input.current?.click()} loading={busy}>{t('Upload')}</Button> : null}
      </div>
      {editable ? <input ref={input} type="file" accept={DOCUMENT_ACCEPT} hidden onChange={(e) => void picked(e.target.files?.[0])} /> : null}
      <ConfirmDialog
        open={Boolean(replacing)}
        title={replaceTitle}
        message={replacing && file ? t('{name} takes the place of {old}, which is deleted.', { name: replacing.name, old: file.fileName }) : ''}
        confirmLabel={t('Replace')}
        onConfirm={async () => { if (replacing) await upload(replacing); }}
        onClose={() => setReplacing(null)}
      />
      {remove ? (
        <ConfirmDialog open={removing} title={remove.title} message={remove.message} confirmLabel={t('Delete')} danger onConfirm={remove.run} onClose={() => setRemoving(false)} />
      ) : null}
    </li>
  );
}
