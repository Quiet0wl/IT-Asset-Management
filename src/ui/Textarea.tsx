import type { TextareaHTMLAttributes } from 'react';
import styles from './controls.module.css';

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={[styles.control, styles.textarea, className ?? ''].join(' ')} {...rest} />;
}
