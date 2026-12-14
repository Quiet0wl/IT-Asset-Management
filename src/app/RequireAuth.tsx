import { Navigate, Outlet, useLocation } from 'react-router';
import { t } from '@/i18n/translate';
import { useSession } from './providers/SessionProvider';
import { useCompany } from './providers/CompanyProvider';
import { Button } from '@/ui/Button';
import { ErrorBlock, Loading } from '@/ui/blocks';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import styles from './RequireAuth.module.css';

export function RequireAuth() {
  const { session, profile, profileError, levelsReady, levelsError, retryLevels, signOut } = useSession();
  const { company, error: companyError, refetch } = useCompany();
  const location = useLocation();

  if (session === undefined) return <div className={styles.center}><Loading label={t('Starting')} /></div>;
  if (session === null) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (profile === undefined) return <div className={styles.center}><Loading label={t('Loading your profile')} /></div>;

  if (profileError) {
    return <div className={styles.center}><div className={styles.box}><ErrorBlock message={t('Could not load your profile: {error}', { error: profileError })} /><Button onClick={() => void signOut()}>{t('Sign out')}</Button></div></div>;
  }
  if (profile === null) {
    return (
      <div className={styles.center}>
        <div className={styles.box}>
          <h1>{t('No access yet')}</h1>
          <p className="muted">{t('Your account exists but no role has been given to it. Ask an administrator to add you from Settings, then sign in again.')}</p>
          <Button onClick={() => void signOut()}>{t('Sign out')}</Button>
        </div>
      </div>
    );
  }
  if (profile.mustChangePassword) return <ChangePasswordPage />;
  if (levelsError) return <div className={styles.center}><div className={styles.box}><ErrorBlock message={t('Could not load your profile: {error}', { error: levelsError })} onRetry={retryLevels} /></div></div>;
  if (!levelsReady) return <div className={styles.center}><Loading label={t('Loading your profile')} /></div>;
  if (companyError) return <div className={styles.center}><div className={styles.box}><ErrorBlock message={t('Could not load companies: {error}', { error: companyError })} onRetry={refetch} /></div></div>;
  if (company === undefined) return <div className={styles.center}><Loading label={t('Loading companies')} /></div>;
  if (company === null) return <div className={styles.center}><div className={styles.box}><h1>{t('No companies')}</h1><p className="muted">{t('The companies table is empty. Run the seed migration.')}</p></div></div>;

  return <Outlet />;
}
