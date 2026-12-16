import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DemoRole } from '@/data/source';
import { t } from '@/i18n/translate';
import { DEMO_ROLES } from '@/lib/access';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/ui/Button';
import styles from './SignInPage.module.css';

export function DemoEntry({ enterAs }: { enterAs: (role: DemoRole) => Promise<void> }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const enter = async (role: DemoRole) => {
    queryClient.clear();
    try {
      await enterAs(role);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <>
      <div className={styles.fields}>
        {DEMO_ROLES.map(({ role, label }, i) => (
          <Button key={role} variant={i === 0 ? 'primary' : 'default'} block onClick={() => void enter(role)}>{t('Enter as {role}', { role: t(label) })}</Button>
        ))}
        {error ? <div className={styles.error} role="alert">{error}</div> : null}
      </div>
      <p className={styles.hint}><span className={styles.demoBadge}>{t('Demo')}</span> {t('Choose a role to open the system with sample data.')}</p>
    </>
  );
}
