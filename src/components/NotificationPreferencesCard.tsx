import React, { useEffect, useState } from 'react';
import { BellRing, Smartphone, Volume2, VolumeX } from 'lucide-react';
import type {
  NotificationPreferences,
  NotificationSoundType,
  NotificationVibrationPattern,
} from '../types/agro';
import {
  getNotificationPermissionState,
  getNotificationPreferences,
  isDeviceVibrationSupported,
  NOTIF_PREFS_CHANGED_EVENT,
  NOTIFICATION_SOUND_OPTIONS,
  NOTIFICATION_VIBRATION_OPTIONS,
  playNotificationChime,
  previewNotificationFeedback,
  requestMobileNotificationPermission,
  saveNotificationPreferences,
  sendMobileNotification,
  triggerNotificationVibration,
} from '../utils/notifications';

interface NotificationPreferencesCardProps {
  userId?: string | null;
  compact?: boolean;
}

export const NotificationPreferencesCard: React.FC<NotificationPreferencesCardProps> = ({
  userId,
  compact = false,
}) => {
  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    getNotificationPreferences(userId)
  );
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const vibrationSupported = isDeviceVibrationSupported();

  useEffect(() => {
    setPrefs(getNotificationPreferences(userId));
  }, [userId]);

  useEffect(() => {
    const sync = () => {
      setPrefs(getNotificationPreferences(userId));
    };
    window.addEventListener(NOTIF_PREFS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(NOTIF_PREFS_CHANGED_EVENT, sync);
  }, [userId]);

  const updatePrefs = (patch: Partial<NotificationPreferences>) => {
    const next: NotificationPreferences = {
      ...prefs,
      ...patch,
    };
    setPrefs(next);
    saveNotificationPreferences(next, userId);
    return next;
  };

  const handleSelectSound = (soundId: NotificationSoundType) => {
    const next = updatePrefs({
      soundType: soundId,
      soundEnabled: soundId !== 'silencio',
    });
    if (next.soundEnabled && next.soundType !== 'silencio') {
      playNotificationChime(next.soundType);
    }
    setTestMessage(
      soundId === 'silencio'
        ? 'Sonido silenciado para nuevas notificaciones.'
        : 'Tono de notificación guardado.'
    );
  };

  const handleSelectVibration = (patternId: NotificationVibrationPattern) => {
    const next = updatePrefs({
      vibrationPattern: patternId,
      vibrationEnabled: patternId !== 'desactivada',
    });
    if (next.vibrationEnabled && next.vibrationPattern !== 'desactivada') {
      triggerNotificationVibration(next.vibrationPattern);
    }
    setTestMessage(
      patternId === 'desactivada'
        ? 'Vibración desactivada.'
        : 'Patrón de vibración guardado.'
    );
  };

  const handleTestCompleteNotification = async () => {
    setTestMessage(null);
    const perm = getNotificationPermissionState();
    if (perm === 'default') {
      await requestMobileNotificationPermission();
    }
    previewNotificationFeedback(prefs);
    const showedPush = await sendMobileNotification(
      'Prueba de alerta AGROCONTROL',
      'Así sonará y vibrará tu dispositivo cuando llegue una alerta de lluvia o campo.',
      'agro-test-pref'
    );
    setTestMessage(
      showedPush
        ? 'Alerta de prueba reproducida y enviada al dispositivo.'
        : 'Vista previa de sonido y vibración reproducida en pantalla.'
    );
  };

  return (
    <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden">
      <div className="bg-[#114C20] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
        <span className="flex items-center gap-2">
          <Volume2 className="w-4 h-4" />
          Sonido y Vibración de Notificaciones
        </span>
        <button
          type="button"
          onClick={() => void handleTestCompleteNotification()}
          className="px-2.5 py-1 rounded-lg bg-[#54AB2E] hover:bg-[#489824] text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <BellRing className="w-3.5 h-3.5" />
          Probar ahora
        </button>
      </div>

      <div className={`p-4 text-xs space-y-4 ${compact ? '' : 'sm:p-5'}`}>
        {testMessage && (
          <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-medium">
            {testMessage}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Sound Selection */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[#0F2417] flex items-center gap-1.5">
                  {prefs.soundEnabled && prefs.soundType !== 'silencio' ? (
                    <Volume2 className="w-4 h-4 text-[#114C20]" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-[#64748B]" />
                  )}
                  Tipo de sonido al recibir alertas
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Toca una opción para escucharla y dejarla guardada en tu cuenta.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#114C20] cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={prefs.soundEnabled && prefs.soundType !== 'silencio'}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    const nextType: NotificationSoundType =
                      enabled && prefs.soundType === 'silencio'
                        ? 'campana_suave'
                        : !enabled
                        ? 'silencio'
                        : prefs.soundType;
                    const next = updatePrefs({
                      soundEnabled: enabled,
                      soundType: nextType,
                    });
                    if (next.soundEnabled && next.soundType !== 'silencio') {
                      playNotificationChime(next.soundType);
                    }
                  }}
                  className="w-4 h-4 accent-[#114C20]"
                />
                <span>{prefs.soundEnabled && prefs.soundType !== 'silencio' ? 'Activo' : 'Silencio'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {NOTIFICATION_SOUND_OPTIONS.map((opt) => {
                const selected =
                  (!prefs.soundEnabled && opt.id === 'silencio') ||
                  (prefs.soundEnabled && prefs.soundType === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectSound(opt.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#E3F3DD] border-[#114C20] text-[#0F2417] ring-1 ring-[#114C20]/30'
                        : 'bg-[#FAFBF7] border-[#DCE6D0] hover:bg-[#F1F6E8] text-[#334155]'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between gap-1">
                      <span>{opt.label}</span>
                      {selected && (
                        <span className="text-[10px] font-extrabold text-[#114C20]">
                          Activo
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Vibration Selection */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[#0F2417] flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-[#114C20]" />
                  Vibración de notificaciones
                </div>
                <p className="text-[11px] text-[#64748B]">
                  Configura la intensidad y patrón de vibración en teléfonos compatibles.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#114C20] cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={prefs.vibrationEnabled && prefs.vibrationPattern !== 'desactivada'}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    const nextPattern: NotificationVibrationPattern =
                      enabled && prefs.vibrationPattern === 'desactivada'
                        ? 'doble'
                        : !enabled
                        ? 'desactivada'
                        : prefs.vibrationPattern;
                    const next = updatePrefs({
                      vibrationEnabled: enabled,
                      vibrationPattern: nextPattern,
                    });
                    if (next.vibrationEnabled && next.vibrationPattern !== 'desactivada') {
                      triggerNotificationVibration(next.vibrationPattern);
                    }
                  }}
                  className="w-4 h-4 accent-[#114C20]"
                />
                <span>
                  {prefs.vibrationEnabled && prefs.vibrationPattern !== 'desactivada'
                    ? 'Activa'
                    : 'Apagada'}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {NOTIFICATION_VIBRATION_OPTIONS.map((opt) => {
                const selected =
                  (!prefs.vibrationEnabled && opt.id === 'desactivada') ||
                  (prefs.vibrationEnabled && prefs.vibrationPattern === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectVibration(opt.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#E3F3DD] border-[#114C20] text-[#0F2417] ring-1 ring-[#114C20]/30'
                        : 'bg-[#FAFBF7] border-[#DCE6D0] hover:bg-[#F1F6E8] text-[#334155]'
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between gap-1">
                      <span>{opt.label}</span>
                      {selected && (
                        <span className="text-[10px] font-extrabold text-[#114C20]">
                          Activo
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>

            {!vibrationSupported && (
              <p className="text-[11px] text-[#64748B] bg-[#FAFBF7] border border-[#E2E8F0] rounded-lg px-2.5 py-2">
                Tu preferencia quedará guardada. En computadoras sin motor de vibración no se sentirá al probar, pero sí vibrará al abrir la app desde teléfonos compatibles.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
