import { useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { t } from '@/i18n/translate';
import { errorMessage } from '@/lib/errors';
import { useToast } from '@/ui/Toast';
import styles from './ItNoteCell.module.css';

const MAX_LENGTH = 2000;

export function ItNoteCell({ itemId, itemName, note, full, editable }: { itemId: string; itemName: string; note: string; full?: boolean; editable: boolean }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);

  const write = (value: string) => queryClient.setQueryData<Record<string, string>>(keys.itNotes, (notes) => {
    const next = { ...notes };
    if (value) next[itemId] = value; else delete next[itemId];
    return next;
  });

  const save = () => {
    if (draft === null) return;
    const value = draft.trim();
    setDraft(null);
    if (value === note) return;
    write(value);
    source.itNotes.set(itemId, value).catch((err: unknown) => {
      write(note);
      toast.error(errorMessage(err));
    });
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
  };

  if (draft !== null) {
    return (
      <input
        className={[styles.input, full ? styles.full : ''].join(' ')}
        value={draft}
        maxLength={MAX_LENGTH}
        autoFocus
        aria-label={t('IT notes of {name}', { name: itemName })}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={save}
      />
    );
  }
  if (!editable) return <span className={[styles.note, full ? styles.full : ''].join(' ')} title={note}>{note || <span className={styles.empty}>—</span>}</span>;
  return (
    <button type="button" className={[styles.note, full ? styles.full : ''].join(' ')} onClick={() => setDraft(note)} title={note || t('Add an IT note')} aria-label={note ? t('Edit the IT note of {name}', { name: itemName }) : t('Add an IT note to {name}', { name: itemName })}>
      {note || <span className={styles.empty}>{t('Add')}</span>}
    </button>
  );
}
