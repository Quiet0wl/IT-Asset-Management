import { useRef, useState, type DragEvent } from 'react';
import { isArabic } from '@/i18n/language';
import { num, t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import styles from './FileDrop.module.css';
import { IconButton } from './IconButton';
import { CloseIcon, FileIcon } from './icons';

interface FileDropProps {
  file: File | null;
  onChange: (file: File | null) => void;
  accept: string;
  hint: string;
  maxBytes: number;
  onReject: (message: string) => void;
}

const decimal = (n: number): string => (isArabic() ? num(Number(n.toFixed(1))) : n.toFixed(1));

function formatBytes(n: number): string {
  if (n < 1024) return t('{size} B', { size: n });
  if (n < 1024 * 1024) return t('{size} KB', { size: Math.round(n / 1024) });
  return t('{size} MB', { size: decimal(n / (1024 * 1024)) });
}

export function FileDrop({ file, onChange, accept, hint, maxBytes, onReject }: FileDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const allowed = accept.split(',').map((s) => s.trim().toLowerCase());

  const take = (candidate: File | undefined) => {
    if (!candidate) return;
    const ext = `.${candidate.name.split('.').pop()?.toLowerCase() ?? ''}`;
    const okType = allowed.some((a) => (a.startsWith('.') ? a === ext : a === candidate.type));
    if (!okType) { onReject(t('This file type is not supported. Allowed: {types}.', { types: hint })); return; }
    if (candidate.size > maxBytes) { onReject(t('The file is {size}. The limit is {limit}.', { size: formatBytes(candidate.size), limit: formatBytes(maxBytes) })); return; }
    onChange(candidate);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files[0]);
  };

  if (file) {
    return (
      <div className={styles.file}>
        <FileIcon />
        <span className={styles.fileName}>{file.name}</span>
        <span className={styles.fileSize}>{formatBytes(file.size)}</span>
        <IconButton label={t('Remove file')} onClick={() => { onChange(null); if (input.current) input.current.value = ''; }}><CloseIcon size={15} /></IconButton>
      </div>
    );
  }

  return (
    <div
      className={[styles.zone, over ? styles.over : ''].join(' ')}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      {tx('{drop} or click to choose one.', { drop: <strong>{t('Drop a file here')}</strong> })}<br />{t('{hint}, up to {size}.', { hint, size: formatBytes(maxBytes) })}
      <input ref={input} type="file" accept={accept} className={styles.input} onChange={(e) => take(e.target.files?.[0])} />
    </div>
  );
}
