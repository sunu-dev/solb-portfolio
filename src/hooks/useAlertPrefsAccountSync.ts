'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { syncAlertPrefsForOwner } from '@/lib/notificationPreferencesCloud';

/**
 * Brings this browser's alert settings in line with the account on every visit.
 * SettingsPanel used to do this on mount while it was always mounted; the panel now loads only when opened
 * (2026-12-09), so the visit-time sync lives here. Repeating it when the panel opens is harmless:
 * the account copy wins, otherwise the local choice is saved once.
 */
export function useAlertPrefsAccountSync(isLoggedIn: boolean) {
  useEffect(() => {
    if (!isLoggedIn) return;
    let active = true;
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const owner = session?.user.id;
      if (!active || !owner) return;
      await syncAlertPrefsForOwner(supabase, owner);
    })().catch(() => { /* the panel retries when opened */ });
    return () => { active = false; };
  }, [isLoggedIn]);
}
