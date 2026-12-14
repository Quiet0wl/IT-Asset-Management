import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/app/providers/SessionProvider';
import { useDataSource } from '@/data/DataSourceContext';
import { keys } from '@/data/keys';
import type { ManagedUser, Role } from '@/data/types';
import { t } from '@/i18n/translate';
import { localValue } from '@/i18n/values';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { Modal } from '@/ui/Modal';
import { Field, FieldRow } from '@/ui/Field';
import { Input } from '@/ui/Input';
import { PasswordInput } from '@/ui/PasswordInput';
import { Select } from '@/ui/Select';
import { Table, TableWrap, tableStyles } from '@/ui/Table';
import { Pill } from '@/ui/Pill';
import { ErrorBlock, Loading, Panel } from '@/ui/blocks';
import { PlusIcon } from '@/ui/icons';
import { useToast } from '@/ui/Toast';
import { useFormError } from '@/ui/useFormError';
import { ROLE_LABEL, ROLES } from '@/lib/access';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/dates';

const MIN_PASSWORD = 8;

type Dialog = { kind: 'add' } | { kind: 'edit'; user: ManagedUser } | { kind: 'password'; user: ManagedUser } | { kind: 'remove'; user: ManagedUser } | null;

export function UsersSettings() {
  const { profile, isAdmin, isOwner, canEdit } = useSession();
  const source = useDataSource();
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: keys.users, queryFn: () => source.users.list() });
  const [dialog, setDialog] = useState<Dialog>(null);
  const editable = canEdit('settings.users');
  const changes = (u: ManagedUser) => editable && (isAdmin || u.role !== 'admin') && (isOwner || !u.isOwner);

  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.users }), queryClient.invalidateQueries({ queryKey: keys.profile }), queryClient.invalidateQueries({ queryKey: keys.trash })]);

  return (
    <>
      <Panel title={t('Who can sign in')} actions={editable ? <Button size="sm" variant="primary" icon={<PlusIcon size={15} />} onClick={() => setDialog({ kind: 'add' })}>{t('Add user')}</Button> : null}>
        {users.isPending ? <Loading /> : users.error ? <ErrorBlock message={(users.error as Error).message} onRetry={() => void users.refetch()} /> : (
          <TableWrap>
            <Table compact>
              <thead><tr><th>{t('Name')}</th><th>{t('Position')}</th><th>{t('Role')}</th><th className={tableStyles.hideSm}>{t('Last sign-in')}</th>{editable ? <th className={tableStyles.actions} /> : null}</tr></thead>
              <tbody>{(users.data ?? []).map((u) => {
                const self = u.id === profile?.userId;
                return (
                  <tr key={u.id}>
                    <td><span className={tableStyles.primary}>{u.displayName || u.email}</span>{u.displayName ? <a className={tableStyles.sub} href={`mailto:${u.email}`}>{u.email}</a> : null}{self ? <span className={tableStyles.sub}>{t('This is you')}</span> : null}</td>
                    <td>{u.position ? localValue(u.position) : <span className="muted">{t('Not set')}</span>}</td>
                    <td className={tableStyles.nowrap}>{u.role ? t(ROLE_LABEL[u.role]) : <span className="muted">{t('No access')}</span>}{u.isOwner ? <> <Pill tone="accent">{t('Owner')}</Pill></> : null}</td>
                    <td className={[tableStyles.hideSm, tableStyles.nowrap, 'muted'].join(' ')}>{u.lastSignInAt ? formatDateTime(u.lastSignInAt) : t('Never')}</td>
                    {editable ? (
                      <td className={tableStyles.actions}>
                        {changes(u) || self ? <Button size="sm" onClick={() => setDialog({ kind: 'edit', user: u })}>{t('Edit')}</Button> : null}
                        {changes(u) ? <Button size="sm" onClick={() => setDialog({ kind: 'password', user: u })}>{t('Reset password')}</Button> : null}
                        {self || u.isOwner || !changes(u) ? null : <Button size="sm" variant="danger" onClick={() => setDialog({ kind: 'remove', user: u })}>{t('Remove')}</Button>}
                      </td>
                    ) : null}
                  </tr>
                );
              })}</tbody>
            </Table>
          </TableWrap>
        )}
      </Panel>
      {dialog?.kind === 'add' ? <UserDialog onClose={() => setDialog(null)} onSaved={() => void refresh()} /> : null}
      {dialog?.kind === 'edit' ? <UserDialog user={dialog.user} self={dialog.user.id === profile?.userId} onClose={() => setDialog(null)} onSaved={() => void refresh()} /> : null}
      {dialog?.kind === 'password' ? <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} onSaved={() => void refresh()} /> : null}
      <ConfirmDialog open={dialog?.kind === 'remove'} title={dialog?.kind === 'remove' ? t('Remove {name}', { name: dialog.user.displayName || dialog.user.email }) : ''}
        message={t('They can no longer sign in. They stay in Recovery for 30 days and can be restored from there; after that they are removed for good. Their name stays on what they changed.')} confirmLabel={t('Remove')} danger
        onConfirm={async () => { if (dialog?.kind === 'remove') { await source.users.remove(dialog.user.id); await refresh(); } }} onClose={() => setDialog(null)} />
    </>
  );
}

