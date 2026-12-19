import type {
  NotificationPreferences,
  NotificationSoundType,
  NotificationVibrationPattern,
} from '../types/agro';

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let activePrefsUserId = 'default';

export const NOTIF_PREFS_CHANGED_EVENT = 'agro-notif-prefs-changed';

export const NOTIFICATION_SOUND_OPTIONS: {
  id: NotificationSoundType;
  label: string;
  description: string;
}[] = [
  {
    id: 'campana_suave',
    label: 'Campana suave',
    description: 'Tono cálido clásico de alerta',
  },
  {
    id: 'gotas_cristal',
    label: 'Gotas cristalinas',
    description: 'Tres notas claras ideales para lluvias',
  },
  {
    id: 'alerta_lluvia',
    label: 'Alerta de clima',
    description: 'Melodía doble de aviso meteorológico',
  },
  {
    id: 'timbre_campo',
    label: 'Timbre doble',
    description: 'Doble toque nítido fácil de oír',
  },
  {
    id: 'alarma_urgente',
    label: 'Alerta urgente',
    description: 'Tres pulsos altos para avisos críticos',
  },
  {
    id: 'silencio',
    label: 'Sin sonido',
    description: 'Silencio (solo visual o vibración)',
  },
];

export const NOTIFICATION_VIBRATION_OPTIONS: {
  id: NotificationVibrationPattern;
  label: string;
  description: string;
  pattern: number[];
}[] = [
  {
    id: 'suave',
    label: 'Pulso corto',
    description: 'Una vibración breve y discreta',
    pattern: [110],
  },
  {
    id: 'doble',
    label: 'Doble toque',
    description: 'Dos vibraciones seguidas',
    pattern: [160, 80, 160],
  },
  {
    id: 'urgente',
    label: 'Urgente (3 pulsos)',
    description: 'Tres vibraciones intensas',
    pattern: [220, 90, 220, 90, 280],
  },
  {
    id: 'larga',
    label: 'Vibración larga',
    description: 'Un pulso continuo prolongado',
    pattern: [450],
  },
  {
    id: 'desactivada',
    label: 'Sin vibración',
    description: 'Mantener vibración apagada',
    pattern: [],
  },
];

const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  soundEnabled: true,
  soundType: 'campana_suave',
  vibrationEnabled: true,
  vibrationPattern: 'doble',
};

function getPrefsStorageKey(userId?: string | null): string {
  const safeId = String(userId || activePrefsUserId || 'default').trim() || 'default';
  return `agro_notif_prefs_v1:${safeId}`;
}

export function setNotificationPrefsUser(userId?: string | null) {
  activePrefsUserId = String(userId || 'default').trim() || 'default';
}

export function getNotificationPreferences(
  userId?: string | null
): NotificationPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(getPrefsStorageKey(userId));
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    const validSound = NOTIFICATION_SOUND_OPTIONS.some((o) => o.id === parsed.soundType)
      ? (parsed.soundType as NotificationSoundType)
      : DEFAULT_NOTIFICATION_PREFS.soundType;
    const validVib = NOTIFICATION_VIBRATION_OPTIONS.some(
      (o) => o.id === parsed.vibrationPattern
    )
      ? (parsed.vibrationPattern as NotificationVibrationPattern)
      : DEFAULT_NOTIFICATION_PREFS.vibrationPattern;

    return {
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_NOTIFICATION_PREFS.soundEnabled,
      soundType: validSound,
      vibrationEnabled:
        typeof parsed.vibrationEnabled === 'boolean'
          ? parsed.vibrationEnabled
          : DEFAULT_NOTIFICATION_PREFS.vibrationEnabled,
      vibrationPattern: validVib,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPreferences(
  next: NotificationPreferences,
  userId?: string | null
): NotificationPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getPrefsStorageKey(userId), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(NOTIF_PREFS_CHANGED_EVENT, { detail: next }));
    } catch {
      // ignore localStorage quota/privacy errors
    }
  }
  return next;
}

export function isDeviceVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function getActiveVibrationArray(prefs?: NotificationPreferences): number[] {
  const p = prefs || getNotificationPreferences();
  if (!p.vibrationEnabled || p.vibrationPattern === 'desactivada') {
    return [];
  }
  const found = NOTIFICATION_VIBRATION_OPTIONS.find(
    (o) => o.id === p.vibrationPattern
  );
  return found ? found.pattern : [160, 80, 160];
}

