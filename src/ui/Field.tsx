import { useId, type ReactNode } from 'react';
import styles from './controls.module.css';

interface FieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  warning?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}

export function Field({ label, required, hint, error, warning, children, className }: FieldProps) {
  const id = useId();
  const hintId = hint || error || warning ? `${id}-hint` : undefined;
  return (
    <div className={[styles.field, className ?? ''].join(' ')}>
      <label htmlFor={id} className={[styles.label, required ? styles.required : ''].join(' ')}>{label}</label>
      {children(id, hintId)}
      {error ? <span id={hintId} className={styles.error} role="alert">{error}</span>
        : warning ? <span id={hintId} className={styles.warning}>{warning}</span>
          : hint ? <span id={hintId} className={styles.hint}>{hint}</span> : null}
    </div>
  );
}

export function FieldRow({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}
