import { useEffect, useRef, type ButtonHTMLAttributes } from 'react';
import { attachTooltip } from './tooltip';
import styles from './Button.module.css';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  danger?: boolean;
}

export function IconButton({ label, danger, className, children, type = 'button', ...rest }: IconButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => (button.current ? attachTooltip(button.current) : undefined), []);
  return (
    <button ref={button} type={type} className={[styles.icon, danger ? styles.iconDanger : '', className ?? ''].filter(Boolean).join(' ')} aria-label={label} {...rest}>
      {children}
    </button>
  );
}
