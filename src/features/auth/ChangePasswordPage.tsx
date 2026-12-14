import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { t } from '@/i18n/translate';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { PasswordInput } from '@/ui/PasswordInput';
import { useFormError } from '@/ui/useFormError';
import { errorMessage } from '@/lib/errors';
import { AuthFrame } from './AuthFrame';
import styles from './SignInPage.module.css';

const MIN_LENGTH = 8;

export function ChangePasswordPage() {
  const { session, signOut } = useSession();
  const source = useDataSource();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useFormError(
    password.length < MIN_LENGTH ? t('The new password must be at least {count} characters.', { count: MIN_LENGTH })
      : password !== repeat ? t('The two entries are not the same.') : null,
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    setBusy(true);
    try {
      await source.auth.changeDefaultPassword(password);
      await queryClient.invalidateQueries();
    } catch (err) {
      form.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
      <h1 className={styles.title}>{t('Choose your password')}</h1>
      <form className={styles.fields} onSubmit={(e) => void submit(e)} noValidate>
        <p className={styles.lead}>{session?.email ? t('You signed in as {email} with the default password you were given. Choose your own before going on: nothing else is open until then.', { email: session.email }) : t('You signed in with the default password you were given. Choose your own before going on: nothing else is open until then.')}</p>
        {form.error ? <div className={styles.error} role="alert">{form.error}</div> : null}
        <Field label={t('New password')} hint={t('At least {count} characters, and not the default one.', { count: MIN_LENGTH })}>
          {(id, hint) => <PasswordInput id={id} autoFocus value={password} onChange={setPassword} onGenerate={(p) => { setPassword(p); setRepeat(p); }} aria-describedby={hint} />}
        </Field>
        <Field label={t('New password again')}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}</Field>
        <Button type="submit" variant="primary" block loading={busy}>{t('Save password and continue')}</Button>
        <Button variant="ghost" block onClick={() => void signOut()}>{t('Sign out')}</Button>
      </form>
    </AuthFrame>
  );
}
