import { useState, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { Company, CompanyDocument } from '@/data/types';
import { num, t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { Button } from '@/ui/Button';
import { Panel, PanelBody } from '@/ui/blocks';
import { Pill } from '@/ui/Pill';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { UploadIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { DOCUMENT_ACCEPT, fileSize } from '@/lib/document-files';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { filesFromDrop, filesFromInput } from './collect';
import { DOCUMENT_KINDS, planDocuments, type DocumentPlan, type PickedFile } from './match';
import styles from './files.module.css';

interface Outcome { saved: number; failed: Array<{ what: string; reason: string }> }

export function BulkUpload({ companies, existing }: { companies: Company[]; existing: CompanyDocument[] }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [over, setOver] = useState(false);
  const [plan, setPlan] = useState<DocumentPlan<File> | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const take = (files: Array<PickedFile<File>>) => {
    setOutcome(null);
    if (!files.length) { toast.error(t('No file was found in what was chosen.')); return; }
    setPlan(planDocuments(files, companies, existing));
  };

  const onDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (progress) return;
    try { take(await filesFromDrop(e.dataTransfer)); } catch (err) { toast.error(t('The folder could not be read: {error}', { error: errorMessage(err) })); }
  };

  const save = async () => {
    if (!plan) return;
    const failed: Outcome['failed'] = [];
    let saved = 0;
    setProgress({ done: 0, total: plan.placed.length });
    for (const [i, p] of plan.placed.entries()) {
      try {
        await source.companyDocuments.upload(p.companyId, p.kind, p.file);
        saved++;
      } catch (err) {
        failed.push({ what: p.path, reason: errorMessage(err) });
      }
      setProgress({ done: i + 1, total: plan.placed.length });
    }
    await queryClient.invalidateQueries({ queryKey: keys.companyDocuments });
    setProgress(null);
    setPlan(null);
    setOutcome({ saved, failed });
  };

  const cell = (companyId: string, kind: string) => plan?.placed.find((p) => p.companyId === companyId && p.kind === kind);
  const replacing = plan?.placed.filter((p) => p.replaces).length ?? 0;

  return (
    <Panel title={t('Upload all documents at once')}>
      <PanelBody>
        {!plan && !progress ? (
          <div
            className={[styles.drop, over ? styles.over : ''].join(' ')}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => void onDrop(e)}
          >
            <UploadIcon size={22} />
            <p>{tx('{drop}, or choose it.', { drop: <strong>{t('Drop the Company Documents folder here')}</strong> })}</p>
            <p className={styles.hint}>
              {t('The folder each file is in says the document (Commercial Registration, VAT Certificate, National Address); the file name says the company (Afaq.pdf). PDF or images (JPG, PNG, WebP), up to 20 MB each. Nothing is saved before you have seen where each file goes.')}
            </p>
            <div className={styles.dropButtons}>
              <label className={styles.pick}>
                {t('Choose the folder')}
                <input type="file" multiple hidden ref={(el) => { if (el) el.webkitdirectory = true; }} onChange={(e) => { if (e.target.files) take(filesFromInput(e.target.files)); e.target.value = ''; }} />
              </label>
              <label className={styles.pick}>
                {t('Choose files')}
                <input type="file" multiple hidden accept={DOCUMENT_ACCEPT} onChange={(e) => { if (e.target.files) take(filesFromInput(e.target.files)); e.target.value = ''; }} />
              </label>
            </div>
            {outcome ? (
              <div className={outcome.failed.length ? styles.warn : styles.done} role="status">
                {t('{count} saved.', { count: plural(outcome.saved, 'document') })}
                {outcome.failed.length ? <> {t('{count} could not be saved:', { count: plural(outcome.failed.length, 'file') })}<ul>{outcome.failed.map((f) => <li key={f.what}>{f.what}: {f.reason}</li>)}</ul></> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {progress ? (
          <div className={styles.progress} role="status">
            <progress value={progress.done} max={Math.max(progress.total, 1)} aria-label={t('Upload progress')} />
            <p>{t('Saving {done} of {total}. Keep this page open.', { done: progress.done, total: progress.total })}</p>
          </div>
        ) : null}

        {plan && !progress ? (
          <div className={styles.plan}>
            <p>
              {tx(plan.placed.length === 1 ? '{files} goes to its place' : '{files} go to their place', { files: <b>{plural(plan.placed.length, 'file')}</b> })}{replacing ? tx(', {count} of them replacing a document already there', { count: <b>{num(replacing)}</b> }) : null}.
              {plan.notPlaced.length ? <> {tx(plan.notPlaced.length === 1 ? '{count} file did not match and stays out.' : '{count} files did not match and stay out.', { count: <b>{num(plan.notPlaced.length)}</b> })}</> : null}
            </p>
            <TableWrap>
              <Table compact>
                <thead><tr><th>{t('Company')}</th>{DOCUMENT_KINDS.map((k) => <th key={k.kind}>{t(k.label)}</th>)}</tr></thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.id}>
                      <td className={tableStyles.primary}><span className={styles.company}><span className={styles.swatch} style={{ background: c.color }} />{c.name}</span></td>
                      {DOCUMENT_KINDS.map(({ kind }) => {
                        const p = cell(c.id, kind);
                        return (
                          <td key={kind}>
                            {p ? <><span className={styles.planFile} title={p.path}>{p.file.name}</span><span className={tableStyles.sub}>{fileSize(p.file.size)}</span>{p.replaces ? <Pill tone="warn">{t('Replaces the current one')}</Pill> : null}</>
                              : <span className="muted">{t('Nothing for it')}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            {plan.notPlaced.length ? (
              <div className={styles.warn}>
                <b>{t('Did not match')}</b>
                <ul>{plan.notPlaced.map((n) => <li key={n.path}><span className={styles.path}>{n.path}</span>: {n.reason}</li>)}</ul>
              </div>
            ) : null}
            <div className={styles.planActions}>
              <Button variant="ghost" onClick={() => setPlan(null)}>{t('Cancel')}</Button>
              <Button variant="primary" onClick={() => void save()} disabled={!plan.placed.length}>{t('Save {count}', { count: plural(plan.placed.length, 'document') })}</Button>
            </div>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

