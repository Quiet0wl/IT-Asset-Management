import type { CompanyDocumentsApi } from '../source';
import { documentExtension, documentFileProblem, documentFileType } from '@/lib/document-files';
import { ensure, supabase, unwrap } from './client';
import { toCompanyDocument, type CompanyDocumentRow } from './rows';
import { downloadFile, removeFile, signedUrl, uploadFile } from './storage';

export const COMPANY_DOCUMENTS_BUCKET = 'company-documents';

export const companyDocuments: CompanyDocumentsApi = {
  async list() {
    return unwrap(await supabase.from('company_documents').select('*').returns<CompanyDocumentRow[]>()).map(toCompanyDocument);
  },
  async upload(companyId, kind, file) {
    const problem = documentFileProblem(file);
    if (problem) throw new Error(`${file.name}: ${problem}.`);
    const contentType = documentFileType(file.name)!;
    const { data: before, error: readError } = await supabase.from('company_documents').select('file_path').eq('company_id', companyId).eq('kind', kind).maybeSingle<{ file_path: string }>();
    if (readError) throw new Error(readError.message);
    const path = `${companyId}/${kind}-${Date.now()}.${documentExtension(file.name)}`;
    await uploadFile(COMPANY_DOCUMENTS_BUCKET, path, file, contentType);
    try {
      const row = unwrap(await supabase.from('company_documents')
        .upsert({ company_id: companyId, kind, file_path: path, file_name: file.name, content_type: contentType, size_bytes: file.size, uploaded_at: new Date().toISOString() })
        .select('*').single<CompanyDocumentRow>());
      if (before?.file_path && before.file_path !== path) await removeFile(COMPANY_DOCUMENTS_BUCKET, before.file_path).catch(() => undefined);
      return toCompanyDocument(row);
    } catch (err) {
      await removeFile(COMPANY_DOCUMENTS_BUCKET, path).catch(() => undefined);
      throw err;
    }
  },
  async remove(companyId, kind) {
    ensure(await supabase.rpc('trash_company_document', { p_company_id: companyId, p_kind: kind }));
  },
  fileUrl: (document) => signedUrl(COMPANY_DOCUMENTS_BUCKET, document.filePath),
  download: (document) => downloadFile(COMPANY_DOCUMENTS_BUCKET, document.filePath),
};
