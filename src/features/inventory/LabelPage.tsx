import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useDataSource } from '@/data/DataSourceContext';
import { useCompany } from '@/app/providers/CompanyProvider';
import { Button } from '@/ui/Button';
import { EmptyState, ErrorBlock, Loading } from '@/ui/blocks';
import { BackIcon, PrintIcon } from '@/ui/icons';
import { itemUrl, qrSvg } from '@/lib/qr';
import { t } from '@/i18n/translate';
import styles from './LabelPage.module.css';

export function LabelPage() {
  const { id = '' } = useParams();
  const source = useDataSource();
  const { companies } = useCompany();
  const [qr, setQr] = useState('');
  const item = useQuery({ queryKey: ['item', id], queryFn: () => source.items.get(id) });

  useEffect(() => {
    let active = true;
    qrSvg(itemUrl(id)).then((svg) => { if (active) setQr(svg); }).catch(() => { if (active) setQr(''); });
    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    const root = document.documentElement;
    const before = root.dataset.theme;
    const light = () => { root.dataset.theme = 'light'; };
    const restore = () => { if (before) root.dataset.theme = before; else delete root.dataset.theme; };
    light();
    window.addEventListener('beforeprint', light);
    window.addEventListener('afterprint', restore);
    return () => {
      window.removeEventListener('beforeprint', light);
      window.removeEventListener('afterprint', restore);
      restore();
    };
  }, []);

  if (item.isPending) return <Loading />;
  if (item.error) return <ErrorBlock message={(item.error as Error).message} onRetry={() => void item.refetch()} />;
  if (!item.data) return <EmptyState title={t('Item not found')}><Link to="/inventory">{t('Back to inventory')}</Link></EmptyState>;
  const company = companies.find((c) => c.id === item.data?.companyId);

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <Link to={`/items/${id}`}><Button icon={<BackIcon size={16} />}>{t('Back to item')}</Button></Link>
        <Button variant="primary" icon={<PrintIcon size={16} />} onClick={() => window.print()} disabled={!qr}>{t('Print')}</Button>
      </div>
      <div className={styles.label} dir="ltr">
        {qr ? <div dangerouslySetInnerHTML={{ __html: qr }} /> : <div />}
        <div>
          <div className={styles.co}>{company?.name ?? ''} IT</div>
          <div className={styles.name}>{item.data.name}</div>
          <div className={styles.serial}>{item.data.serial ?? 'No serial'}</div>
          <div className={styles.hint}>Scan to open this item</div>
        </div>
      </div>
      <p className="muted">{t('Label size 70 x 36 mm. Set the printer to the label paper, or print on A4 and cut.')}</p>
    </div>
  );
}
