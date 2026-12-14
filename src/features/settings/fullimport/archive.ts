import { t } from '@/i18n/translate';

export interface Archive {
  entries: string[];
  read(entry: string): Blob | null;
}

export async function openArchive(file: File): Promise<Archive> {
  const { default: PizZip } = await import('pizzip');
  let zip: InstanceType<typeof PizZip>;
  try {
    zip = new PizZip(await file.arrayBuffer());
  } catch {
    throw new Error(t('The second file is not a valid .zip archive.'));
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name);
  return {
    entries,
    read(entry) {
      try {
        const data = zip.file(entry)?.asUint8Array();
        return data ? new Blob([new Uint8Array(data)], { type: 'application/pdf' }) : null;
      } catch {
        return null;
      }
    },
  };
}
