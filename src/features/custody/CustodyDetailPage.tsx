import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useActiveCompany, useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useCompanyLists, useCustodyForm, useDocumentItems, useEmployee, useOldNumbers } from '@/data/hooks';
import { useAction } from '@/data/useAction';
import type { CustodyForm, CustodyItem } from '@/data/types';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Menu } from '@/ui/Menu';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { ItemStatusPill, Pill } from '@/ui/Pill';
import { DefinitionList, EmptyState, ErrorBlock, Loading, PageHeader, Panel, PanelBody } from '@/ui/blocks';
import { DownloadIcon, ExternalIcon, FileIcon, MoreIcon, UploadIcon, WarningIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { formatDate } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { holderMap, holderNames, isAcknowledgementKind, isCompanyTransfer, isImportedDocument, isPendingDocument, isTransferAcknowledgement } from '@/lib/derive';
import { downloadBlob, safeFilename } from '@/lib/download';
import { ACK_CONDITION_LABEL, DOCUMENT_KIND_LABEL, documentLabel, humanize, LINE_STATUS_LABEL, LINK_SOURCE_LABEL, originLabel } from '@/lib/format';
import { isArabic } from '@/i18n/language';
import { t } from '@/i18n/translate';
import { BilingualText } from '@/ui/BilingualText';
import { tx } from '@/i18n/tx';
import { useGenerateDocument } from './generate/useGenerateCustody';
import type { DocumentLineInput } from './generate/document-data';
import { DocumentStatus } from './DocumentStatus';
import { CancelDocumentDialog } from './CancelDocumentDialog';
import { signedLock } from './effects';
import { UploadSignedDialog } from './UploadSignedDialog';
import { RecordActivity } from '@/features/activity/RecordActivity';
import styles from './custody.module.css';

type Dialog = 'signed' | 'replace' | 'unsign' | 'cancel' | 'delete' | 'checked' | 'generate' | null;

export function CustodyDetailPage() {
  const { id = '' } = useParams();
  const company = useActiveCompany();
  const { companies, followCompany } = useCompany();
  const { canSee, canEdit, isOwner } = useSession();
  const editsDocuments = canEdit('acknowledgements', 'employee.documents', 'item.documents');
  const source = useDataSource();
  const navigate = useNavigate();
  const toast = useToast();
  const lists = useCompanyLists(company.id);
  const generate = useGenerateDocument();
  const oldNumbers = useOldNumbers(isOwner);
  const { run, busy } = useAction();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [wordBusy, setWordBusy] = useState(false);

  const listed = lists.custody.find((f) => f.id === id);
  const lookup = useCustodyForm(id, !lists.isPending && !listed);
  const elsewhere = listed ? null : lookup.data?.companyId ?? null;
  useEffect(() => { if (elsewhere) followCompany(elsewhere); }, [elsewhere, followCompany]);
  const form = listed;
  const origin = useCompanyLists(form?.fromCompanyId ?? company.id);
  const employeeQuery = useEmployee(form?.employeeId ?? null);
  const employee = lists.employees.find((e) => e.id === form?.employeeId) ?? employeeQuery.data ?? null;
  const links = useMemo(() => lists.custodyItems.filter((c) => c.custodyFormId === id), [lists.custodyItems, id]);
  const onDocument = useDocumentItems(id);
  const itemById = useMemo(() => new Map([...origin.items, ...lists.items, ...(onDocument.data ?? [])].map((it) => [it.id, it])), [origin.items, lists.items, onDocument.data]);
  const heldBy = useMemo(() => holderNames([...origin.assignments, ...lists.assignments]), [origin.assignments, lists.assignments]);
  const holders = useMemo(() => holderMap([...origin.assignments, ...lists.assignments], [...origin.employees, ...lists.employees]), [origin.assignments, origin.employees, lists.assignments, lists.employees]);
  const numberOf = useMemo(() => { const m = new Map(lists.custody.map((f) => [f.id, f.number])); return (fid: string) => m.get(fid); }, [lists.custody]);
  const lines: DocumentLineInput[] = links.flatMap((l) => { const item = itemById.get(l.itemId); return item ? [{ item, condition: l.condition }] : []; });

  if (lists.isPending || origin.isPending || onDocument.isPending || (!listed && lookup.isPending) || elsewhere || (form?.employeeId && employeeQuery.isPending)) return <Loading />;
  if (lists.error) return <ErrorBlock message={lists.error} onRetry={lists.refetch} />;
  if (onDocument.error) return <ErrorBlock message={errorMessage(onDocument.error)} onRetry={() => void onDocument.refetch()} />;
  if (!form) return <EmptyState title={t('Document not found')}><Link to="/acknowledgements">{t('Back to acknowledgements')}</Link></EmptyState>;

  const linked = form.linkedFormId ? lists.custody.find((f) => f.id === form.linkedFormId) : undefined;
  const fromCompany = form.fromCompanyId ? companies.find((c) => c.id === form.fromCompanyId) : undefined;
  const pending = isPendingDocument(form);
  const imported = isImportedDocument(form);
  const kindLabel = t(DOCUMENT_KIND_LABEL[form.kind]);
  const label = documentLabel(form);
  const signBlocker = isTransferAcknowledgement(form) && linked && linked.status !== 'signed' ? t('Upload the signed return form first.')
    : !employee ? t('The employee no longer exists.') : undefined;

  const openFile = async (path: string) => {
    const win = window.open('about:blank', '_blank');
    try {
      const url = await source.custody.fileUrl(path);
      if (win) win.location.href = url; else window.location.assign(url);
    } catch (err) {
      win?.close();
      toast.error(errorMessage(err));
    }
  };
  const downloadFile = async (path: string, name: string) => {
    try {
      downloadBlob(await source.custody.download(path), safeFilename(name));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const regenerate = async () => { if (employee) await run(() => generate.pdf(form, employee, lines), { success: t('{document} made and downloaded', { document: label }), rethrow: true }); };
  const downloadWord = async () => {
    if (!employee) return;
    setWordBusy(true);
    try {
      await generate.word(form, employee, lines);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWordBusy(false);
    }
  };

  const lock = signedLock(form);
  const generatedExt = form.generatedPath?.split('.').pop() ?? 'pdf';
  const fileStem = form.number === 'N/A' ? form.issuedOn : form.number;
  const signedExt = form.signedPath?.split('.').pop() ?? 'pdf';
  const oldNumber = isOwner ? oldNumbers.data?.[form.id] : undefined;
  const employeeLink = form.employeeId ? <Link to={`/employees/${form.employeeId}`}>{form.employeeName}</Link> : <>{t('{name} (employee deleted)', { name: form.employeeName })}</>;

  return (
    <>
      <PageHeader
        crumb={{ to: '/acknowledgements', label: t('Acknowledgements') }}
        title={<span className={styles.headRow}>{label}<DocumentStatus form={form} lines={lists.custodyItems} numberOf={numberOf} /></span>}
        actions={editsDocuments ? <>
          {form.status !== 'void' && form.origin === 'generated' && employee ? <>
            <Button icon={<DownloadIcon size={16} />} onClick={() => setDialog('generate')} loading={busy}>{form.generatedPath ? t('Regenerate PDF') : t('Generate PDF')}</Button>
            <Button variant="ghost" onClick={() => void downloadWord()} loading={wordBusy}>{t('Download as Word')}</Button>
          </> : null}
          {pending ? <Button variant="primary" icon={<UploadIcon size={16} />} onClick={() => setDialog('signed')} disabled={Boolean(signBlocker)} title={signBlocker}>{t('Upload signed copy')}</Button> : null}
          {form.status !== 'void' && form.needsReview ? <Button variant="accent" onClick={() => setDialog('checked')}>{t('Mark as checked')}</Button> : null}
          <Menu
            trigger={(props) => <Button icon={<MoreIcon size={16} />} aria-label={t('More actions')} {...props} />}
            items={[
              ...(form.status === 'void' ? [] : [{ label: t('Cancel document'), onSelect: () => setDialog('cancel'), danger: true, disabled: Boolean(lock), title: lock ?? undefined }]),
              { label: t('Delete document'), onSelect: () => setDialog('delete'), danger: true, disabled: Boolean(lock), title: lock ?? t('It is cancelled the same way, then goes to Recovery for 30 days.') },
            ]}
          />
        </> : null}
      />

      {form.needsReview ? (
        <div className={styles.reviewBanner}><WarningIcon size={18} />{form.intake?.error ? t('The uploaded document could not be read: {error}', { error: form.intake.error }) : t('No serial number could be read from the uploaded document.')} {t('Check the items below against the file, then press Mark as checked.')}</div>
      ) : null}

      <div className={styles.detail}>
        <div className={styles.pair}>
          <Panel title={t('Files')}>
            <PanelBody>
              <div className={styles.files}>
                {form.generatedPath ? (
                  <div className={styles.file}><FileIcon /><div className={styles.fileText}>{t('Generated {kind}', { kind: kindLabel.toLowerCase() })}<small>{t('Unsigned, {format}', { format: generatedExt.toUpperCase() })}</small></div>
                    <div className={styles.fileActions}><Button size="sm" icon={<DownloadIcon size={14} />} onClick={() => void downloadFile(form.generatedPath!, `${fileStem} ${form.employeeName}.${generatedExt}`)}>{t('Download')}</Button></div></div>
                ) : form.origin === 'generated' ? <p className="muted">{t('Not generated yet.')}</p> : null}
                {form.signedPath ? (
                  <div className={styles.file}><FileIcon /><div className={styles.fileText}>{t('Signed copy')}<small>{t('Signed {date}, {format}', { date: formatDate(form.signedOn), format: signedExt.toUpperCase() })}</small></div>
                    <div className={styles.fileActions}><Button size="sm" icon={<ExternalIcon size={14} />} onClick={() => void openFile(form.signedPath!)}>{t('Open')}</Button><Button size="sm" icon={<DownloadIcon size={14} />} onClick={() => void downloadFile(form.signedPath!, `${fileStem} ${form.employeeName} signed.${signedExt}`)}>{t('Download')}</Button>
                      {editsDocuments && form.status === 'signed' ? <><Button size="sm" onClick={() => setDialog('replace')}>{t('Replace')}</Button><Button size="sm" variant="danger" onClick={() => setDialog('unsign')} disabled={Boolean(lock)} title={lock ?? undefined}>{t('Remove')}</Button></> : null}</div></div>
                ) : null}
                {form.status === 'void' ? <p className="muted">{t('This document is cancelled.')}</p>
                  : form.signedPath ? null : <p className="muted">{t('No signed copy yet. Signing happens outside the system; upload the signed file when it comes back.')}</p>}
              </div>
            </PanelBody>
          </Panel>
          <Panel title={t('Details')}>
            <PanelBody>
              <DefinitionList>
                <dt>{t('Number')}</dt><dd>{form.number}</dd>
                {oldNumber ? <><dt>{t('Old number')}</dt><dd>{oldNumber}</dd></> : null}
                {editsDocuments && form.cancelledNumber ? <><dt>{t('Number before it was cancelled')}</dt><dd>{form.cancelledNumber}</dd></> : null}
                <dt>{t('Kind')}</dt><dd>{kindLabel}</dd>
                <dt>{t('Employee')}</dt><dd>{employeeLink}{employee?.position ? <>{isArabic() ? '، ' : ', '}<BilingualText text={employee.position} arabic={employee.positionAr} /></> : null}</dd>
                <dt>{t('Issued')}</dt><dd>{formatDate(form.issuedOn)}</dd>
                <dt>{t('Status')}</dt><dd><DocumentStatus form={form} lines={lists.custodyItems} numberOf={numberOf} /></dd>
                {form.signedOn ? <><dt>{t('Signed')}</dt><dd>{formatDate(form.signedOn)}</dd></> : null}
                {linked ? <><dt>{t('Linked to')}</dt><dd><Link to={`/acknowledgements/${linked.id}`}>{linked.number}</Link> {t('({kind} for {name})', { kind: t(DOCUMENT_KIND_LABEL[linked.kind]).toLowerCase(), name: linked.employeeName })}</dd></> : null}
                {isCompanyTransfer(form) ? <><dt>{t('From company')}</dt><dd>{fromCompany?.name ?? t('Unknown')}</dd></> : null}
                {form.supersededByFormId ? <><dt>{t('Superseded by')}</dt><dd><Link to={`/acknowledgements/${form.supersededByFormId}`}>{numberOf(form.supersededByFormId) ?? t('a company transfer')}</Link></dd></> : null}
                <dt>{t('Made by')}</dt><dd>{t(originLabel(form))}</dd>
                <dt>{t('Created')}</dt><dd>{formatDate(form.createdAt)}</dd>
                <dt>{t('Notes')}</dt><dd>{form.notes || <span className="muted">{t('None')}</span>}</dd>
              </DefinitionList>
            </PanelBody>
          </Panel>
          {form.intake ? (
            <Panel title={t('What was read from the document')}>
              <PanelBody>
                <dl className={styles.fieldsRead}>
                  <dt>{t('File')}</dt><dd>{form.intake.fileName}</dd>
                  <dt>{t('Method')}</dt><dd>{form.intake.method === 'failed' ? t('Could not be read') : form.intake.method === 'ocr' ? t('Text recognition') : form.intake.method === 'docx' ? t('Word document text') : t('PDF text layer')}</dd>
                  <dt>{t('Serials')}</dt><dd className="mono-serial">{form.intake.serialsFound.length ? form.intake.serialsFound.join(', ') : <span className="muted">{t('None found')}</span>}</dd>
                  {Object.entries(form.intake.fields).map(([k, v]) => <span key={k} style={{ display: 'contents' }}><dt>{t(humanize(k))}</dt><dd>{v}</dd></span>)}
                </dl>
              </PanelBody>
            </Panel>
          ) : null}
        </div>
        <div className={styles.stack}>
          <Panel title={t('Items on this {kind} ({count})', { kind: kindLabel.toLowerCase(), count: lines.length })}>
            {!lines.length ? <EmptyState title={t('No items linked')}>{form.needsReview ? t('Hand the items over from the employee\'s page, then mark this one as checked.') : null}</EmptyState> : (
              <TableWrap>
                <Table compact>
                  <thead><tr><th>{t('Item')}</th><th>{t('Serial')}</th><th>{t('Condition on paper')}</th><th>{t('State now')}</th><th>{t('Holder now')}</th><th>{t('On this document')}</th>{imported ? null : <th className={tableStyles.hideSm}>{t('How it was linked')}</th>}</tr></thead>
                  <tbody>{lines.map(({ item: it, condition }) => {
                    const link = links.find((l) => l.itemId === it.id);
                    const holder = holders.get(it.id);
                    return (
                      <tr key={it.id} className={tableStyles.clickable} onClick={() => navigate(`/items/${it.id}`)}>
                        <td><Link to={`/items/${it.id}`} className={tableStyles.primaryLink} onClick={(e) => e.stopPropagation()}>{it.name}</Link><span className={tableStyles.sub}>{[it.brand, it.model].filter(Boolean).join(' ')}</span></td>
                        <td className="mono-serial">{it.serial ?? <span className="muted">{t('None')}</span>}</td>
                        <td>{t(ACK_CONDITION_LABEL[condition])}</td>
                        <td><ItemStatusPill status={it.status} /></td>
                        <td>{holder ? <Link to={`/employees/${holder.id}`} onClick={(e) => e.stopPropagation()}>{holder.name}</Link> : heldBy.get(it.id) ?? <span className="muted">{t('In stock')}</span>}</td>
                        <td>{link ? lineStatus(form, link, numberOf) : null}</td>
                        {imported ? null : <td className={tableStyles.hideSm}>{link ? <Pill tone={link.linkSource === 'manual' ? 'neutral' : 'accent'}>{t(LINK_SOURCE_LABEL[link.linkSource])}</Pill> : null}</td>}
                      </tr>
                    );
                  })}</tbody>
                </Table>
              </TableWrap>
            )}
          </Panel>
          {canSee('activity') ? <RecordActivity filter={{ entityType: 'custody_form', entityId: id }} /> : null}
        </div>
      </div>

      {dialog === 'signed' ? <UploadSignedDialog form={form} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog open={dialog === 'checked'} title={t('Mark {document} as checked', { document: label })} message={t('The items on it were compared with the uploaded file. The To check mark is removed.')} confirmLabel={t('Mark as checked')}
        onConfirm={async () => { await run(() => source.custody.resolveReview(form.id), { success: t('Marked as checked'), rethrow: true }); }} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'generate'} title={form.generatedPath ? t('Regenerate the PDF of {document}', { document: label }) : t('Generate the PDF of {document}', { document: label })}
        message={form.generatedPath ? t('A new PDF is made from the document as it is now. It replaces the one kept with the document, and it is downloaded.') : t('The PDF is made, kept with the document and downloaded.')}
        confirmLabel={form.generatedPath ? t('Regenerate PDF') : t('Generate PDF')} onConfirm={regenerate} onClose={() => setDialog(null)} />
      {dialog === 'replace' ? <UploadSignedDialog form={form} replace onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog open={dialog === 'unsign'} title={t('Remove the signed copy of {document}', { document: label })} confirmLabel={t('Remove signed copy')} danger
        message={t('The signed file is removed. The document waits for a signed copy again, and its items go back to the state they had before the signed copy was uploaded.')}
        onConfirm={async () => { await run(() => source.custody.removeSigned(form.id), { success: t('Signed copy of {document} removed', { document: label }), rethrow: true }); }} onClose={() => setDialog(null)} />
      {dialog === 'cancel' || dialog === 'delete' ? (
        <CancelDocumentDialog form={form} remove={dialog === 'delete'} assignments={lists.assignments} items={[...itemById.values()]} employees={lists.employees}
          onClose={() => setDialog(null)} onDone={dialog === 'delete' ? () => navigate('/acknowledgements') : undefined} />
      ) : null}
    </>
  );
}

function lineStatus(form: CustodyForm, link: CustodyItem, numberOf: (id: string) => string | undefined) {
  if (link.lineStatus === 'waiting') return <Pill tone="warn">{t(LINE_STATUS_LABEL.waiting)}</Pill>;
  if (link.lineStatus === 'live') return <Pill tone={form.status === 'signed' ? 'ok' : 'warn'}>{isAcknowledgementKind(form.kind) ? t(LINE_STATUS_LABEL.live) : t('Pending')}</Pill>;
  const by = link.releasedByFormId && link.releasedByFormId !== form.id ? numberOf(link.releasedByFormId) : undefined;
  return <span>{form.status === 'void' ? t('Cancelled') : t(LINE_STATUS_LABEL.released)}{link.releasedOn ? ` ${formatDate(link.releasedOn)}` : ''}{by ? <> {tx('through {document}', { document: <Link to={`/acknowledgements/${link.releasedByFormId}`} onClick={(e) => e.stopPropagation()}>{by}</Link> })}</> : null}</span>;
}
