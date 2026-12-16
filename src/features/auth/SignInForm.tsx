import { useState, type FormEvent } from 'react';
import { useSession } from '@/app/providers/SessionProvider';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import styles from './SignInPage.module.css';

export function SignInForm() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useFormError(!email.trim() || !password ? t('Enter your email and password.') : null);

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
    <form className={styles.fields} onSubmit={(e) => void submit(e)} noValidate>
      <Field label={t('Email')}>{(id) => <Input id={id} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <Field label={t('Password')}>{(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      <Button type="submit" variant="primary" block loading={busy}>{t('Sign in')}</Button>
      {form.error ? <div className={styles.error} role="alert">{form.error}</div> : null}
    </form>
  );
}
