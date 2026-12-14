import type { UsersApi } from '../source';
import type { ManagedUser } from '../types';
import { callAdminUsers } from './admin-users';
import { supabase } from './client';

export const users: UsersApi = {
  async list() {
    return (await callAdminUsers<{ users: ManagedUser[] }>({ action: 'list' })).users;
  },
  async create(input) {
    await callAdminUsers({ action: 'create', email: input.email, password: input.password, displayName: input.displayName, position: input.position, role: input.role });
  },
  async update(userId, patch) {
    await callAdminUsers({ action: 'update', userId, ...patch });
  },
  async resetPassword(userId, password) {
    await callAdminUsers({ action: 'reset_password', userId, password });
  },
  async remove(userId) {
    const { error } = await supabase.rpc('trash_user', { p_user_id: userId });
    if (error) throw new Error(error.message);
  },
};
