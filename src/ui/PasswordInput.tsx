import { useState } from 'react';
import { t } from '@/i18n/translate';
import { generatePassword } from '@/lib/password';
import { Button } from './Button';
import { Input } from './Input';
import styles from './controls.module.css';

interface PasswordInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onGenerate?: (password: string) => void;
  autoFocus?: boolean;
  'aria-describedby'?: string;
}

export function PasswordInput({ id, value, onChange, onGenerate = onChange, autoFocus, 'aria-describedby': describedBy }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  return (
    <span className={styles.passwordRow}>
      <Input id={id} type={shown ? 'text' : 'password'} value={value} onChange={(e) => { setShown(false); onChange(e.target.value); }} autoComplete="new-password" autoFocus={autoFocus} aria-describedby={describedBy} spellCheck={false} />
      <Button onClick={() => { onGenerate(generatePassword()); setShown(true); }}>{t('Generate password')}</Button>
    </span>
  );
}
