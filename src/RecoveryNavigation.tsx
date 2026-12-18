import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';

export function isRecoveryLocation(search: string, hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).get('type') === 'recovery'
    || new URLSearchParams(search).get('type') === 'recovery';
}

// Capture before the auth client finishes consuming the one-use URL fragment.
const initialRecovery = typeof window !== 'undefined'
  && isRecoveryLocation(window.location.search, window.location.hash);

/** Recovery takes precedence over landing, membership and native-app redirects. */
export default function RecoveryNavigation({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [recovering, setRecovering] = useState(initialRecovery);
  useEffect(() => {
    if (location.pathname === '/reset-password') setRecovering(false);
  }, [location.pathname]);
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && location.pathname !== '/reset-password') setRecovering(true);
    });
    return () => subscription.unsubscribe();
  }, [location.pathname]);

  if (location.pathname !== '/reset-password'
    && (recovering || isRecoveryLocation(location.search, location.hash))) {
    return <Navigate replace to={{ pathname: '/reset-password', search: location.search, hash: location.hash }} />;
  }
  return <>{children}</>;
}