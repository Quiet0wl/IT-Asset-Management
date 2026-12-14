import type { PickedFile } from './match';

const readEntries = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> =>
  new Promise((resolve, reject) => reader.readEntries(resolve, reject));
const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject));

async function walk(entry: FileSystemEntry, out: Array<PickedFile<File>>): Promise<void> {
  if (entry.isFile) {
    out.push({ path: entry.fullPath.replace(/^\/+/, ''), file: await fileOf(entry as FileSystemFileEntry) });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (let batch = await readEntries(reader); batch.length; batch = await readEntries(reader)) {
    for (const child of batch) await walk(child, out);
  }
}

export async function filesFromDrop(data: DataTransfer): Promise<Array<PickedFile<File>>> {
  const entries = [...data.items].map((item) => item.webkitGetAsEntry()).filter((e): e is FileSystemEntry => e !== null);
  const out: Array<PickedFile<File>> = [];
  if (!entries.length) return [...data.files].map((file) => ({ path: file.name, file }));
  for (const entry of entries) await walk(entry, out);
  return out;
}

export const filesFromInput = (list: FileList): Array<PickedFile<File>> =>
  [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
