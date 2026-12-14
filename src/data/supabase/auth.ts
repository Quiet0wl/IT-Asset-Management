import type { AuthApi } from '../source';
import type { Session } from '../types';
import { callAdminUsers } from './admin-users';
import { supabase } from './client';
import { toProfile, type ProfileRow } from './rows';

const toSession = (s: { user: { id: string; email?: string } } | null): Session | null =>
  s ? { userId: s.user.id, email: s.user.email ?? '' } : null;

export const auth: AuthApi = {
  async getSession() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error(error.message);
    return toSession(data.session);
  },
  onChange(callback) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(toSession(session)));
    return () => data.subscription.unsubscribe();
  },
  async signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  },
  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
  },
  async getProfile() {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return null;
    const { data, error } = await supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle<ProfileRow>();
    if (error) throw new Error(error.message);
    return data ? toProfile(data) : null;
  },
  async setLanguage(language) {
    const { error } = await supabase.rpc('set_my_language', { p_language: language });
    if (error) throw new Error(error.message);
  },
  async changeDefaultPassword(newPassword) {
    const { data } = await supabase.auth.getSession();
    const email = data.session?.user.email;
    if (!email) throw new Error('Sign in first.');
    await callAdminUsers({ action: 'change_password', password: newPassword });
    const { error } = await supabase.auth.signInWithPassword({ email, password: newPassword });
    if (error) throw new Error(error.message);
  },
};
