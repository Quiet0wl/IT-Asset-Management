import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import styles from './Toast.module.css';
import { CloseIcon } from './icons';
import { t } from '@/i18n/translate';

interface ToastItem { id: number; message: string; kind: 'info' | 'error' }
interface ToastApi {
  show: (message: string) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback((message: string, kind: ToastItem['kind']) => {
    const id = nextId++;
    setItems((list) => [...list.slice(-2), { id, message, kind }]);
    window.setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3200);
  }, [dismiss]);
  const api = useMemo<ToastApi>(() => ({ show: (m) => push(m, 'info'), error: (m) => push(m, 'error') }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.stack} aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={[styles.toast, item.kind === 'error' ? styles.error : ''].join(' ')} role={item.kind === 'error' ? 'alert' : 'status'}>
            <span>{item.message}</span>
            <button type="button" onClick={() => dismiss(item.id)} aria-label={t('Dismiss')}><CloseIcon size={14} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside ToastProvider');
  return api;
}
