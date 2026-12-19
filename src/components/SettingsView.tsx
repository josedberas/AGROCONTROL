import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  BellRing,
  Check,
  CloudCheck,
  Copy,
  DatabaseBackup,
  Download,
  Gauge,
  History,
  Link2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  RotateCcw,
  Shield,
  Upload,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import {
  AgroDataset,
  AutoBackupStatus,
  EncargadoInviteRecord,
  PublicOriginStatus,
  UserAccount,
  UserRole,
} from '../types/agro';
import { api } from '../utils/api';
import { getFarmDisplayName } from '../utils/agroCalculations';
import {
  getNotificationPermissionState,
  requestMobileNotificationPermission,
} from '../utils/notifications';
import { ExcelBackupModule } from './ExcelBackupModule';
import { NotificationPreferencesCard } from './NotificationPreferencesCard';

interface SettingsViewProps {
  dataset: AgroDataset;
  activeFarmId?: string | null;
  currentUser: UserAccount;
  onRefresh: () => void;
  onLogout: () => void;
  onPreviewInvite?: (token: string) => Promise<void> | void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  dataset,
  activeFarmId,
  currentUser,
  onRefresh,
  onLogout,
  onPreviewInvite,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [autoBackup, setAutoBackup] = useState<AutoBackupStatus | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    role: 'encargado_bitacora' as UserRole,
    assignedFarmIds: [] as string[],
    hasPumpAccess: false,
  });
  const [notifPermission, setNotifPermission] = useState(() =>
    getNotificationPermissionState()
  );
  const [editingUserFarmsId, setEditingUserFarmsId] = useState<string | null>(null);
  const [draftUserFarms, setDraftUserFarms] = useState<string[]>([]);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const [invites, setInvites] = useState<EncargadoInviteRecord[]>([]);
  const [inviteForm, setInviteForm] = useState({
    label: '',
    assignedFarmIds:
      activeFarmId && activeFarmId !== 'all' ? [activeFarmId] : ([] as string[]),
    hasPumpAccess: false,
    maxUses: 1,
    expiresInDays: 7,
  });
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [publicStatus, setPublicStatus] = useState<PublicOriginStatus | null>(null);
  const [customOriginInput, setCustomOriginInput] = useState('');
  const [savingCustomOrigin, setSavingCustomOrigin] = useState(false);
  const [checkingOrigin, setCheckingOrigin] = useState(false);

  const loadSettingsData = useCallback(async () => {
    if (!isAdmin) return;
    const [usersRes, backupRes, invitesRes, publicRes] = await Promise.allSettled([
      api.listUsers(),
      api.getAutoBackupStatus(),
      api.listInvites(),
      api.getPublicOriginStatus(),
    ]);
    if (usersRes.status === 'fulfilled') setUsers(usersRes.value.users);
    if (backupRes.status === 'fulfilled') setAutoBackup(backupRes.value);
    if (invitesRes.status === 'fulfilled') setInvites(invitesRes.value.invites);
    if (publicRes.status === 'fulfilled') {
      setPublicStatus(publicRes.value);
      setCustomOriginInput(publicRes.value.customOrigin || '');
    }
  }, [isAdmin]);

  useEffect(() => {
    loadSettingsData();
  }, [loadSettingsData]);

  const farmNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    dataset.farms.forEach((f, idx) => {
      map.set(f.id, getFarmDisplayName(f, idx));
    });
    return map;
  }, [dataset.farms]);

  const toggleFarmSelection = (list: string[], farmId: string): string[] =>
    list.includes(farmId) ? list.filter((id) => id !== farmId) : [...list, farmId];

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const farmIds = newUser.role === 'admin' ? [] : newUser.assignedFarmIds;
      await api.createUser({
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        assignedFarmIds: farmIds,
        hasPumpAccess: newUser.role === 'admin' ? true : newUser.hasPumpAccess,
      });
      setNewUser({
        name: '',
        email: '',
        role: 'encargado_bitacora',
        assignedFarmIds: [],
        hasPumpAccess: false,
      });
      await loadSettingsData();
      setFeedback('Usuario autorizado correctamente para iniciar sesión con Google.');
    } catch (err: any) {
      setError(err?.message || 'Error al crear usuario.');
    }
  };

  const handleSaveUserFarms = async (userId: string) => {
    setError(null);
    setFeedback(null);
    setSavingUserId(userId);
    try {
      await api.updateUser(userId, { assignedFarmIds: draftUserFarms });
      setEditingUserFarmsId(null);
      await loadSettingsData();
      setFeedback('Fincas asignadas al usuario actualizadas correctamente.');
    } catch (err: any) {
      setError(err?.message || 'Error al actualizar fincas asignadas.');
    } finally {
      setSavingUserId(null);
    }
  };

  const getShareableOrigin = () => {
    if (publicStatus?.activeShareOrigin) {
      return publicStatus.activeShareOrigin;
    }
    if (typeof window === 'undefined') return '';
    const origin = window.location.origin;
    if (/^https:\/\/ais-dev-/i.test(origin)) {
      return origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
    }
    return origin;
  };

  const getInviteUrl = (token: string) => {
    return `${getShareableOrigin()}/?invite=${encodeURIComponent(token)}`;
  };

  const handleRecheckPublicOrigin = async () => {
    setCheckingOrigin(true);
    setError(null);
    try {
      const next = await api.getPublicOriginStatus();
      setPublicStatus(next);
      setCustomOriginInput(next.customOrigin || '');
      if (next.isShareReachable) {
        setFeedback(`Enlace público verificado en línea: ${next.activeShareOrigin}`);
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudo verificar la URL pública.');
    } finally {
      setCheckingOrigin(false);
    }
  };

  const handleSaveCustomOrigin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCustomOrigin(true);
    setError(null);
    setFeedback(null);
    try {
      await api.setPublicOrigin(customOriginInput.trim());
      const next = await api.getPublicOriginStatus();
      setPublicStatus(next);
      setCustomOriginInput(next.customOrigin || '');
      setFeedback(
        next.customOrigin
          ? `URL pública guardada y verificada: ${next.customOrigin}`
          : 'URL personalizada eliminada.'
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la URL pública.');
    } finally {
      setSavingCustomOrigin(false);
    }
  };

  const handleCopyInviteUrl = async (invite: EncargadoInviteRecord) => {
    const url = getInviteUrl(invite.token);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopiedInviteId(invite.id);
      setFeedback(
        publicStatus && !publicStatus.isShareReachable
          ? 'Enlace copiado. Recuerda publicar la app con el botón Share arriba (o configurar su URL pública) para que abra desde otro teléfono.'
          : 'Enlace compartible copiado. Ya puedes enviárselo por WhatsApp al encargado.'
      );
      window.setTimeout(() => {
        setCopiedInviteId((prev) => (prev === invite.id ? null : prev));
      }, 3000);
    } catch {
      setFeedback(`Copia este enlace manualmente: ${url}`);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setCreatingInvite(true);
    try {
      const res = await api.createInvite({
        label: inviteForm.label.trim() || 'Encargado de Campo',
        assignedFarmIds: inviteForm.assignedFarmIds,
        hasPumpAccess: inviteForm.hasPumpAccess,
        maxUses: inviteForm.maxUses,
        expiresInDays: inviteForm.expiresInDays,
      });
      setInviteForm((prev) => ({ ...prev, label: '' }));
      await loadSettingsData();
      if (res.invite) {
        await handleCopyInviteUrl(res.invite);
      } else {
        setFeedback('Enlace de invitación generado correctamente.');
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudo generar el enlace de invitación.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = (id: string, label?: string) => {
    setConfirmAction({
      title: 'Revocar enlace de invitación',
      message: `¿Deseas realmente eliminar y desactivar ${
        label ? `el enlace "${label}"` : 'este enlace de invitación'
      }? El encargado ya no podrá usarlo para registrarse.`,
      confirmLabel: 'Sí, revocar enlace',
      danger: true,
      onConfirm: async () => {
        setError(null);
        setFeedback(null);
        setRevokingInviteId(id);
        try {
          await api.revokeInvite(id);
          await loadSettingsData();
          setFeedback('Enlace de invitación revocado.');
        } catch (err: any) {
          setError(err?.message || 'No se pudo revocar el enlace.');
        } finally {
          setRevokingInviteId(null);
        }
      },
    });
  };

  const handleDownloadAutoBackup = async (fileName?: string) => {
    setBackupBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const data = await api.downloadAutoBackup(fileName);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        fileName ||
        `respaldo_finca_arrocera_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback('Archivo de respaldo descargado.');
    } catch (err: any) {
      setError(err?.message || 'No se pudo descargar el respaldo.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    setBackupBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.createBackupCheckpoint();
      await loadSettingsData();
      setFeedback('Punto de control guardado en la nube.');
    } catch (err: any) {
      setError(err?.message || 'Error al crear punto de control.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreAutoBackup = (fileName?: string) => {
    setConfirmAction({
      title: 'Restaurar respaldo desde la nube',
      message:
        'Se restaurarán todas las fincas, gastos, aplicaciones, gasoil, producción y liquidaciones desde el archivo automático en la nube.',
      confirmLabel: 'Sí, restaurar ahora',
      onConfirm: async () => {
        setBackupBusy(true);
        setError(null);
        setFeedback(null);
        try {
          await api.restoreAutoBackup(fileName);
          await loadSettingsData();
          onRefresh();
          setFeedback('Datos restaurados desde el respaldo en la nube.');
        } catch (err: any) {
          setError(err?.message || 'Error al restaurar desde la nube.');
        } finally {
          setBackupBusy(false);
        }
      },
    });
  };

  const handleRestoreFile = (file?: File) => {
    if (!file) return;
    setConfirmAction({
      title: 'Restaurar desde archivo JSON',
      message: `Se cargará el archivo "${file.name}" reemplazando los datos actuales.`,
      confirmLabel: 'Sí, importar respaldo',
      onConfirm: async () => {
        setBackupBusy(true);
        setError(null);
        setFeedback(null);
        try {
          const text = await file.text();
          const json = JSON.parse(text);
          await api.restoreBackup(json);
          await loadSettingsData();
          onRefresh();
          setFeedback('Respaldo importado correctamente.');
        } catch (err: any) {
          setError(err?.message || 'Archivo de respaldo inválido.');
        } finally {
          setBackupBusy(false);
          if (restoreInputRef.current) restoreInputRef.current.value = '';
        }
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#C6D4B0] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#135122] text-white font-bold flex items-center justify-center shrink-0">
            <UserIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#114C20]">
              Configuración del Sistema y Cuenta
            </h2>
            <p className="text-xs text-[#475569]">
              {currentUser.name} · {currentUser.email} ·{' '}
              <span className="capitalize font-semibold text-[#114C20]">
                {currentUser.role}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await requestMobileNotificationPermission();
              setNotifPermission(res);
              if (res === 'granted') {
                setFeedback('Notificaciones en este dispositivo activadas.');
              }
            }}
            className={`min-h-[40px] px-3.5 rounded-lg border text-xs font-bold flex items-center gap-2 cursor-pointer ${
              notifPermission === 'granted'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-[#8BAE5C] bg-[#F5F8F1] hover:bg-[#EBF2DE] text-[#114C20]'
            }`}
          >
            <BellRing className="w-4 h-4" />
            {notifPermission === 'granted'
              ? 'Alertas en teléfono activas'
              : 'Activar alertas en teléfono'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] px-4 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Cerrar Sesión
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
          {feedback}
        </div>
      )}

      {currentUser.role !== 'encargado_bitacora' && (
        <ExcelBackupModule
          dataset={dataset}
          activeFarmId={activeFarmId}
          canRestore={isAdmin}
          onRestored={() => {
            onRefresh();
            loadSettingsData();
          }}
        />
      )}

      <NotificationPreferencesCard userId={currentUser.uid || currentUser.id} />

      {isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Cloud Auto-Backup */}
          <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden flex flex-col">
            <div className="bg-[#114C20] text-white px-4 py-2.5 flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-2">
                <DatabaseBackup className="w-4 h-4" />
                Respaldo Automático en la Nube
              </span>
              <span className="text-[11px] font-medium text-[#DCE6CA] flex items-center gap-1">
                <CloudCheck className="w-3.5 h-3.5" />
                Activo
              </span>
            </div>

            <div className="p-4 space-y-3.5 text-xs text-[#475569] flex-1">
              <div className="bg-[#F4F8EC] border border-[#C6D4B0] rounded-lg p-3 space-y-1">
                <div className="font-bold text-[#114C20] flex items-center justify-between">
                  <span>respaldo_nube_automatico.json</span>
                  {autoBackup?.latest && (
                    <span className="text-[11px] font-normal tabular-nums">
                      {(autoBackup.latest.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                  )}
                </div>
                {autoBackup?.latest ? (
                  <>
                    <p className="text-[11px] text-[#334155]">
                      Última actualización:{' '}
                      <strong className="tabular-nums">
                        {new Date(autoBackup.latest.updatedAt).toLocaleString('es-DO')}
                      </strong>
                    </p>
                    <p className="text-[11px] tabular-nums">
                      {autoBackup.latest.farmsCount} fincas ·{' '}
                      {autoBackup.latest.expensesCount} gastos ·{' '}
                      {autoBackup.latest.applicationsCount} aplicaciones ·{' '}
                      {autoBackup.latest.gasoilCount} gasoil ·{' '}
                      {autoBackup.latest.productionCount} cosechas
                    </p>
                  </>
                ) : (
                  <p className="text-[11px]">Sincronizando respaldo...</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => handleDownloadAutoBackup()}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  Descargar Respaldo
                </button>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleCreateCheckpoint}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#4E7428] text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <History className="w-4 h-4" />
                  Punto de Control
                </button>
                <button
                  type="button"
                  disabled={backupBusy || !autoBackup?.latest}
                  onClick={() => handleRestoreAutoBackup()}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#4E7428] bg-[#EBF2DE] text-[#114C20] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restaurar Nube
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => handleRestoreFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => restoreInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#334155] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Subir JSON
                </button>
              </div>
            </div>
          </div>

          {/* Users & Permissions */}
          <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden">
            <div className="bg-[#114C20] text-white px-4 py-2.5 flex items-center gap-2 text-sm font-bold">
              <Shield className="w-4 h-4" />
              Control de Usuarios y Permisos
            </div>
            <div className="p-4 space-y-4">
              <div className="divide-y divide-[#E2E8F0] text-xs">
                {users.map((u) => {
                  const isEditingFarms = editingUserFarmsId === u.id;
                  const assignedLabels = (u.assignedFarmIds || [])
                    .map((fid) => farmNameMap.get(fid))
                    .filter((v): v is string => Boolean(v));

                  return (
                    <div key={u.id} className="py-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#1E293B] flex flex-wrap items-center gap-1.5">
                            <span>{u.name}</span>
                            {!u.active && (
                              <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                                Inactivo
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B] truncate">
                            {u.email.endsWith('@encargado.campo') && u.username
                              ? `Usuario / Tel: ${u.username}`
                              : u.email}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {u.role === 'admin' ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EBF2DE] text-[#114C20] text-[10px] font-semibold">
                                <MapPin className="w-2.5 h-2.5" />
                                Todas las fincas (Admin)
                              </span>
                            ) : assignedLabels.length > 0 ? (
                              assignedLabels.map((lbl, idx) => (
                                <span
                                  key={`${u.id}-farm-${idx}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EBF2DE] border border-[#C6D4B0] text-[#114C20] text-[10px] font-semibold"
                                >
                                  <MapPin className="w-2.5 h-2.5 text-[#4E7428]" />
                                  {lbl}
                                </span>
                              ))
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[#475569] text-[10px] font-medium">
                                Todas las fincas
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {u.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditingFarms) {
                                    setEditingUserFarmsId(null);
                                  } else {
                                    setEditingUserFarmsId(u.id);
                                    setDraftUserFarms(u.assignedFarmIds || []);
                                  }
                                }}
                                className="px-2 py-1 border border-[#8BAE5C] rounded bg-[#F5F8F1] hover:bg-[#EBF2DE] text-[#114C20] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <MapPin className="w-3 h-3" />
                                Asignar fincas
                              </button>

                              <button
                                type="button"
                                onClick={async () => {
                                  await api.updateUser(u.id, {
                                    hasPumpAccess: !u.hasPumpAccess,
                                  });
                                  await loadSettingsData();
                                }}
                                title="Habilitar o deshabilitar el Reloj de la Bomba para este usuario"
                                className={`px-2 py-1 border rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                                  u.hasPumpAccess
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                    : 'border-[#CBD5E1] bg-white text-[#64748B] hover:bg-slate-50'
                                }`}
                              >
                                <Gauge className="w-3 h-3" />
                                {u.hasPumpAccess ? 'Bomba: Sí' : 'Bomba: No'}
                              </button>
                            </>
                          )}

                          <select
                            value={u.role}
                            disabled={u.id === currentUser.id}
                            onChange={async (e) => {
                              await api.updateUser(u.id, { role: e.target.value });
                              await loadSettingsData();
                            }}
                            className="px-2 py-1 border border-[#CBD5E1] rounded bg-[#FAFBF7] text-xs"
                          >
                            <option value="admin">Administrador</option>
                            <option value="encargado">Encargado (Completo)</option>
                            <option value="encargado_bitacora">
                              Encargado Campo (Solo Bitácora, Siembra, Tareaje y Bomba)
                            </option>
                            <option value="visor">Solo Lectura</option>
                          </select>

                          {u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateUser(u.id, { active: !u.active });
                                await loadSettingsData();
                              }}
                              className={`px-2 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                                u.active
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                              }`}
                            >
                              {u.active ? 'Activo' : 'Activar'}
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingFarms && u.role !== 'admin' && (
                        <div className="p-2.5 rounded-lg bg-[#F5F8F1] border border-[#C6D4B0] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-[#114C20]">
                              Fincas asignadas a {u.name}:
                            </span>
                            <button
                              type="button"
                              onClick={() => setDraftUserFarms([])}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                                draftUserFarms.length === 0
                                  ? 'bg-[#114C20] text-white border-[#114C20]'
                                  : 'bg-white text-[#475569] border-[#CBD5E1]'
                              }`}
                            >
                              Todas las fincas
                            </button>
                          </div>

                          {dataset.farms.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {dataset.farms.map((farm, idx) => {
                                const selected = draftUserFarms.includes(farm.id);
                                return (
                                  <button
                                    key={farm.id}
                                    type="button"
                                    onClick={() =>
                                      setDraftUserFarms((prev) =>
                                        toggleFarmSelection(prev, farm.id)
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                      selected
                                        ? 'bg-[#114C20] text-white border-[#114C20]'
                                        : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#EBF2DE]'
                                    }`}
                                  >
                                    {selected && <Check className="w-3 h-3" />}
                                    {getFarmDisplayName(farm, idx)}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-[11px] text-[#64748B]">
                              No hay fincas registradas todavía.
                            </p>
                          )}

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingUserFarmsId(null)}
                              className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569] cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={savingUserId === u.id}
                              onClick={() => void handleSaveUserFarms(u.id)}
                              className="px-3 py-1 rounded bg-[#4E7428] hover:bg-[#3F601E] text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                            >
                              {savingUserId === u.id ? 'Guardando...' : 'Guardar fincas'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleCreateUser}
                className="border-t border-[#E2E8F0] pt-3 space-y-2.5 text-xs"
              >
                <div className="font-bold text-[#114C20] flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4" />
                  Agregar Usuario
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Nombre completo"
                    value={newUser.name}
                    onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Correo de Google"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                  />
                  <select
                    value={newUser.role}
                    onChange={(e) =>
                      setNewUser({ ...newUser, role: e.target.value as UserRole })
                    }
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white sm:col-span-2"
                  >
                    <option value="encargado_bitacora">
                      Encargado Campo (Solo Bitácora, Siembra, Tareaje y Bomba)
                    </option>
                    <option value="encargado">Encargado (Operaciones completas)</option>
                    <option value="visor">Visor / Contador (Solo lectura)</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>

                {newUser.role !== 'admin' && (
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#D4DFC1] bg-[#FAFBF7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newUser.hasPumpAccess}
                      onChange={(e) =>
                        setNewUser((prev) => ({
                          ...prev,
                          hasPumpAccess: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#114C20]"
                    />
                    <Gauge className="w-4 h-4 text-[#114C20]" />
                    <span className="font-semibold text-[#114C20]">
                      Habilitar Reloj de la Bomba (encender/apagar y registrar notas)
                    </span>
                  </label>
                )}

                {newUser.role !== 'admin' && dataset.farms.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#F5F8F1] border border-[#D4DFC1] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#114C20]">
                        Asignar finca(s) al usuario (opcional):
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setNewUser((prev) => ({ ...prev, assignedFarmIds: [] }))
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                          newUser.assignedFarmIds.length === 0
                            ? 'bg-[#114C20] text-white border-[#114C20]'
                            : 'bg-white text-[#475569] border-[#CBD5E1]'
                        }`}
                      >
                        Todas las fincas
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {dataset.farms.map((farm, idx) => {
                        const selected = newUser.assignedFarmIds.includes(farm.id);
                        return (
                          <button
                            key={farm.id}
                            type="button"
                            onClick={() =>
                              setNewUser((prev) => ({
                                ...prev,
                                assignedFarmIds: toggleFarmSelection(
                                  prev.assignedFarmIds,
                                  farm.id
                                ),
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                              selected
                                ? 'bg-[#114C20] text-white border-[#114C20]'
                                : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#EBF2DE]'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3" />}
                            {getFarmDisplayName(farm, idx)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-[#64748B]">
                      Si seleccionas fincas específicas (por ejemplo, Las Gordas), este usuario solo verá y reportará en esas fincas.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-lg bg-[#4E7428] text-white font-semibold cursor-pointer"
                >
                  Crear Usuario
                </button>
              </form>
            </div>
          </div>

          {/* Shareable Self-Signup Links for Encargados */}
          <div className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden lg:col-span-2">
            <div className="bg-[#114C20] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
              <span className="flex items-center gap-2">
                <Link2 className="w-4 h-4" />
                Enlaces Compartibles para Encargados (Autoregistro Limitado)
              </span>
              <span className="text-[11px] font-medium text-[#DCE6CA] flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                Sin acceso a gastos ni finanzas
              </span>
            </div>

            <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              <form
                onSubmit={handleCreateInvite}
                className="lg:col-span-5 bg-[#FAFBF7] border border-[#D4DFC1] rounded-lg p-3.5 space-y-3"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-[#114C20]">
                    Generar nuevo enlace para encargado
                  </div>
                  <p className="text-[11px] text-[#64748B]">
                    Quien se registre con este enlace solo tendrá acceso de{' '}
                    <strong>Encargado de Campo</strong> (Bitácora, Siembra, Tareaje
                    {inviteForm.hasPumpAccess ? ' y Reloj de la Bomba' : ''}). Nunca podrá ver gastos, aplicaciones, gasoil, producción ni liquidaciones.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#114C20] mb-1">
                    Nombre o referencia de la invitación
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Encargado Las Gordas"
                    value={inviteForm.label}
                    onChange={(e) =>
                      setInviteForm((prev) => ({ ...prev, label: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>

                {dataset.farms.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#F5F8F1] border border-[#D4DFC1] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#114C20]">
                        Finca(s) permitidas en este enlace:
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setInviteForm((prev) => ({
                            ...prev,
                            assignedFarmIds: [],
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                          inviteForm.assignedFarmIds.length === 0
                            ? 'bg-[#114C20] text-white border-[#114C20]'
                            : 'bg-white text-[#475569] border-[#CBD5E1]'
                        }`}
                      >
                        Todas las fincas
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {dataset.farms.map((farm, idx) => {
                        const selected = inviteForm.assignedFarmIds.includes(
                          farm.id
                        );
                        return (
                          <button
                            key={farm.id}
                            type="button"
                            onClick={() =>
                              setInviteForm((prev) => ({
                                ...prev,
                                assignedFarmIds: toggleFarmSelection(
                                  prev.assignedFarmIds,
                                  farm.id
                                ),
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                              selected
                                ? 'bg-[#114C20] text-white border-[#114C20]'
                                : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#EBF2DE]'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3" />}
                            {getFarmDisplayName(farm, idx)}
                          </button>
                        );
                      })}
                    </div>
                    {inviteForm.assignedFarmIds.length === 0 && (
                      <p className="text-[10px] text-amber-800 font-medium">
                        Recomendación: selecciona una finca específica (ej. Las Gordas) si no deseas que vea el tareaje o bitácora de las demás fincas.
                      </p>
                    )}
                  </div>
                )}

                <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#D4DFC1] bg-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteForm.hasPumpAccess}
                    onChange={(e) =>
                      setInviteForm((prev) => ({
                        ...prev,
                        hasPumpAccess: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-[#114C20]"
                  />
                  <Gauge className="w-4 h-4 text-[#114C20]" />
                  <span className="font-semibold text-[#114C20]">
                    Habilitar Reloj de la Bomba en este enlace
                  </span>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-[#114C20] mb-1">
                      Usos permitidos
                    </label>
                    <select
                      value={inviteForm.maxUses}
                      onChange={(e) =>
                        setInviteForm((prev) => ({
                          ...prev,
                          maxUses: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                    >
                      <option value={1}>1 uso (individual)</option>
                      <option value={3}>3 usos</option>
                      <option value={5}>5 usos</option>
                      <option value={0}>Ilimitado</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#114C20] mb-1">
                      Vigencia
                    </label>
                    <select
                      value={inviteForm.expiresInDays}
                      onChange={(e) =>
                        setInviteForm((prev) => ({
                          ...prev,
                          expiresInDays: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                    >
                      <option value={1}>24 horas</option>
                      <option value={7}>7 días</option>
                      <option value={30}>30 días</option>
                      <option value={0}>Sin vencimiento</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={creatingInvite}
                  className="w-full min-h-[40px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Link2 className="w-4 h-4" />
                  {creatingInvite ? 'Generando enlace...' : 'Generar Enlace Compartible'}
                </button>
              </form>

              <div className="lg:col-span-7 space-y-2.5">
                <div className="font-bold text-[#114C20] flex flex-wrap items-center justify-between gap-2">
                  <span>Enlaces generados ({invites.length})</span>
                  <button
                    type="button"
                    disabled={checkingOrigin}
                    onClick={() => void handleRecheckPublicOrigin()}
                    className="text-[11px] font-semibold text-[#114C20] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    {checkingOrigin ? 'Verificando URL...' : 'Reverificar disponibilidad'}
                  </button>
                </div>
                {publicStatus && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] space-y-2 ${
                      publicStatus.isShareReachable
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    {publicStatus.isShareReachable ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Enlace público en línea: <strong>{publicStatus.activeShareOrigin}</strong> (el encargado puede abrirlo desde WhatsApp sin cuenta de Google).
                        </span>
                      </div>
                    ) : (
                      <>
                        <div>
                          <strong>Atención:</strong> La URL pública compartida ({publicStatus.preOrigin || 'ais-pre-...'}) aún responde{' '}
                          <strong>{publicStatus.preStatus || 404}</strong> porque la app todavía está solo en modo desarrollo privado.
                          <br />
                          Para que funcione en el teléfono del encargado, pulsa el botón <strong>Share / Publicar</strong> arriba en AI Studio (o pega aquí la URL si ya la desplegaste en Cloud Run), y luego toca <strong>Reverificar disponibilidad</strong>.
                        </div>
                        <form onSubmit={handleSaveCustomOrigin} className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="url"
                            value={customOriginInput}
                            onChange={(e) => setCustomOriginInput(e.target.value)}
                            placeholder="https://tu-app-publicada.us-east1.run.app"
                            className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-amber-300 bg-white text-[11px] text-[#1E293B]"
                          />
                          <button
                            type="submit"
                            disabled={savingCustomOrigin}
                            className="px-3 py-1.5 rounded bg-[#114C20] hover:bg-[#19662D] text-white font-bold text-[11px] cursor-pointer disabled:opacity-60"
                          >
                            {savingCustomOrigin ? 'Verificando...' : 'Guardar URL'}
                          </button>
                        </form>
                      </>
                    )}
                  </div>
                )}

                {invites.length === 0 ? (
                  <div className="p-6 rounded-lg border border-dashed border-[#C6D4B0] bg-[#FAFBF7] text-center text-[#64748B]">
                    Aún no has generado enlaces compartibles. Crea uno a la izquierda para enviárselo a un encargado.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                    {invites.map((inv) => {
                      const isExpired = inv.expiresAt
                        ? new Date(inv.expiresAt).getTime() <= Date.now()
                        : false;
                      const isExhausted =
                        inv.maxUses > 0 && inv.usedCount >= inv.maxUses;
                      const isUsable = inv.active && !isExpired && !isExhausted;
                      const shareUrl = getInviteUrl(inv.token);
                      const farmNamesList = (inv.assignedFarmIds || [])
                        .map((fid) => farmNameMap.get(fid))
                        .filter((v): v is string => Boolean(v));
                      const whatsappText = `Hola, usa este enlace para crear tu cuenta de Encargado en Control de Finca Arrocera (${inv.label}): ${shareUrl}`;

                      return (
                        <div
                          key={inv.id}
                          className={`p-3 rounded-lg border space-y-2 ${
                            isUsable
                              ? 'bg-white border-[#C6D4B0]'
                              : 'bg-slate-50 border-[#E2E8F0] opacity-80'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#1E293B]">
                                {inv.label}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  !inv.active
                                    ? 'bg-red-100 text-red-800'
                                    : isExhausted
                                    ? 'bg-amber-100 text-amber-800'
                                    : isExpired
                                    ? 'bg-slate-200 text-slate-700'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {!inv.active
                                  ? 'Revocado'
                                  : isExhausted
                                  ? 'Agotado'
                                  : isExpired
                                  ? 'Vencido'
                                  : 'Activo'}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#EBF2DE] text-[#114C20] text-[10px] font-semibold">
                                Solo Campo
                              </span>
                            </div>

                            <span className="text-[11px] text-[#64748B] tabular-nums">
                              Usos: {inv.usedCount}/
                              {inv.maxUses > 0 ? inv.maxUses : 'Ilimitado'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            {farmNamesList.length > 0 ? (
                              farmNamesList.map((fname, idx) => (
                                <span
                                  key={`${inv.id}-f-${idx}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F5F8F1] border border-[#C6D4B0] text-[#114C20] font-semibold"
                                >
                                  <MapPin className="w-2.5 h-2.5 text-[#4E7428]" />
                                  {fname}
                                </span>
                              ))
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[#475569]">
                                Todas las fincas
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${
                                inv.hasPumpAccess
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 border-[#CBD5E1] text-[#64748B]'
                              }`}
                            >
                              <Gauge className="w-2.5 h-2.5" />
                              {inv.hasPumpAccess ? 'Bomba: Sí' : 'Bomba: No'}
                            </span>
                            {inv.expiresAt && (
                              <span className="text-[#64748B]">
                                · Vence:{' '}
                                {new Date(inv.expiresAt).toLocaleDateString('es-DO')}
                              </span>
                            )}
                          </div>

                          {inv.lastUsedBy && (
                            <div className="text-[10px] text-[#475569]">
                              Último registro: <strong>{inv.lastUsedBy}</strong>
                              {inv.lastUsedAt
                                ? ` (${new Date(inv.lastUsedAt).toLocaleString('es-DO')})`
                                : ''}
                            </div>
                          )}

                          {isUsable && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <input
                                type="text"
                                readOnly
                                value={shareUrl}
                                onFocus={(e) => e.currentTarget.select()}
                                className="flex-1 min-w-[160px] px-2 py-1.5 rounded border border-[#CBD5E1] bg-[#FAFBF7] text-[11px] text-[#334155] font-mono"
                              />
                              <button
                                type="button"
                                onClick={() => void handleCopyInviteUrl(inv)}
                                className="px-2.5 py-1.5 rounded bg-[#4E7428] hover:bg-[#3F601E] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                {copiedInviteId === inv.id ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                {copiedInviteId === inv.id ? 'Copiado' : 'Copiar'}
                              </button>
                              {onPreviewInvite && (
                                <button
                                  type="button"
                                  onClick={() => void onPreviewInvite(inv.token)}
                                  title="Abrir pantalla de registro de encargado aquí mismo para probar el enlace"
                                  className="px-2.5 py-1.5 rounded border border-[#8BAE5C] bg-[#F5F8F1] hover:bg-[#EBF2DE] text-[#114C20] text-[11px] font-bold cursor-pointer"
                                >
                                  Probar aquí
                                </button>
                              )}
                              <a
                                href={`https://wa.me/?text=${encodeURIComponent(
                                  whatsappText
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 rounded bg-[#25D366] hover:bg-[#1EBE5D] text-white text-[11px] font-bold flex items-center gap-1"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                WhatsApp
                              </a>
                              <button
                                type="button"
                                disabled={revokingInviteId === inv.id}
                                onClick={() => handleRevokeInvite(inv.id, inv.label)}
                                className="px-2.5 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                <Ban className="w-3 h-3" />
                                Revocar
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#D4DFC1] rounded-xl p-5 text-xs text-[#475569] space-y-1.5">
          <div>
            Tu cuenta tiene acceso de{' '}
            <strong className="text-[#114C20]">
              {currentUser.role === 'encargado_bitacora'
                ? 'Encargado de Campo (Bitácora, Siembra, Tareaje y Bomba)'
                : currentUser.role}
            </strong>
            .
          </div>
          {currentUser.role === 'encargado_bitacora' && (
            <p className="text-[11px] text-[#64748B]">
              Tienes habilitado el acceso a la bitácora diaria de actividades, mensajería con administración, tareaje y fecha de siembra de tus fincas asignadas
              {currentUser.hasPumpAccess ? ' y el control del Reloj de la Bomba' : ''}.
            </p>
          )}
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#114C20]">
              {confirmAction.title}
            </h3>
            <p className="text-xs text-[#334155] leading-relaxed">
              {confirmAction.message}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[38px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmAction.onConfirm;
                  setConfirmAction(null);
                  await fn();
                }}
                className={`min-h-[38px] px-4 rounded-lg text-white text-xs font-semibold cursor-pointer ${
                  confirmAction.danger
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-[#114C20] hover:bg-[#19662D]'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
