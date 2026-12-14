import type { ReactNode } from 'react';
import { useTheme } from '@/app/providers/ThemeProvider';
import { t } from '@/i18n/translate';
import { IconButton } from '@/ui/IconButton';
import { MoonIcon, SunIcon } from '@/ui/icons';
import { LanguageButton } from '@/layout/LanguageButton';
import logo from './nukhbawi-logo.png';
import styles from './SignInPage.module.css';

export function AuthFrame({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.theme}>
          <IconButton label={theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme')} onClick={toggle}>{theme === 'dark' ? <SunIcon /> : <MoonIcon />}</IconButton>
          <LanguageButton />
        </div>
        <img className={styles.logo} src={logo} alt={t('Nukhbawi Group logo')} />
        <div className={styles.brand}>
          <div className={styles.org}>Nukhbawi Group</div>
          <div className={styles.site}>{t('Nukhbawi IT Department')}</div>
        </div>
        {children}
        <p className={styles.rights}>{t('© {year} Nukhbawi Group. All rights reserved.', { year: new Date().getFullYear() })}</p>
      </div>
    </main>
  );
}
