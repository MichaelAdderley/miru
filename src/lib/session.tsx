import type { Session } from '@supabase/supabase-js';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { forgetModels } from './models';
import { supabase } from './supabase';

type Value = { ready: boolean; session: Session | null };

const SessionContext = createContext<Value>({ ready: false, session: null });

export const useSession = () => use(SessionContext);

export function SessionProvider({ children }: PropsWithChildren) {
  const [value, setValue] = useState<Value>({ ready: false, session: null });
  useEffect(() => {
    // Fires once on launch with the saved session, then on every change.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') forgetModels();
      setValue({ ready: true, session });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return <SessionContext value={value}>{children}</SessionContext>;
}
