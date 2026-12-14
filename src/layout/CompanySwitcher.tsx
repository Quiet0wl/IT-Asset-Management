import { useNavigate } from 'react-router';
import { useCompany } from '@/app/providers/CompanyProvider';
import { t } from '@/i18n/translate';
import { Picker } from '@/ui/Picker';
import { ChevronIcon } from '@/ui/icons';
import { ALL_COMPANIES, everyColour } from './CompanyTag';
import styles from './layout.module.css';

export function CompanySwitcher() {
  const { companies, company, all, setCompanyId, showAll, openRecord } = useCompany();
  const navigate = useNavigate();
  if (!company) return null;
  const swatch = all ? everyColour(companies) : company.color;
  const name = all ? t('All companies') : company.name;
  return (
    <Picker
      label={t('Company')}
      options={[
        { value: ALL_COMPANIES, label: t('All companies'), color: everyColour(companies) },
        ...companies.map((c) => ({ value: c.id, label: c.name, keywords: c.code, color: c.color })),
      ]}
      value={all ? ALL_COMPANIES : company.id}
      onPick={(id) => {
        if (id === ALL_COMPANIES) { showAll(); return; }
        setCompanyId(id);
        if (openRecord && openRecord.companyId !== id) navigate(openRecord.kind === 'employee' ? '/employees' : '/inventory');
      }}
      trigger={(props) => (
        <button type="button" className={styles.companyBtn} title={t('Company: {name}', { name })} {...props}>
          <span className={styles.swatch} style={{ background: swatch }} />
          <span className={styles.companyName}>{name}</span>
          <span className={styles.companyChevron}><ChevronIcon size={16} /></span>
        </button>
      )}
    />
  );
}
