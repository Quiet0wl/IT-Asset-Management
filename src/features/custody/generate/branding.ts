export interface LogoBitmap {
  bytes: Uint8Array;
  type: 'png' | 'jpg';
}

export interface Branding {
  accent: string;
  companyName: string;
  logo: LogoBitmap | null;
}
