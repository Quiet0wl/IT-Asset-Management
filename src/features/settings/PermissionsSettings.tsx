import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import { t } from '@/i18n/translate';
import { ErrorBlock, Loading, Panel } from '@/ui/blocks';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { useToast } from '@/ui/Toast';
import { ROLE_LABEL } from '@/lib/access';
import { errorMessage } from '@/lib/errors';
import { LEVEL_LABEL, LEVELS, PERMISSION_GROUPS, PERMISSION_ROLES, type Level, type PermissionKey, type PermissionRole, type Permissions } from '@/lib/permissions';
import styles from './PermissionsSettings.module.css';

type ByRole = Partial<Record<PermissionRole, Permissions>>;

const LEVEL_SHORT: Record<Level, string> = { hidden: 'Hidden', view: 'View', edit: 'Edit' };

export function PermissionsSettings() {
  const source = useDataSource();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canEdit } = useSession();
  const editable = canEdit('settings.permissions');
  const table = useQuery({ queryKey: keys.rolePermissions, queryFn: () => source.permissions.list() });

  const set = async (role: PermissionRole, key: PermissionKey, level: Level) => {
    const before = queryClient.getQueryData<ByRole>(keys.rolePermissions);
    const current = before?.[role];
    if (!current || current[key] === level) return;
    queryClient.setQueryData<ByRole>(keys.rolePermissions, { ...before, [role]: { ...current, [key]: level } });
    try {
      await source.permissions.set(role, key, level);
    } catch (err) {
      queryClient.setQueryData(keys.rolePermissions, before);
      toast.error(errorMessage(err));
    }
  };

  if (table.isPending) return <Loading />;
  if (table.error) return <ErrorBlock message={errorMessage(table.error)} onRetry={() => void table.refetch()} />;
  const roles = PERMISSION_ROLES.filter((role) => table.data[role]);

  return (
    <div className={styles.page}>
      <p className={styles.legend}>
        {LEVELS.map((level) => <span key={level} className={styles.legendItem}><span className={styles.dot} data-level={level} />{t(LEVEL_LABEL[level])}</span>)}
      </p>
      {PERMISSION_GROUPS.map((group) => (
        <Panel key={group.title} title={t(group.title)}>
          <TableWrap>
            <Table compact>
              <thead>
                <tr><th className={styles.what}>{t('What')}</th>{roles.map((role) => <th key={role} className={styles.role}>{t(ROLE_LABEL[role])}</th>)}</tr>
              </thead>
              <tbody>
                {group.rows.map(({ key, label, hint }) => (
                  <tr key={key}>
                    <td className={styles.what}><span className={tableStyles.primary}>{t(label)}</span>{hint ? <span className={tableStyles.sub}>{t(hint)}</span> : null}</td>
                    {roles.map((role) => {
                      const level = table.data[role]![key];
                      return (
                        <td key={role} className={styles.role}>
                          <div className={styles.levels} role="radiogroup" aria-label={t('{what} for {role}', { what: t(label), role: t(ROLE_LABEL[role]) })}>
                            {LEVELS.map((option) => (
                              <button
                                key={option}
                                type="button"
                                role="radio"
                                aria-checked={level === option}
                                data-level={option}
                                className={styles.level}
                                disabled={!editable}
                                title={t(LEVEL_LABEL[option])}
                                onClick={() => void set(role, key, option)}
                              >
                                {t(LEVEL_SHORT[option])}
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Panel>
      ))}
    </div>
  );
}
