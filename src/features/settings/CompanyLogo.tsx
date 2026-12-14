import { useEffect, useState } from 'react';
import type { Company } from '@/data/types';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { initials } from '@/lib/format';
import styles from './settings.module.css';

export function CompanyLogo({ company, size = 36 }: { company: Pick<Company, 'id' | 'name' | 'color' | 'logoPath'>; size?: number }) {
  const source = useDataSource();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let active = true;
    setUrl(null);
    if (company.logoPath) {
      source.companies.logoFile(company as Company).then((blob) => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }).catch(() => undefined);
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source, company.logoPath]);

  return (
    <span className={styles.logo} style={{ width: size, height: size }} title={company.logoPath ? t('{name} logo', { name: company.name }) : t('No logo')}>
      {url ? <img src={url} alt={t('{name} logo', { name: company.name })} /> : <span style={{ color: company.color }}>{initials(company.name)}</span>}
    </span>
  );
}
