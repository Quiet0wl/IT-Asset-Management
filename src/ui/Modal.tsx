import { useEffect, useRef, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useIsPhone } from '@/lib/useIsPhone';
import { t } from '@/i18n/translate';
import { useScrollLock } from '@/lib/useScrollLock';
import styles from './Modal.module.css';
import { IconButton } from './IconButton';
import { CloseIcon } from './icons';

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  footer?: ReactNode;
  width?: number;
  error?: string | null;
  children: ReactNode;
}

export function Modal({ open, title, subtitle, onClose, onSubmit, footer, width, error, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const phone = useIsPhone();
  useScrollLock(open && phone);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const body = (
    <>
      <div className={styles.body}>
        {error ? <div className={styles.formError} role="alert">{error}</div> : null}
        {children}
      </div>
      {footer ? <div className={styles.foot}>{footer}</div> : null}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      style={{ '--w': width ? `${width}px` : undefined } as CSSProperties}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby={`${title}-title`}
    >
      <div className={styles.head}>
        <div>
          <h2 className={styles.title} id={`${title}-title`}>{title}</h2>
          {subtitle ? <p className={styles.sub}>{subtitle}</p> : null}
        </div>
        <IconButton label={t('Close')} onClick={onClose}><CloseIcon size={16} /></IconButton>
      </div>
      {onSubmit ? <form onSubmit={onSubmit} style={{ display: 'contents' }}>{body}</form> : body}
    </dialog>
  );
}
