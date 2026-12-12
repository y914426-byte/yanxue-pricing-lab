'use client';

import { GoogleSignIn } from '@/components/google-sign-in';

interface UnifiedSignInProps {
  clientId?: string | null;
  onSuccess: () => void;
  direction?: 'row' | 'col';
}

export function UnifiedSignIn({ clientId, onSuccess, direction = 'row' }: UnifiedSignInProps) {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${direction === 'col' ? 'flex-col items-stretch' : ''}`}>
      {clientId ? (
        <GoogleSignIn clientId={clientId} onSuccess={onSuccess} />
      ) : null}
    </div>
  );
}
