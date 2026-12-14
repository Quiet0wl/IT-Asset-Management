import { useLanguage } from '@/app/providers/LanguageProvider';
import { t } from '@/i18n/translate';
import { IconButton } from '@/ui/IconButton';
import styles from './layout.module.css';

export function LanguageButton() {
  const { language, setLanguage } = useLanguage();
  const toArabic = language === 'en';
  return (
    <IconButton label={toArabic ? t('Switch to Arabic') : t('Switch to English')} onClick={() => setLanguage(toArabic ? 'ar' : 'en')} className={styles.languageButton}>
      <span lang={toArabic ? 'ar' : 'en'}>{toArabic ? 'ع' : 'EN'}</span>
    </IconButton>
  );
}
