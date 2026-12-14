import { useCompany } from '@/app/providers/CompanyProvider';
import type { Company } from '@/data/types';
import { t } from '@/i18n/translate';
import styles from './CompanyTag.module.css';

export const ALL_COMPANIES = 'all';

export const everyColour = (companies: Company[]): string =>
  companies.length ? `conic-gradient(${companies.map((c, i) => `${c.color} ${(i / companies.length) * 360}deg ${((i + 1) / companies.length) * 360}deg`).join(', ')})` : 'var(--line-2)';

export function CompanyTag({ companyId, name }: { companyId?: string | null; name?: string }) {
  const { companies } = useCompany();
  const company = name === undefined ? companies.find((c) => c.id === companyId) : companies.find((c) => c.name === name);
  if (!company) return name ? <>{t(name)}</> : <span className="muted">{t('No company')}</span>;
  return <span className={styles.tag}><span className={styles.swatch} style={{ background: company.color }} />{company.name}</span>;
}

export const companyName = (companies: Company[], companyId: string | null): string => companies.find((c) => c.id === companyId)?.name ?? '';