export function triggerNotificationVibration(
  overridePattern?: NotificationVibrationPattern
): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  const prefs = getNotificationPreferences();
  const effectivePrefs: NotificationPreferences = overridePattern
    ? {
        ...prefs,
        vibrationEnabled: overridePattern !== 'desactivada',
        vibrationPattern: overridePattern,
      }
    : prefs;
  const arr = getActiveVibrationArray(effectivePrefs);
  if (arr.length === 0) return false;
  try {
    return navigator.vibrate(arr);
  } catch {
    return false;
  }
}

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export function getNotificationPermissionState():
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestMobileNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  await registerNotificationServiceWorker();
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return Notification.permission;
  }
}

function scheduleTone(
  ctx: AudioContext,
  startOffset: number,
  duration: number,
  freqStart: number,
  freqEnd: number,
  type: OscillatorType,
  peakGain = 0.08
) {
  const startAt = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startAt);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      startAt + duration * 0.65
    );
  }
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peakGain, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0008, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

export function playNotificationChime(overrideSound?: NotificationSoundType) {
  if (typeof window === 'undefined') return;
  const prefs = getNotificationPreferences();
  const soundToPlay: NotificationSoundType =
    overrideSound ?? (prefs.soundEnabled ? prefs.soundType : 'silencio');
  if (soundToPlay === 'silencio') return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    let closeDelayMs = 650;
    if (soundToPlay === 'campana_suave') {
      scheduleTone(ctx, 0, 0.3, 880, 1175, 'sine', 0.07);
      closeDelayMs = 450;
    } else if (soundToPlay === 'gotas_cristal') {
      scheduleTone(ctx, 0, 0.16, 987.77, 1046.5, 'sine', 0.07);
      scheduleTone(ctx, 0.13, 0.18, 1318.5, 1396.9, 'sine', 0.075);
      scheduleTone(ctx, 0.27, 0.26, 1567.98, 1567.98, 'sine', 0.065);
      closeDelayMs = 680;
    } else if (soundToPlay === 'alerta_lluvia') {
      scheduleTone(ctx, 0, 0.22, 659.25, 783.99, 'triangle', 0.08);
      scheduleTone(ctx, 0.2, 0.26, 880, 659.25, 'sine', 0.08);
      closeDelayMs = 620;
    } else if (soundToPlay === 'timbre_campo') {
      scheduleTone(ctx, 0, 0.15, 783.99, 1046.5, 'triangle', 0.09);
      scheduleTone(ctx, 0.2, 0.2, 783.99, 1046.5, 'triangle', 0.09);
      closeDelayMs = 550;
    } else if (soundToPlay === 'alarma_urgente') {
      scheduleTone(ctx, 0, 0.13, 980, 1320, 'sawtooth', 0.045);
      scheduleTone(ctx, 0.17, 0.13, 980, 1320, 'sawtooth', 0.045);
      scheduleTone(ctx, 0.34, 0.22, 1175, 1480, 'sawtooth', 0.05);
      closeDelayMs = 700;
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, closeDelayMs);
  } catch {
    // ignore autoplay audio blocks
  }
}

export function previewNotificationFeedback(prefs?: NotificationPreferences) {
  const p = prefs || getNotificationPreferences();
  if (p.soundEnabled && p.soundType !== 'silencio') {
    playNotificationChime(p.soundType);
  }
  if (p.vibrationEnabled && p.vibrationPattern !== 'desactivada') {
    triggerNotificationVibration(p.vibrationPattern);
  }
}

export async function sendMobileNotification(
  title: string,
  body: string,
  tag?: string,
  options?: { requireInteraction?: boolean; url?: string }
): Promise<boolean> {
  const prefs = getNotificationPreferences();
  playNotificationChime();
  const vibrateArray = getActiveVibrationArray(prefs);
  if (vibrateArray.length > 0) {
    triggerNotificationVibration();
  }

  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return false;
  }

  const isSilent = !prefs.soundEnabled || prefs.soundType === 'silencio';

  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        tag: tag || `agro-${Date.now()}`,
        renotify: true,
        silent: isSilent,
        requireInteraction: Boolean(options?.requireInteraction),
        data: options?.url ? { url: options.url } : undefined,
        ...(vibrateArray.length > 0 ? { vibrate: vibrateArray } : {}),
      } as NotificationOptions);
      return true;
    }
  } catch {
    // fallback to standard browser Notification
  }

  try {
    new Notification(title, {
      body,
      tag: tag || `agro-${Date.now()}`,
      silent: isSilent,
      requireInteraction: Boolean(options?.requireInteraction),
    });
    return true;
  } catch {
    return false;
  }
}
