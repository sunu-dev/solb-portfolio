'use client';

import { useShallow } from 'zustand/react/shallow';

import { useEffect, useRef, useCallback, useState } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { supabase } from '@/lib/supabase';
import { currentBrowserSubscription, disableBrowserPush, enableBrowserPush, resyncBrowserPush } from '@/lib/browserPush';

export function useNotification() {
  const { alerts, dismissedAlerts } = usePortfolioStore(useShallow(state => ({
    alerts: state.alerts,
    dismissedAlerts: state.dismissedAlerts,
  })));
  const notifiedRef = useRef<Set<string>>(new Set());
  const [permission, setPermission] = useState<NotificationPermission>('default');
  /** 이 기기(브라우저)에서 푸시가 켜져 있는지. 기기마다 따로 켠다. */
  const [pushEnabled, setPushEnabled] = useState(false);

  // Register service worker + read current permission on mount
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    let active = true;

    // Register SW
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    Promise.resolve().then(() => setPermission(Notification.permission));

    // 이 기기에 구독이 있으면 '켜짐'으로 보고, 로그인 상태면 지금 계정의 기기로 한 번 다시 저장한다
    // (2026-12-03 전 방식에서 다른 기기가 덮어쓴 구독, 다른 계정에 묶여 있던 구독을 바로잡는다).
    if (Notification.permission === 'granted') {
      void currentBrowserSubscription().then(async subscription => {
        if (!active) return;
        setPushEnabled(!!subscription);
        if (!subscription) return;
        const { data: { session } } = await supabase.auth.getSession();
        if (active && session?.access_token) await resyncBrowserPush(session.access_token, session.user.id);
      }).catch(() => {});
    }
    return () => { active = false; };
  }, []);

  // Web Push 구독 — 이 기기만. 서버 저장까지 끝나야 켜진 것으로 본다.
  const subscribePush = useCallback(async (): Promise<boolean> => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return false;
    const result = await enableBrowserPush(session.access_token);
    if (result !== 'subscribed') return false;
    setPushEnabled(true);
    return true;
  }, []);

  // Web Push 구독 해제 — 이 기기만. 다른 기기는 계속 받는다.
  const unsubscribePush = useCallback(async (): Promise<boolean> => {
    const { data: { session } } = await supabase.auth.getSession();
    const done = await disableBrowserPush(session?.access_token ?? null);
    if (done) setPushEnabled(false);
    return done;
  }, []);

  // Request permission + subscribe
  const requestPermission = useCallback(async () => {
    if (!('Notification' in window)) {
      return { permission: 'unsupported' as const, subscribed: false };
    }
    const nextPermission = Notification.permission === 'granted'
      ? 'granted' as const
      : await Notification.requestPermission();
    setPermission(nextPermission);
    const subscribed = nextPermission === 'granted'
      ? await subscribePush()
      : false;
    return { permission: nextPermission, subscribed };
  }, [subscribePush]);

  // Show local notification for new urgent/risk alerts (앱 열려있을 때)
  useEffect(() => {
    if (permission !== 'granted') return;

    const newAlerts = alerts.filter(a =>
      a.severity <= 2 &&
      !dismissedAlerts.includes(a.id) &&
      !notifiedRef.current.has(a.id)
    );

    newAlerts.forEach(alert => {
      notifiedRef.current.add(alert.id);

      try {
        new Notification(alert.message, {
          body: alert.detail,
          icon: '/icon-192.png',
          tag: alert.id,
        });
      } catch {
        if (navigator.serviceWorker?.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'show-notification',
            title: alert.message,
            body: alert.detail,
            tag: alert.id,
          });
        }
      }
    });
  }, [alerts, dismissedAlerts, permission]);

  return {
    requestPermission,
    permission,
    pushEnabled,
    subscribePush,
    unsubscribePush,
  };
}
