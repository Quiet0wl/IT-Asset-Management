import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useActiveCompany, useCompany } from '@/app/providers/CompanyProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useInvalidateCompany } from '@/data/hooks';
import { keys } from '@/data/keys';
import { Modal } from '@/ui/Modal';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Select } from '@/ui/Select';
import { downloadBlob, safeFilename } from '@/lib/download';
import { today } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { t } from '@/i18n/translate';
import { awaitsSignature, generatePendingLegacy, zipFiles, type BulkFailure, type BulkProgress } from './bulk-legacy';
import { useGenerateDocument } from './generate/useGenerateCustody';
import styles from './custody.module.css';

type Scope = 'company' | 'all';

export function BulkLegacyDialog({ onClose }: { onClose: () => void }) {
  const company = useActiveCompany();
  const { companies, all } = useCompany();
  const source = useDataSource();
  const generate = useGenerateDocument();
  const invalidate = useInvalidateCompany();
  const [scope, setScope] = useState<Scope>(all ? 'all' : 'company');
  const [progress, setProgress] = useState<BulkProgress | null>(null);
  const [done, setDone] = useState<{ generated: number; failures: BulkFailure[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lists = useQueries({ queries: companies.map((c) => ({ queryKey: keys.custody(c.id), queryFn: () => source.custody.list(c.id) })) });
  const waiting = new Map(companies.map((c, i) => [c.id, (lists[i]?.data ?? []).filter(awaitsSignature).length]));
  const counting = lists.some((q) => q.isPending);
  const failedCount = lists.find((q) => q.error);
  const inCompany = waiting.get(company.id) ?? 0;
  const inAll = [...waiting.values()].reduce((sum, n) => sum + n, 0);
  const count = scope === 'company' ? inCompany : inAll;
  const running = progress !== null && done === null;

  const start = async () => {
    setError(null);
    const ids = scope === 'company' ? [company.id] : companies.filter((c) => (waiting.get(c.id) ?? 0) > 0).map((c) => c.id);
    try {
      const result = await generatePendingLegacy(ids, source, generate.file, setProgress);
      if (result.files.length) {
        const name = `Unsigned acknowledgements ${scope === 'company' ? company.name : 'all companies'} ${today()}.zip`;
        downloadBlob(await zipFiles(result.files), safeFilename(name));
      }
      await invalidate();
      setDone({ generated: result.files.length, failures: result.failures });
    } catch (err) {
      setProgress(null);
      setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      title={t('Old forms awaiting signature')}
      subtitle={t('Generates the PDF of each one and downloads them all as one zip. Every document becomes generated, the same as generating it from its own page.')}
      onClose={running ? () => undefined : onClose}
      error={error ?? (failedCount?.error ? errorMessage(failedCount.error) : null)}
      width={520}
      footer={done
        ? <Button variant="primary" onClick={onClose}>{t('Close')}</Button>
        : <><Button variant="ghost" onClick={onClose} disabled={running}>{t('Cancel')}</Button><Button variant="primary" onClick={() => void start()} loading={running} disabled={counting || !count}>{t('Generate {pdfs}', { pdfs: plural(count, 'PDF') })}</Button></>}
    >
      {done ? (
        <>
          <p>{done.generated ? t('{pdfs} generated and downloaded as one zip.', { pdfs: plural(done.generated, 'PDF') }) : t('No PDF was generated.')}</p>
          {done.failures.length ? (
            <div className={styles.bulkFailures} role="alert">
              <p><b>{t('{documents} could not be generated:', { documents: plural(done.failures.length, 'document') })}</b></p>
              <ul>{done.failures.map((f) => <li key={f.document}><b>{f.document}</b>: {f.reason}</li>)}</ul>
            </div>
          ) : null}
        </>
      ) : running && progress ? (
        <>
          <progress className={styles.bulkProgress} value={progress.done} max={Math.max(progress.total, 1)} aria-label={t('Generation progress')} />
          <p className="muted">{t('{done} of {total}: {label}. Keep this window open.', { done: progress.done, total: progress.total, label: progress.label })}</p>
        </>
      ) : (
        <Field label={t('Companies')}>{(id) => (
          <Select id={id} value={scope} onChange={(e) => setScope(e.target.value as Scope)} options={[
            { value: 'company', label: `${company.name}: ${counting ? t('counting…') : plural(inCompany, 'document')}` },
            { value: 'all', label: `${t('All companies')}: ${counting ? t('counting…') : plural(inAll, 'document')}` },
          ]} />
        )}</Field>
      )}
    </Modal>
  );
}
