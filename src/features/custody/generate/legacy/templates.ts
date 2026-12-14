import { AppError } from '@/lib/errors';
import type { LegacyLayout } from './layout';
import { LEGACY_LAYOUT } from './layouts';

export interface LegacyTemplate {
  layout: LegacyLayout;
  docx: Uint8Array;
  // One page with the template's header and footer only; the PDF table is drawn on it.
  background: Uint8Array;
}

const PATH = '/legacy-templates/nukhbawi';
let loading: Promise<LegacyTemplate> | null = null;

async function fetchBytes(path: string, what: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new AppError(`The old form's ${what} is missing from the build (${path}).`);
  return new Uint8Array(await response.arrayBuffer());
}

// Every company of the group shares the group's old acknowledgement form. A failed load is retried on the next call.
export function loadLegacyTemplate(): Promise<LegacyTemplate> {
  if (!loading) {
    loading = Promise.all([fetchBytes(`${PATH}.docx`, 'template'), fetchBytes(`${PATH}.pdf`, 'page background')])
      .then(([docx, background]) => ({ layout: LEGACY_LAYOUT, docx, background }));
    loading.catch(() => { loading = null; });
  }
  return loading;
}
