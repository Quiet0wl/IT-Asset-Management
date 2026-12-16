import { Navigate, useLocation } from 'react-router';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { AuthFrame } from './AuthFrame';
import { DemoEntry } from './DemoEntry';
import { SignInForm } from './SignInForm';
import styles from './SignInPage.module.css';

export function SignInPage() {
  const { session } = useSession();
  const { setDemoRole } = useDataSource().auth;
  const location = useLocation();

  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/sign-in' ? from : '/'} replace />;
  }

  return (
    <AuthFrame>
      <h1 className={styles.title}>{t('Sign in')}</h1>
      {setDemoRole ? <DemoEntry enterAs={setDemoRole} /> : <SignInForm />}
    </AuthFrame>
  );
}
