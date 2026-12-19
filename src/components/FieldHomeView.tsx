import React, { useState } from 'react';
import {
  BellRing,
  Calendar,
  Gauge,
  MapPin,
  MessageCircle,
  Sprout,
  Wheat,
} from 'lucide-react';
import {
  DailyLogRecord,
  Farm,
  PumpSessionRecord,
  RiceVariety,
  UserAccount,
} from '../types/agro';
import {
  calculateCropAgeDays,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveFarmHarvestSummary,
} from '../utils/agroCalculations';
import {
  getNotificationPermissionState,
  requestMobileNotificationPermission,
} from '../utils/notifications';

interface FieldHomeViewProps {
  farms: Farm[];
  varietiesCatalog?: RiceVariety[];
  dailyLogs: DailyLogRecord[];
  pumpSessions: PumpSessionRecord[];
  currentUser: UserAccount;
  selectedFarmId: string;
  onSelectFarm?: (farmId: string) => void;
  onOpenBitacora: () => void;
  onOpenPumpClock?: () => void;
}

export const FieldHomeView: React.FC<FieldHomeViewProps> = ({
  farms,
  varietiesCatalog = [],
  dailyLogs,
  pumpSessions,
  currentUser,
  selectedFarmId,
  onSelectFarm,
  onOpenBitacora,
  onOpenPumpClock,
}) => {
  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermissionState());

  const showPumpShortcut =
    Boolean(onOpenPumpClock) &&
    (Boolean(currentUser.hasPumpAccess) || farms.some((f) => Boolean(f.usesPump)));

  const visibleFarms =
    selectedFarmId && selectedFarmId !== 'all'
      ? farms.filter((f) => f.id === selectedFarmId)
      : farms;

  const unreadMessagesCount = dailyLogs.filter((l) =>
    l.messages.some((m) => !m.isReadByField)
  ).length;

  const runningPumpsCount = pumpSessions.filter(
    (s) => s.status === 'running'
  ).length;

  const handleEnableNotifications = async () => {
    const res = await requestMobileNotificationPermission();
    setNotifPerm(res);
  };

  return (
    <div className="space-y-4">
      {/* Encargado Greeting & Primary Quick Access */}
      <div className="bg-white border border-[#C6D4B0] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#114C20]">
              Hola, {currentUser.name}
            </h2>
            <p className="text-xs text-[#475569]">
              Panel operativo de campo: consulta fecha de siembra, tareaje, envía mensajes en la bitácora y controla el reloj de la bomba.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenBitacora}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white text-xs font-extrabold flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 fill-white" />
              <span>Abrir Bitácora y Mensajes</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#114C20] text-white text-[10px] font-extrabold tabular-nums">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            {showPumpShortcut && onOpenPumpClock && (
              <button
                type="button"
                onClick={onOpenPumpClock}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-extrabold flex items-center gap-2 shadow-xs cursor-pointer"
              >
                <Gauge className="w-4 h-4" />
                <span>Reloj de la Bomba</span>
                {runningPumpsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-[#0F2417] text-[10px] font-extrabold tabular-nums">
                    Activa
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {notifPerm === 'default' && (
          <div className="bg-[#F5F8F1] border border-[#C6D4B0] rounded-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#114C20] font-medium flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#25D366] shrink-0" />
              Activa las notificaciones en tu teléfono para recibir avisos cuando el administrador te responda en la bitácora.
            </span>
            <button
              type="button"
              onClick={handleEnableNotifications}
              className="px-3 py-1.5 rounded-lg bg-[#114C20] text-white font-bold cursor-pointer"
            >
              Activar alertas
            </button>
          </div>
        )}
      </div>

      {/* Assigned Farms Summary (Zero Financial Data) */}
      {visibleFarms.length === 0 ? (
        <div className="bg-white border border-[#D4DFC1] rounded-xl p-6 text-center text-xs text-[#64748B]">
          No tienes fincas asignadas actualmente. Pide al administrador que te asigne tu finca desde Configuración.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleFarms.map((farm) => {
            const idx = farms.findIndex((f) => f.id === farm.id);
            const displayName = getFarmDisplayName(farm, idx >= 0 ? idx : undefined);
            const cropAgeDays = calculateCropAgeDays(farm.fechaSiembra);
            const harvest = resolveFarmHarvestSummary(farm, varietiesCatalog);
            const isRunningHere = pumpSessions.some(
              (s) => s.fincaId === farm.id && s.status === 'running'
            );

            return (
              <div
                key={farm.id}
                className="bg-white border border-[#D4DFC1] rounded-xl overflow-hidden flex flex-col shadow-2xs"
              >
                <div className="bg-[#114C20] text-white px-4 py-3 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#A7E36A]" />
                      {displayName}
                    </h3>
                    <p className="text-[11px] text-[#DCE6CA]">
                      {farm.etapaActual || 'Etapa en curso'}
                      {farm.direccion ? ` · ${farm.direccion}` : ''}
                    </p>
                  </div>
                  {onSelectFarm && selectedFarmId !== farm.id && (
                    <button
                      type="button"
                      onClick={() => onSelectFarm(farm.id)}
                      className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-[11px] font-bold cursor-pointer"
                    >
                      Seleccionar
                    </button>
                  )}
                </div>

                <div className="p-4 space-y-3 text-xs flex-1">
                  {/* Tareaje + Siembra Metrics */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-[#F5F8F1] border border-[#DCE6D0] rounded-lg p-3">
                      <div className="text-[11px] text-[#64748B] font-semibold flex items-center gap-1">
                        <Wheat className="w-3.5 h-3.5 text-[#4E7428]" />
                        Tareaje Total
                      </div>
                      <div className="text-lg font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {formatNumber(farm.areaTotalTareas, 2)} tareas
                      </div>
                    </div>

                    <div className="bg-[#F5F8F1] border border-[#DCE6D0] rounded-lg p-3">
                      <div className="text-[11px] text-[#64748B] font-semibold flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#4E7428]" />
                        Fecha de Siembra
                      </div>
                      <div className="text-sm font-extrabold text-[#114C20] tabular-nums mt-0.5">
                        {farm.fechaSiembra ? formatDateDisplay(farm.fechaSiembra) : '—'}
                      </div>
                      {farm.fechaSiembra && (
                        <div className="text-[11px] text-[#4E7428] font-semibold">
                          Edad: {cropAgeDays} días
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Variedades & Cosecha Estimada */}
                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                    <div>
                      <span className="text-[#64748B] block">Variedad(es)</span>
                      <span className="font-bold text-[#1E293B] flex items-center gap-1 mt-0.5">
                        <Sprout className="w-3.5 h-3.5 text-[#4E7428]" />
                        {farm.variedades.length > 0 ? farm.variedades.join(', ') : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">Cosecha estimada</span>
                      <span className="font-bold text-[#1E293B] mt-0.5 block">
                        {harvest.fechaEstCosecha
                          ? formatDateDisplay(harvest.fechaEstCosecha)
                          : '—'}
                        {harvest.daysRemaining !== null && harvest.daysRemaining >= 0
                          ? ` (${harvest.daysRemaining} d)`
                          : ''}
                      </span>
                    </div>
                  </div>

                  {/* Parcelas / Lotes con su tareaje */}
                  {farm.campos.length > 0 && (
                    <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                      <div className="text-[11px] font-bold text-[#114C20]">
                        Parcelas / Lotes ({farm.campos.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {farm.campos.map((c) => (
                          <div
                            key={c.id}
                            className="px-2.5 py-1 rounded-lg bg-[#FAFBF7] border border-[#DCE6D0] text-[11px]"
                          >
                            <span className="font-bold text-[#114C20]">
                              {c.nombre || 'Lote'}
                            </span>{' '}
                            <span className="text-[#475569] tabular-nums">
                              · {formatNumber(c.areaTareas, 1)} ta
                            </span>
                            {c.variedad ? (
                              <span className="text-[#64748B]"> · {c.variedad}</span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Footer shortcuts */}
                  <div className="border-t border-[#E2E8F0] pt-3 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={onOpenBitacora}
                      className="px-3 py-1.5 rounded-lg bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                      Escribir en Bitácora
                    </button>

                    {farm.usesPump && showPumpShortcut && onOpenPumpClock && (
                      <button
                        type="button"
                        onClick={onOpenPumpClock}
                        className={`px-3 py-1.5 rounded-lg font-bold text-[11px] flex items-center gap-1.5 cursor-pointer ${
                          isRunningHere
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#114C20] text-white hover:bg-[#19662D]'
                        }`}
                      >
                        <Gauge className="w-3.5 h-3.5" />
                        {isRunningHere ? 'Bomba Encendida (Ver)' : 'Ir al Reloj de Bomba'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
