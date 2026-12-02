import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Role = 'admin' | 'finance' | 'coach' | 'member';
type AuthState = { session: Session | null; roles: Role[]; loading: boolean };

const Ctx = createContext<AuthState>({ session: null, roles: [], loading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, roles: [], loading: true });

  useEffect(() => {
    const load = async (session: Session | null) => {
      if (!session) return setState({ session: null, roles: [], loading: false });
      const { data } = await supabase.from('portal_access').select('role')
        .eq('email', session.user.email?.toLowerCase() ?? '').eq('active', true);
      setState({ session, roles: (data ?? []).map(r => r.role as Role), loading: false });
    };
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { load(s); });
    return () => sub.subscription.unsubscribe();
  }, []);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
