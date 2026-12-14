import type { CompanyDocumentsApi, ItDocumentsApi } from '@/data/source';
import type { ItDocument } from '@/data/types';
import { documentExtension, documentFileProblem, documentFileType } from '@/lib/document-files';
import { nowIso, uid, type MemoryStore } from './store';

export function companyDocumentsApi(store: MemoryStore): CompanyDocumentsApi {
  const find = (companyId: string, kind: string) => store.companyDocuments.find((d) => d.companyId === companyId && d.kind === kind);
  const fileOf = (path: string): Blob => {
    const blob = store.files.get(path);
    if (!blob) throw new Error('The file was not found.');
    return blob;
  };

  return {
    async list() {
      return store.sees('files.company') ? [...store.companyDocuments] : [];
    },
    async upload(companyId, kind, file) {
      store.requireEdit('files.company');
      store.company(companyId);
      const problem = documentFileProblem(file);
      if (problem) throw new Error(`${file.name}: ${problem}.`);
      const before = find(companyId, kind);
      const document = {
        companyId, kind, filePath: `${companyId}/${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${documentExtension(file.name)}`,
        fileName: file.name, contentType: documentFileType(file.name)!, sizeBytes: file.size, uploadedAt: nowIso(),
      };
      store.files.set(document.filePath, file);
      if (before) store.files.delete(before.filePath);
      store.companyDocuments = [...store.companyDocuments.filter((d) => d !== before), document];
      return document;
    },
    async remove(companyId, kind) {
      store.requireEdit('files.company');
      const document = find(companyId, kind);
      if (!document) throw new Error('The document was not found. Reload the page.');
      store.companyDocuments = store.companyDocuments.filter((d) => d !== document);
      store.trash.unshift({ kind: 'company_document', id: uid(), label: document.kind, detail: document.fileName, companyId, deletedAt: nowIso(), record: document });
      store.log({ action: 'trashed', entityType: 'company_document', entityId: companyId, entityLabel: document.kind, companyId, details: { file: document.fileName } });
    },
    async fileUrl(document) {
      if (!store.sees('files.company')) throw new Error('The file was not found.');
      return URL.createObjectURL(fileOf(document.filePath));
    },
    async download(document) {
      if (!store.sees('files.company')) throw new Error('The file was not found.');
      return fileOf(document.filePath);
    },
  };
}

export function itDocumentsApi(store: MemoryStore): ItDocumentsApi {
  const fileOf = (document: ItDocument): Blob => {
    const blob = store.sees('files.it') ? store.files.get(document.filePath) : undefined;
    if (!blob) throw new Error('The file was not found.');
    return blob;
  };
  return {
    async list() {
      return store.sees('files.it') ? [...store.itDocuments] : [];
    },
    async upload(kind, file) {
      store.requireEdit('files.it');
      const problem = documentFileProblem(file);
      if (problem) throw new Error(`${file.name}: ${problem}.`);
      const before = store.itDocuments.find((d) => d.kind === kind);
      const document: ItDocument = {
        kind, filePath: `it/${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${documentExtension(file.name)}`,
        fileName: file.name, contentType: documentFileType(file.name)!, sizeBytes: file.size, uploadedAt: nowIso(),
      };
      store.files.set(document.filePath, file);
      if (before) store.files.delete(before.filePath);
      store.itDocuments = [...store.itDocuments.filter((d) => d !== before), document];
      return document;
    },
    async fileUrl(document) { return URL.createObjectURL(fileOf(document)); },
    async download(document) { return fileOf(document); },
  };
}
