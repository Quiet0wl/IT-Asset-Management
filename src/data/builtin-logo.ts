import { AppError } from '@/lib/errors';

const PREFIX = 'builtin/';

export const isBuiltinLogo = (path: string): boolean => path.startsWith(PREFIX);

export async function fetchBuiltinLogo(path: string): Promise<Blob> {
  const response = await fetch(`/branding/${path.slice(PREFIX.length)}`);
  if (!response.ok) throw new AppError('The built-in company logo is missing from the build.');
  return response.blob();
}

export const COMPANY_CODE = /^[A-Z0-9]{2,10}$/;
