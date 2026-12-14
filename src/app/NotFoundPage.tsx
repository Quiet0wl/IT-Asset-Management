import { Link } from 'react-router';
import { t } from '@/i18n/translate';
import { tx } from '@/i18n/tx';
import { EmptyState } from '@/ui/blocks';

export function NotFoundPage() {
  return (
    <EmptyState title={t('Page not found')}>
      <p>{tx('There is nothing at this address. {link}.', { link: <Link to="/">{t('Go to the overview')}</Link> })}</p>
    </EmptyState>
  );
}
