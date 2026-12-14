import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { AuthFrame } from './AuthFrame';
import styles from './SignInPage.module.css';

export function SignInPage() {
  const { session, signIn } = useSession();
  const source = useDataSource();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useFormError(!email.trim() || !password ? t('Enter your email and password.') : null);

  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/sign-in' ? from : '/'} replace />;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      form.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
      <h1 className={styles.title}>{t('Sign in')}</h1>
      <form className={styles.fields} onSubmit={(e) => void submit(e)} noValidate>
        <Field label={t('Email')}>{(id) => <Input id={id} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label={t('Password')}>{(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Button type="submit" variant="primary" block loading={busy}>{t('Sign in')}</Button>
        {form.error ? <div className={styles.error} role="alert">{form.error}</div> : null}
      </form>
      {source.mode === 'prototype' ? (
        <p className={styles.hint}><span className={styles.demoBadge}>{t('Demo')}</span> {t('Any email and password open the system with sample data.')}</p>
      ) : null}
    </AuthFrame>
  );
}