function UserDialog({ user, self = false, onClose, onSaved }: { user?: ManagedUser; self?: boolean; onClose: () => void; onSaved: () => void }) {
  const source = useDataSource();
  const toast = useToast();
  const { isAdmin } = useSession();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [position, setPosition] = useState(user?.position ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'viewer');
  const [password, setPassword] = useState('');
  const form = useFormError(
    !user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? t('Enter a valid email address.')
      : !displayName.trim() ? t('Enter the name.')
        : !user && password.length < MIN_PASSWORD ? t('The password must be at least {count} characters.', { count: MIN_PASSWORD }) : null,
  );
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    setBusy(true);
    try {
      if (user) {
        await source.users.update(user.id, { displayName, position, ...(self ? {} : { role }) });
        toast.show(t('{name} saved', { name: displayName.trim() }));
      } else {
        await source.users.create({ email, password, displayName, position, role });
        toast.show(t('{name} can now sign in', { name: displayName.trim() }));
      }
      onSaved();
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={user ? t('Edit {name}', { name: user.displayName || user.email }) : t('Add user')} onClose={onClose} onSubmit={(e) => void submit(e)} error={form.error} width={520}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{user ? t('Save') : t('Add user')}</Button></>}>
      {user ? null : <Field label={t('Email')} required>{(id) => <Input id={id} type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}</Field>}
      <FieldRow>
        <Field label={t('Name')} required>{(id) => <Input id={id} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="off" />}</Field>
        <Field label={t('Position')} hint={t('Shown under their name in the site.')}>{(id) => <Input id={id} value={position} onChange={(e) => setPosition(e.target.value)} autoComplete="off" />}</Field>
      </FieldRow>
      <Field label={t('Role')} hint={self ? t('You cannot change your own role.') : t('The role is not shown to the user.')}>
        {(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)} options={ROLES.filter((r) => isAdmin || r !== 'admin' || r === role).map((r) => ({ value: r, label: t(ROLE_LABEL[r]) }))} disabled={self} />}
      </Field>
      {user ? null : (
        <Field label={t('Default password')} required hint={t('At least {count} characters. Pass it to them safely: they must replace it with their own the first time they sign in.', { count: MIN_PASSWORD })}>
          {(id, hint) => <PasswordInput id={id} value={password} onChange={setPassword} aria-describedby={hint} />}
        </Field>
      )}
    </Modal>
  );
}

function ResetPasswordDialog({ user, onClose, onSaved }: { user: ManagedUser; onClose: () => void; onSaved: () => void }) {
  const source = useDataSource();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const form = useFormError(password.length < MIN_PASSWORD ? t('The password must be at least {count} characters.', { count: MIN_PASSWORD }) : null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.check()) return;
    setBusy(true);
    try {
      await source.users.resetPassword(user.id, password);
      toast.show(t('New default password set for {name}', { name: user.displayName || user.email }));
      onSaved();
      onClose();
    } catch (err) {
      form.fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={t('Reset the password of {name}', { name: user.displayName || user.email })} subtitle={t('Their current password stops working. They sign in with the one you type here and must choose their own straight away.')}
      onClose={onClose} onSubmit={(e) => void submit(e)} error={form.error} width={460}
      footer={<><Button variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" loading={busy}>{t('Set default password')}</Button></>}>
      <Field label={t('New default password')} required hint={t('At least {count} characters.', { count: MIN_PASSWORD })}>
        {(id, hint) => <PasswordInput id={id} autoFocus value={password} onChange={setPassword} aria-describedby={hint} />}
      </Field>
    </Modal>
  );
}
