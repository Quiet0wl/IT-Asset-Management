import type { ImportApi } from '@/data/source';

export async function asOneImport<T>(imports: ImportApi, work: () => Promise<T>): Promise<T> {
  const batch = await imports.begin();
  let result: T;
  try {
    result = await work();
  } catch (err) {
    await imports.finish(batch).catch(() => undefined);
    throw err;
  }
  await imports.finish(batch);
  return result;
}
