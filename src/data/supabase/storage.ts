import { DOCX_TYPE } from '@/lib/download';
import { supabase, unwrap } from './client';

export { DOCX_TYPE };

export const CUSTODY_BUCKET = 'custody';
export const BRANDING_BUCKET = 'branding';
export const PDF_TYPE = 'application/pdf';

export function fileExtension(file: { name: string; type: string }): string {
  const fromName = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() : '';
  if (fromName) return fromName;
  if (file.type === PDF_TYPE) return 'pdf';
  if (file.type === DOCX_TYPE) return 'docx';
  return file.type.split('/').pop() ?? 'bin';
}

export async function uploadFile(bucket: string, path: string, body: Blob, contentType: string, upsert = false): Promise<string> {
  const result = await supabase.storage.from(bucket).upload(path, body, { contentType, upsert });
  return unwrap(result).path;
}

export async function removeFile(bucket: string, path: string): Promise<void> {
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw new Error(error.message);
}

export async function signedUrl(bucket: string, path: string, seconds = 120): Promise<string> {
  return unwrap(await supabase.storage.from(bucket).createSignedUrl(path, seconds)).signedUrl;
}

export async function downloadFile(bucket: string, path: string): Promise<Blob> {
  return unwrap(await supabase.storage.from(bucket).download(path));
}
