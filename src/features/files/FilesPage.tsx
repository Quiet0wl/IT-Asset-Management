import { useQueryClient } from '@tanstack/react-query';
import { useCompany } from '@/app/providers/CompanyProvider';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { useCompanyDocuments, useItDocuments } from '@/data/hooks';
import { keys } from '@/data/keys';
import type { Company, CompanyDocument, ItDocumentKind } from '@/data/types';
import { num, t } from '@/i18n/translate';
import { ErrorBlock, Loading, PageHeader, Panel } from '@/ui/blocks';
import { useToast } from '@/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { BulkUpload } from './BulkUpload';
import { FileRow } from './FileRow';
import { DOCUMENT_KINDS, KIND_LABEL } from './match';
import styles from './files.module.css';

const IT_FILES: ReadonlyArray<{ kind: ItDocumentKind; label: string }> = [
  { kind: 'it_policy', label: 'IT policy' },
  { kind: 'it_sla', label: 'IT SLA' },
];

export function FilesPage() {
  const { canSee } = useSession();
  return (
    <>
      <PageHeader title={t('Files')} />
      <div className={styles.page}>
        {canSee('files.it') ? <ItFiles /> : null}
        {canSee('files.company') ? <CompanyFiles /> : null}
      </div>
    </>
  );
}

function ItFiles() {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canEdit } = useSession();
  const documents = useItDocuments(true);

  return (
    <Panel title={t('IT department')} className={styles.itPanel}>
      {documents.isPending ? <Loading /> : documents.error ? <ErrorBlock message={errorMessage(documents.error)} onRetry={() => void documents.refetch()} /> : (
        <ul className={styles.itFiles}>
          {IT_FILES.map(({ kind, label }) => {
            const file = documents.data.find((d) => d.kind === kind);
            return (
              <FileRow
                key={kind}
                label={t(label)}
                downloadName={label}
                file={file}
                editable={canEdit('files.it')}
                upload={async (picked) => {
                  await source.itDocuments.upload(kind, picked);
                  await queryClient.invalidateQueries({ queryKey: keys.itDocuments });
                  toast.show(t('{document} saved', { document: t(label) }));
                }}
                url={() => source.itDocuments.fileUrl(file!)}
                download={() => source.itDocuments.download(file!)}
                replaceTitle={t('Replace the {document}', { document: t(label) })}
              />
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function CompanyFiles() {
  const { companies } = useCompany();
  const { canEdit } = useSession();
  const documents = useCompanyDocuments(true);

  return (
    <section className={styles.companies} aria-labelledby="company-files">
      <h2 id="company-files" className={styles.sectionTitle}>{t('Company files')}</h2>
      {canEdit('files.company') ? <BulkUpload companies={companies} existing={documents.data ?? []} /> : null}
      {documents.isPending ? <Loading /> : documents.error ? <ErrorBlock message={errorMessage(documents.error)} onRetry={() => void documents.refetch()} /> : (
        <div className={styles.grid}>
          {companies.map((company) => <CompanySection key={company.id} company={company} documents={documents.data.filter((d) => d.companyId === company.id)} />)}
        </div>
      )}
    </section>
  );
}

function CompanySection({ company, documents }: { company: Company; documents: CompanyDocument[] }) {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canEdit } = useSession();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.companyDocuments });

  return (
    <Panel
      title={<span className={styles.company}><span className={styles.swatch} style={{ background: company.color }} />{company.name}</span>}
      actions={<span className={styles.count}>{t('{count} of {total}', { count: num(documents.length), total: num(DOCUMENT_KINDS.length) })}</span>}
    >
      <ul className={styles.documents}>
        {DOCUMENT_KINDS.map(({ kind }) => {
          const document = documents.find((d) => d.kind === kind);
          const label = t(KIND_LABEL[kind]);
          return (
            <FileRow
              key={kind}
              label={label}
              downloadName={`${company.name} ${KIND_LABEL[kind]}`}
              file={document}
              editable={canEdit('files.company')}
              upload={async (picked) => {
                await source.companyDocuments.upload(company.id, kind, picked);
                await refresh();
                toast.show(t('{document} of {company} saved', { document: label, company: company.name }));
              }}
              url={() => source.companyDocuments.fileUrl(document!)}
              download={() => source.companyDocuments.download(document!)}
              replaceTitle={t('Replace the {document} of {company}', { document: label, company: company.name })}
              remove={{
                title: t('Delete the {document} of {company}', { document: label, company: company.name }),
                message: t('{name} goes to Recovery: it stays there for 30 days and can be restored; after that it is removed for good.', { name: document?.fileName ?? t('The file') }),
                run: async () => {
                  await source.companyDocuments.remove(company.id, kind);
                  await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: keys.trash })]);
                  toast.show(t('{document} of {company} moved to Recovery', { document: label, company: company.name }));
                },
              }}
            />
          );
        })}
      </ul>
    </Panel>
  );
}
