import { useState } from 'react';
import type { Assignment, CustodyForm, Employee, Item, ReturnDestination } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { useAction } from '@/data/useAction';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Select } from '@/ui/Select';
import { errorMessage } from '@/lib/errors';
import { transferredFrom } from '@/lib/derive';
import { documentLabel } from '@/lib/format';
import { t } from '@/i18n/translate';
import { cancelEffect } from './effects';
import styles from './custody.module.css';

interface Props {
  form: CustodyForm;
  remove?: boolean;
  assignments: Assignment[];
  items: Item[];
  employees: Employee[];
  onClose: () => void;
  onDone?: () => void;
}

export function CancelDocumentDialog({ form, remove = false, assignments, items, employees, onClose, onDone }: Props) {
  const source = useDataSource();
  const { run, busy } = useAction();
  const [chosen, setChosen] = useState<Record<string, ReturnDestination>>({});
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = documentLabel(form);

  const transferred = form.status === 'void' ? [] : [...transferredFrom(form.id, assignments)];
  const lines = transferred.map(([itemId, previous]) => {
    const canGoBack = previous.employeeId !== null && employees.some((e) => e.id === previous.employeeId && e.status === 'active');
    return { itemId, previous, canGoBack, destination: canGoBack ? chosen[itemId] : 'stock' as const };
  });
  const destinations: Record<string, ReturnDestination> = {};
  for (const line of lines) if (line.destination) destinations[line.itemId] = line.destination;
  const unanswered = lines.some((line) => !line.destination);

  const confirm = async () => {
    setTried(true);
    if (unanswered) return;
    setError(null);
    const where = lines.length ? destinations : undefined;
    try {
      if (remove) await run(() => source.custody.remove(form.id, where), { success: t('{name} moved to Recovery', { name: label }), rethrow: true });
      else await run(() => source.custody.cancel(form.id, where), { success: t('{document} cancelled', { document: label }), rethrow: true });
      onClose();
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={remove ? t('Delete {name}', { name: label }) : t('Cancel {document}', { document: label })}
      onClose={onClose}
      error={error}
      width={lines.length ? 520 : 440}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{remove ? t('Cancel') : t('Keep document')}</Button>
        <Button variant="danger" onClick={() => void confirm()} loading={busy}>{remove ? t('Delete document') : t('Cancel document')}</Button>
      </>}
    >
      {form.status === 'void' ? null : (
        <p>
          {remove ? `${t('Its items are handled the same way as when the document is cancelled.')} ` : null}
          {lines.length && form.status === 'signed' ? `${t('What its signed copy did is undone first. The document keeps its number and its signed copy.')} ` : null}
          {lines.length ? t('This acknowledgement was made by a transfer between employees. Choose where each item goes.') : cancelEffect(form)}
        </p>
      )}
      {lines.length ? (
        <div className={styles.destinations}>
          {lines.map(({ itemId, previous, canGoBack, destination }) => {
            const item = items.find((it) => it.id === itemId);
            const name = item?.name ?? t('An item');
            return (
              <div key={itemId} className={styles.destination}>
                <span className={styles.pickItem}><span className={styles.pickName}>{name}</span>{item?.serial ? <span className={styles.pickSub}>{item.serial}</span> : null}</span>
                {canGoBack ? (
                  <Select aria-label={t('Where {name} goes', { name })} className={styles.destinationChoice} value={destination ?? ''}
                    onChange={(e) => setChosen((c) => ({ ...c, [itemId]: e.target.value as ReturnDestination }))}
                    options={[{ value: 'stock', label: t('Back to stock') }, { value: 'previous', label: t('Back to {name}', { name: previous.employeeName }) }]} />
                ) : <span>{t('Back to stock')}</span>}
                {canGoBack ? null : <span className={styles.destinationNote}>{previous.employeeId === null
                  ? t('{name} held it before and was deleted, so it can only go back to stock.', { name: previous.employeeName })
                  : t('{name} held it before and is no longer active, so it can only go back to stock.', { name: previous.employeeName })}</span>}
                {tried && !destination ? <span className={styles.rowError} role="alert">{t('Choose where it goes.')}</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {remove ? <p>{t('The document then goes to Settings, Recovery, for 30 days: restored from there, it comes back as a cancelled document. After that it is removed for good.')}</p> : null}
    </Modal>
  );
}
