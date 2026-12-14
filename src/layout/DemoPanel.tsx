import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import type { DemoRole } from '@/data/source';
import { t } from '@/i18n/translate';
import { ROLE_LABEL } from '@/lib/access';
import { errorMessage } from '@/lib/errors';
import { useToast } from '@/ui/Toast';
import styles from './DemoPanel.module.css';

const ROLES: Array<{ role: DemoRole; label: string }> = [
  { role: 'owner', label: 'Owner' },
  { role: 'admin', label: ROLE_LABEL.admin },
  { role: 'viewer', label: ROLE_LABEL.viewer },
  { role: 'procurement_manager', label: ROLE_LABEL.procurement_manager },
  { role: 'procurement', label: ROLE_LABEL.procurement },
];

export function DemoPanel() {
  const source = useDataSource();
  const { profile } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const setDemoRole = source.auth.setDemoRole;
  if (!setDemoRole || !profile) return null;
  const current: DemoRole = profile.isOwner ? 'owner' : profile.role;

  const pick = async (role: DemoRole, label: string) => {
    if (role === current) return;
    try {
      await setDemoRole(role);
      await queryClient.resetQueries();
      toast.show(t('Now viewing the system as {role}', { role: t(label) }));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <aside className={styles.panel} aria-label={t('Client view')}>
      <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen((was) => !was)}>{t('Client view')}</button>
      {open ? (
        <div className={styles.body}>
          <span className={styles.label}>{t('Role')}</span>
          <div className={styles.seg} role="group" aria-label={t('Role')}>
            {ROLES.map(({ role, label }) => (
              <button key={role} type="button" className={styles.option} aria-pressed={role === current} onClick={() => void pick(role, label)}>{t(label)}</button>
            ))}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
