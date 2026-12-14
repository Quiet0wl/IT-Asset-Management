import type { ItDocumentsApi } from '../source';
import { documentExtension, documentFileProblem, documentFileType } from '@/lib/document-files';
import { supabase, unwrap } from './client';
import { COMPANY_DOCUMENTS_BUCKET } from './company-documents';
import { toItDocument, type ItDocumentRow } from './rows';
import { downloadFile, removeFile, signedUrl, uploadFile } from './storage';

export const itDocuments: ItDocumentsApi = {
  async list() {
    return unwrap(await supabase.from('it_documents').select('*').returns<ItDocumentRow[]>()).map(toItDocument);
  },
  async upload(kind, file) {
    const problem = documentFileProblem(file);
    if (problem) throw new Error(`${file.name}: ${problem}.`);
    const contentType = documentFileType(file.name)!;
    const { data: before, error: readError } = await supabase.from('it_documents').select('file_path').eq('kind', kind).maybeSingle<{ file_path: string }>();
    if (readError) throw new Error(readError.message);
    const path = `it/${kind}-${Date.now()}.${documentExtension(file.name)}`;
    await uploadFile(COMPANY_DOCUMENTS_BUCKET, path, file, contentType);
    try {
      const row = unwrap(await supabase.from('it_documents')
        .upsert({ kind, file_path: path, file_name: file.name, content_type: contentType, size_bytes: file.size, uploaded_at: new Date().toISOString() })
        .select('*').single<ItDocumentRow>());
      if (before?.file_path && before.file_path !== path) await removeFile(COMPANY_DOCUMENTS_BUCKET, before.file_path).catch(() => undefined);
      return toItDocument(row);
    } catch (err) {
      await removeFile(COMPANY_DOCUMENTS_BUCKET, path).catch(() => undefined);
      throw err;
    }
  },
  fileUrl: (document) => signedUrl(COMPANY_DOCUMENTS_BUCKET, document.filePath),
  download: (document) => downloadFile(COMPANY_DOCUMENTS_BUCKET, document.filePath),
};
