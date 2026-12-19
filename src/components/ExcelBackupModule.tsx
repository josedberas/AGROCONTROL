import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderSync,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  AgroDataset,
  ExcelBackupScheduleConfig,
  ExcelBackupScheduleFrequency,
} from '../types/agro';
import { getFarmDisplayName } from '../utils/agroCalculations';
import { api } from '../utils/api';
import {
  DEFAULT_EXCEL_OPTIONS,
  ExcelExportOptions,
  FIXED_LOCAL_BACKUP_FILENAME,
  generateAgroExcelWorkbook,
  triggerExcelDownload,
} from '../utils/excelExport';
import {
  AUTO_BACKUP_CHANGED_EVENT,
  StoredLocalBackupMeta,
  buildFixedExcelBackup,
  computeDatasetSignature,
  getAutoBackupOnCloseEnabled,
  getLastDownloadedBackupAt,
  getLastDownloadedBackupSignature,
  getLinkedBackupFileHandle,
  isDirectFileSystemSaveSupported,
  linkFixedBackupFileHandle,
  loadLocalBackupFromIndexedDb,
  markBackupDownloadedNow,
  pauseCloseAutoBackupTemporarily,
  saveLocalBackupToIndexedDb,
  setAutoBackupOnCloseEnabled,
  unlinkFixedBackupFileHandle,
  writeBufferToLinkedBackupFile,
} from '../utils/localAutoBackup';
import {
  ExcelRestoreAnalysis,
  ParsedExcelBackup,
  analyzeExcelRestoreConflicts,
  parseAgroExcelBackup,
} from '../utils/excelImport';

interface ExcelBackupModuleProps {
  dataset: AgroDataset;
  activeFarmId?: string | null;
  canRestore?: boolean;
  onRestored?: () => void;
}

export const ExcelBackupModule: React.FC<ExcelBackupModuleProps> = ({
  dataset,
  activeFarmId,
  canRestore = true,
  onRestored,
}) => {
  const [options, setOptions] = useState<ExcelExportOptions>({
    ...DEFAULT_EXCEL_OPTIONS,
    scopeFarmId: 'all',
  });
  const [downloading, setDownloading] = useState(false);
  const [lastExportInfo, setLastExportInfo] = useState<{
    fileName: string;
    sheetNames: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Automatic Excel backup scheduler state (admin only)
  const [scheduleConfig, setScheduleConfig] =
    useState<ExcelBackupScheduleConfig | null>(null);
  const [scheduleFreq, setScheduleFreq] =
    useState<ExcelBackupScheduleFrequency>('disabled');
  const [scheduleHour, setScheduleHour] = useState<number>(2);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<string | null>(null);
  const [downloadingServerFile, setDownloadingServerFile] = useState<
    string | null
  >(null);

  // Restore / Reconstruct state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<ParsedExcelBackup | null>(
    null
  );
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [confirmOverwriteChecked, setConfirmOverwriteChecked] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);

  // Local phone fixed-name auto-backup ("backup finca.xlsx") state
  const [autoCloseEnabled, setAutoCloseEnabled] = useState<boolean>(() =>
    getAutoBackupOnCloseEnabled()
  );
  const [localMeta, setLocalMeta] = useState<StoredLocalBackupMeta | null>(null);
  const [lastDownloadedSig, setLastDownloadedSig] = useState<string | null>(() =>
    getLastDownloadedBackupSignature()
  );
  const [lastDownloadedAt, setLastDownloadedAt] = useState<string | null>(() =>
    getLastDownloadedBackupAt()
  );
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null);
  const [fixedBusy, setFixedBusy] = useState(false);

  const currentDatasetSig = useMemo(
    () => computeDatasetSignature(dataset),
    [dataset]
  );

  const refreshLocalBackupStatus = useCallback(async () => {
    setAutoCloseEnabled(getAutoBackupOnCloseEnabled());
    setLastDownloadedSig(getLastDownloadedBackupSignature());
    setLastDownloadedAt(getLastDownloadedBackupAt());
    const [stored, handle] = await Promise.all([
      loadLocalBackupFromIndexedDb(),
      getLinkedBackupFileHandle(),
    ]);
    if (stored) {
      setLocalMeta({
        fileName: stored.fileName,
        signature: stored.signature,
        updatedAt: stored.updatedAt,
        sizeBytes: stored.sizeBytes,
        summary: stored.summary,
      });
    } else {
      setLocalMeta(null);
    }
    setLinkedFileName(handle?.name || null);
  }, []);

  useEffect(() => {
    void refreshLocalBackupStatus();
    const onChanged = () => {
      void refreshLocalBackupStatus();
    };
    window.addEventListener(AUTO_BACKUP_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AUTO_BACKUP_CHANGED_EVENT, onChanged);
  }, [refreshLocalBackupStatus]);

  const loadExcelSchedule = useCallback(async () => {
    if (!canRestore) return;
    try {
      const cfg = await api.getExcelBackupStatus();
      setScheduleConfig(cfg);
      setScheduleFreq(cfg.frequency);
      setScheduleHour(cfg.hour);
    } catch {
      // ignore
    }
  }, [canRestore]);

  useEffect(() => {
    loadExcelSchedule();
  }, [loadExcelSchedule]);

  const restoreAnalysis: ExcelRestoreAnalysis | null = useMemo(() => {
    if (!parsedPreview) return null;
    return analyzeExcelRestoreConflicts(parsedPreview, dataset);
  }, [parsedPreview, dataset]);

  const counts = useMemo(() => {
    const match = (id: string) =>
      options.scopeFarmId === 'all' || id === options.scopeFarmId;
    return {
      farms: dataset.farms.filter((f) => match(f.id)).length,
      expenses: dataset.expenses.filter((e) => match(e.fincaId)).length,
      applications: dataset.applications.filter((a) => match(a.fincaId)).length,
      gasoil: dataset.gasoil.filter((g) => match(g.fincaId)).length,
      production: dataset.production.filter((p) => match(p.fincaId)).length,
      settlement: dataset.settlementItems.filter((s) => match(s.fincaId))
        .length,
      varieties: dataset.varietiesCatalog?.length || 0,
    };
  }, [dataset, options.scopeFarmId]);

  const tabItems: {
    key: keyof Omit<ExcelExportOptions, 'scopeFarmId' | 'includeRecoverySheet'>;
    label: string;
    detail: string;
    countLabel: string;
  }[] = [
    {
      key: 'includeResumenGeneral',
      label: 'Resumen',
      detail: 'Totales con fórmulas, cálculo 1.5% financiamiento y gráficos',
      countLabel: `${counts.farms} finca(s)`,
    },
    {
      key: 'includeGastos',
      label: 'Gastos',
      detail: 'Renglones, clasificación Efectivo/Productos e importes',
      countLabel: `${counts.expenses} reg.`,
    },
    {
      key: 'includeAplicaciones',
      label: 'Aplicaciones',
      detail: 'Productos comerciales, dosis, áreas y servicios',
      countLabel: `${counts.applications} reg.`,
    },
    {
      key: 'includeGasoil',
      label: 'Gasoil',
      detail: 'Equipos, horómetros, galones y rendimiento por tarea',
      countLabel: `${counts.gasoil} reg.`,
    },
    {
      key: 'includeProduccion',
      label: 'Producción',
      detail: 'Quintales, entregas a factoría, cobros y saldos',
      countLabel: `${counts.production} reg.`,
    },
    {
      key: 'includeLiquidacion',
      label: 'Liquidación',
      detail: 'Cálculo de encargado, avances y descuentos detallados',
      countLabel: `${counts.settlement} mov.`,
    },
    {
      key: 'includeFincas',
      label: 'Fincas y Parcelas',
      detail: 'Datos generales, encargados, coordenadas y áreas',
      countLabel: `${counts.farms} finca(s)`,
    },
    {
      key: 'includeVariedades',
      label: 'Variedades',
      detail: 'Catálogo de variedades y ciclos fenológicos en días',
      countLabel: `${counts.varieties} var.`,
    },
    {
      key: 'includePerFarmSheets',
      label: 'Pestaña por finca',
      detail: 'Una hoja adicional aislada para cada finca',
      countLabel: `${counts.farms} hoja(s)`,
    },
  ];

  const handleDownloadExcel = async () => {
    setDownloading(true);
    setError(null);
    setRestoreFeedback(null);
    try {
      const { buffer, fileName, sheetNames } = await generateAgroExcelWorkbook(
        dataset,
        options
      );
      triggerExcelDownload(buffer, fileName);
      setLastExportInfo({ fileName, sheetNames });
    } catch (err: any) {
      setError(err?.message || 'No se pudo generar el archivo de Excel.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadFixedPhoneBackup = async () => {
    setFixedBusy(true);
    setError(null);
    setRestoreFeedback(null);
    try {
      const built = await buildFixedExcelBackup(dataset, currentDatasetSig);
      await saveLocalBackupToIndexedDb(built);
      await writeBufferToLinkedBackupFile(built.buffer);
      triggerExcelDownload(built.buffer, FIXED_LOCAL_BACKUP_FILENAME);
      markBackupDownloadedNow(built.signature);
      setLastExportInfo({
        fileName: FIXED_LOCAL_BACKUP_FILENAME,
        sheetNames: [
          'Resumen',
          'Gastos',
          'Aplicaciones',
          'Gasoil',
          'Producción',
          'Liquidación',
          'Fincas y Parcelas',
          'Variedades',
          'BD_Respaldo_Exacto',
        ],
      });
      await refreshLocalBackupStatus();
    } catch (err: any) {
      setError(err?.message || 'No se pudo generar backup finca.xlsx.');
    } finally {
      setFixedBusy(false);
    }
  };

  const handleLinkDirectBackupFile = async () => {
    setFixedBusy(true);
    setError(null);
    try {
      const handle = await linkFixedBackupFileHandle();
      if (handle) {
        const built = await buildFixedExcelBackup(dataset, currentDatasetSig);
        await saveLocalBackupToIndexedDb(built);
        await writeBufferToLinkedBackupFile(built.buffer);
        markBackupDownloadedNow(built.signature);
        await refreshLocalBackupStatus();
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(
          err?.message ||
            'No se pudo vincular el archivo directo en este navegador.'
        );
      }
    } finally {
      setFixedBusy(false);
    }
  };

  const handleSaveSchedule = async () => {
    setScheduleBusy(true);
    setError(null);
    setScheduleFeedback(null);
    try {
      const updated = await api.updateExcelBackupSchedule({
        frequency: scheduleFreq,
        hour: scheduleHour,
      });
      setScheduleConfig(updated);
      setScheduleFeedback(
        updated.frequency === 'disabled'
          ? 'Respaldos automáticos en Excel desactivados.'
          : `Programación ${updated.frequency === 'daily' ? 'diaria' : 'semanal'} guardada (${String(updated.hour).padStart(2, '0')}:00).`
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la programación.');
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleCreateServerBackupNow = async () => {
    setScheduleBusy(true);
    setError(null);
    setScheduleFeedback(null);
    try {
      const res = await api.createServerExcelBackup();
      setScheduleConfig(res.status);
      setScheduleFeedback(
        `Respaldo guardado en el servidor: ${res.file.fileName}`
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo crear el respaldo en el servidor.');
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleDownloadServerFile = async (fileName: string) => {
    setDownloadingServerFile(fileName);
    setError(null);
    try {
      const buffer = await api.downloadServerExcelBackup(fileName);
      triggerExcelDownload(buffer, fileName);
    } catch (err: any) {
      setError(err?.message || 'No se pudo descargar el archivo Excel.');
    } finally {
      setDownloadingServerFile(null);
    }
  };

  const handleSelectExcelBackup = async (file?: File) => {
    if (!file) return;
    setParsingFile(true);
    setError(null);
    setRestoreFeedback(null);
    setParsedPreview(null);
    setConfirmOverwriteChecked(false);
    setSelectedFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseAgroExcelBackup(buffer);
      setParsedPreview(parsed);
    } catch (err: any) {
      setError(err?.message || 'No se pudo leer este archivo de Excel.');
      setSelectedFileName(null);
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!parsedPreview || !confirmOverwriteChecked) return;
    setConfirmRestoreOpen(false);
    setRestoring(true);
    setError(null);
    setRestoreFeedback(null);
    try {
      await api.restoreBackup(
        parsedPreview.dataset as unknown as Record<string, unknown>
      );
      setRestoreFeedback(
        `Información restaurada correctamente desde "${selectedFileName || 'Excel'}" (${parsedPreview.summary.farms} finca(s), ${parsedPreview.summary.expenses} gastos, ${parsedPreview.summary.applications} aplicaciones, ${parsedPreview.summary.gasoil} gasoil, ${parsedPreview.summary.production} cosechas, ${parsedPreview.summary.settlementItems} liquidación).`
      );
      setParsedPreview(null);
      setSelectedFileName(null);
      setConfirmOverwriteChecked(false);
      onRestored?.();
    } catch (err: any) {
      setError(err?.message || 'Ocurrió un error al restaurar el respaldo Excel.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <section className="bg-white border border-[#B8CCA0] rounded-2xl overflow-hidden shadow-2xs">
      <div className="bg-[#114C20] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="w-5 h-5 text-[#A4E473] shrink-0" />
          <div>
            <h3 className="text-sm sm:text-base font-bold leading-tight tracking-wide">
              RESPALDAR Y RECUPERAR INFORMACIÓN
            </h3>
            <p className="text-[11px] text-[#DCE6CA]">
              Genera libros nativos de Microsoft Excel (.xlsx) con fórmulas, interés 1.5%, gráficos y restauración segura
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold bg-white/15 px-2.5 py-1 rounded-md flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#A4E473]" />
          Excel Nativo (.xlsx)
        </span>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Automatic Fixed-Name Phone Backup on Close ("backup finca.xlsx") */}
        <div className="bg-[#F4F9EE] border border-[#8BAE5C] rounded-xl p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-bold text-[#114C20] flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 shrink-0" />
                  Respaldo Automático al Cerrar: {FIXED_LOCAL_BACKUP_FILENAME}
                </span>
                {lastDownloadedSig === currentDatasetSig ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                    Al día con tus últimos cambios
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300">
                    Cambios listos · se generará al cerrar
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#334155] leading-relaxed">
                Cada vez que modifiques cualquier finca o registro, la copia{' '}
                <strong>{FIXED_LOCAL_BACKUP_FILENAME}</strong> se actualiza automáticamente en tu dispositivo y se descarga siempre con ese mismo nombre único al cerrar la aplicación para reemplazar la anterior sin duplicados.
              </p>
              {localMeta && (
                <p className="text-[11px] text-[#475569] tabular-nums">
                  Copia local actualizada:{' '}
                  <strong>{new Date(localMeta.updatedAt).toLocaleString('es-DO')}</strong> ·{' '}
                  {(localMeta.sizeBytes / 1024).toFixed(1)} KB ({localMeta.summary.farms} finca(s),{' '}
                  {localMeta.summary.expenses} gastos)
                  {lastDownloadedAt
                    ? ` · Última descarga: ${new Date(lastDownloadedAt).toLocaleString('es-DO')}`
                    : ''}
                </p>
              )}
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#B8CCA0] text-xs font-bold text-[#114C20] cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={autoCloseEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoBackupOnCloseEnabled(next);
                  setAutoCloseEnabled(next);
                }}
                className="w-4 h-4 accent-[#114C20] cursor-pointer"
              />
              Auto-backup al cerrar
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={fixedBusy}
              onClick={handleDownloadFixedPhoneBackup}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {fixedBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Descargar {FIXED_LOCAL_BACKUP_FILENAME} ahora
            </button>

            {isDirectFileSystemSaveSupported() &&
              (linkedFileName ? (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-900">
                  <FolderSync className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Sobrescritura directa activa: {linkedFileName}</span>
                  <button
                    type="button"
                    onClick={() => void unlinkFixedBackupFileHandle()}
                    className="text-red-700 underline font-bold cursor-pointer"
                  >
                    Desvincular
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={fixedBusy}
                  onClick={handleLinkDirectBackupFile}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#8BAE5C] bg-white hover:bg-[#EBF2DE] text-[#114C20] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <FolderSync className="w-3.5 h-3.5" />
                  Vincular archivo en carpeta (sobrescritura automática)
                </button>
              ))}
          </div>
        </div>

        {/* Scope & Primary Download Row */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 bg-[#F5F8F1] border border-[#D4DFC1] rounded-xl p-3.5">
          <div className="flex-1 max-w-md">
            <label className="block text-xs font-bold text-[#114C20] mb-1">
              Alcance del respaldo en Excel:
            </label>
            <select
              value={options.scopeFarmId}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, scopeFarmId: e.target.value }))
              }
              className="w-full h-10 px-3 text-xs font-semibold bg-white border border-[#B8CCA0] rounded-lg text-[#0F2417] focus:outline-none focus:border-[#54AB2E]"
            >
              <option value="all">
                Todas las fincas (Respaldo integral completo)
              </option>
              {dataset.farms.map((f, idx) => (
                <option key={f.id} value={f.id}>
                  Solo finca: {getFarmDisplayName(f, idx)} ({f.areaTotalTareas}{' '}
                  tareas)
                  {activeFarmId === f.id ? ' — Pestaña abierta' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeFarmId && options.scopeFarmId !== activeFarmId && (
              <button
                type="button"
                onClick={() =>
                  setOptions((prev) => ({ ...prev, scopeFarmId: activeFarmId }))
                }
                className="min-h-[40px] px-3 py-2 rounded-lg border border-[#8BAE5C] bg-white hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold cursor-pointer"
              >
                Usar finca abierta
              </button>
            )}
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadExcel}
              className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#33A02C] hover:bg-[#2A8924] text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {downloading
                ? 'Generando Excel...'
                : 'Descargar Respaldo Excel (.xlsx)'}
            </button>
          </div>
        </div>

        {/* Selectable Worksheets / Tabs Checklist */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#114C20]">
              Hojas incluidas en el archivo Excel:
            </span>
            <button
              type="button"
              onClick={() =>
                setOptions((prev) => ({
                  ...DEFAULT_EXCEL_OPTIONS,
                  scopeFarmId: prev.scopeFarmId,
                }))
              }
              className="text-[11px] font-semibold text-[#114C20] underline cursor-pointer"
            >
              Marcar todas las hojas
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {tabItems.map((tab) => {
              const checked = options[tab.key] !== false;
              return (
                <label
                  key={tab.key}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#F4F9EE] border-[#54AB2E]'
                      : 'bg-[#FAFBF7] border-[#E2E8F0] opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        [tab.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-[#114C20] w-4 h-4 shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-[#0F2417] truncate">
                        {tab.label}
                      </span>
                      <span className="text-[10px] font-bold text-[#114C20] bg-[#E3F3DD] px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                        {tab.countLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                      {tab.detail}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <label className="mt-2.5 p-3 rounded-xl border border-[#8BAE5C] bg-[#F4F9EE] text-xs flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeRecoverySheet !== false}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  includeRecoverySheet: e.target.checked,
                }))
              }
              className="mt-0.5 accent-[#114C20] w-4 h-4 shrink-0 cursor-pointer"
            />
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#114C20]">
                  Incluir hoja técnica de recuperación exacta (BD_Respaldo_Exacto)
                </span>
                <span className="text-[10px] font-bold text-white bg-[#114C20] px-2 py-0.5 rounded">
                  Recomendado · 100% Recuperable
                </span>
              </div>
              <p className="text-[11px] text-[#475569] mt-0.5">
                Conserva todos los identificadores, parcelas, variedades y relaciones exactas para restaurar sin pérdidas.
              </p>
            </div>
          </label>
        </div>

        {/* Automatic Daily / Weekly Excel Backups (Admin) */}
        {canRestore && (
          <div className="border-t border-[#DCE6D0] pt-4 space-y-3">
            <div className="bg-[#F8FAF4] border border-[#D4DFC1] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-[#114C20] flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 shrink-0" />
                    Respaldos Automáticos Programados (.xlsx)
                  </h4>
                  <p className="text-[11px] text-[#475569] mt-0.5">
                    Programa respaldos automáticos diarios o semanales en el servidor con nombre único por fecha y hora.
                  </p>
                </div>
                {scheduleConfig?.nextRunAt && scheduleConfig.frequency !== 'disabled' && (
                  <span className="text-[11px] font-semibold bg-[#E3F3DD] text-[#114C20] px-2.5 py-1 rounded-md tabular-nums">
                    Próximo:{' '}
                    {new Date(scheduleConfig.nextRunAt).toLocaleString('es-DO')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-[#114C20] mb-1">
                    Frecuencia automática
                  </label>
                  <select
                    value={scheduleFreq}
                    onChange={(e) =>
                      setScheduleFreq(
                        e.target.value as ExcelBackupScheduleFrequency
                      )
                    }
                    className="h-9 px-3 rounded-lg border border-[#B8CCA0] bg-white font-semibold text-[#0F2417]"
                  >
                    <option value="disabled">Desactivado (Solo manual)</option>
                    <option value="daily">Diario (cada 24 horas)</option>
                    <option value="weekly">Semanal (cada 7 días)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#114C20] mb-1">
                    Hora programada
                  </label>
                  <select
                    value={scheduleHour}
                    disabled={scheduleFreq === 'disabled'}
                    onChange={(e) => setScheduleHour(Number(e.target.value))}
                    className="h-9 px-3 rounded-lg border border-[#B8CCA0] bg-white font-semibold text-[#0F2417] disabled:opacity-50"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={scheduleBusy}
                  onClick={handleSaveSchedule}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  Guardar Programación
                </button>

                <button
                  type="button"
                  disabled={scheduleBusy}
                  onClick={handleCreateServerBackupNow}
                  className="min-h-[36px] px-3.5 rounded-lg border border-[#4E7428] bg-white hover:bg-[#EBF2DE] text-[#114C20] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {scheduleBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  )}
                  Generar Respaldo en Servidor Ahora
                </button>
              </div>

              {scheduleFeedback && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 font-medium">
                  {scheduleFeedback}
                </div>
              )}

              {scheduleConfig && scheduleConfig.history.length > 0 && (
                <div className="border-t border-[#DCE6D0] pt-2.5 space-y-1.5">
                  <div className="text-[11px] font-bold text-[#114C20]">
                    Historial de respaldos Excel guardados ({scheduleConfig.history.length}):
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E8F0] bg-white border border-[#D4DFC1] rounded-lg">
                    {scheduleConfig.history.map((item) => (
                      <div
                        key={item.fileName}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#0F2417] truncate">
                            {item.fileName}
                          </div>
                          <div className="text-[#64748B] tabular-nums">
                            {new Date(item.createdAt).toLocaleString('es-DO')} ·{' '}
                            {(item.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                            {item.trigger === 'auto_daily'
                              ? 'Automático diario'
                              : item.trigger === 'auto_weekly'
                              ? 'Automático semanal'
                              : 'Manual'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={downloadingServerFile === item.fileName}
                          onClick={() => handleDownloadServerFile(item.fileName)}
                          className="px-2.5 py-1 rounded-md border border-[#8BAE5C] bg-[#F4F9EE] hover:bg-[#E3F3DD] text-[#114C20] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          {downloadingServerFile === item.fileName ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          Descargar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Restore / Reconstruct Section */}
        <div className="border-t border-[#DCE6D0] pt-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl p-3.5">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#114C20] flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 shrink-0" />
                RESTAURAR DESDE EXCEL
              </h4>
              <p className="text-[11px] text-[#475569] mt-0.5">
                Selecciona un respaldo Excel (.xlsx) descargado anteriormente para validar su estructura, detectar duplicados y confirmar antes de restaurar.
              </p>
            </div>

            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm"
                className="hidden"
                onChange={(e) => handleSelectExcelBackup(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={parsingFile || restoring || !canRestore}
                onClick={() => {
                  pauseCloseAutoBackupTemporarily(25000);
                  fileInputRef.current?.click();
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#114C20] bg-white hover:bg-[#EBF2DE] text-[#114C20] text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {parsingFile ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                {parsingFile
                  ? 'Validando Excel...'
                  : 'RESTAURAR DESDE EXCEL'}
              </button>
              {!canRestore && (
                <p className="text-[10px] text-[#64748B] mt-1 text-right">
                  Solo Administrador puede restaurar
                </p>
              )}
            </div>
          </div>

          {parsedPreview && restoreAnalysis && (
            <div className="p-4 rounded-xl border-2 border-[#54AB2E] bg-[#F5FBF0] space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#114C20]">
                      Archivo validado: {selectedFileName}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        parsedPreview.mode === 'exact'
                          ? 'bg-[#114C20] text-white'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {parsedPreview.mode === 'exact'
                        ? 'Recuperación Exacta 100% (BD_Respaldo_Exacto)'
                        : 'Reconstrucción desde Pestañas Visibles'}
                    </span>
                  </div>
                  {parsedPreview.exportedAt && (
                    <p className="text-[11px] text-[#475569] mt-0.5">
                      Fecha de respaldo:{' '}
                      {new Date(parsedPreview.exportedAt).toLocaleString(
                        'es-DO'
                      )}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setParsedPreview(null);
                    setSelectedFileName(null);
                    setConfirmOverwriteChecked(false);
                  }}
                  aria-label="Cancelar archivo cargado"
                  className="p-1.5 rounded-lg text-[#64748B] hover:bg-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Structure validation checklist */}
              <div className="bg-white border border-[#D4DFC1] rounded-lg p-2.5 space-y-1">
                <div className="text-[11px] font-bold text-[#114C20]">
                  Validación de estructura del archivo:
                </div>
                {parsedPreview.structureChecks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-1.5 text-[11px] text-[#334155]"
                  >
                    {chk.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    )}
                    <span className="font-semibold">{chk.label}:</span>
                    <span className="text-[#64748B]">{chk.detail}</span>
                  </div>
                ))}
              </div>

              {/* Content Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center">
                {[
                  { label: 'Fincas', val: parsedPreview.summary.farms },
                  { label: 'Gastos', val: parsedPreview.summary.expenses },
                  {
                    label: 'Aplicaciones',
                    val: parsedPreview.summary.applications,
                  },
                  { label: 'Gasoil', val: parsedPreview.summary.gasoil },
                  { label: 'Producción', val: parsedPreview.summary.production },
                  {
                    label: 'Liquidación',
                    val: parsedPreview.summary.settlementItems,
                  },
                  {
                    label: 'Variedades',
                    val: parsedPreview.summary.varieties,
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-white border border-[#D4DFC1] rounded-lg px-2 py-1.5"
                  >
                    <div className="text-sm font-bold text-[#114C20] tabular-nums">
                      {stat.val}
                    </div>
                    <div className="text-[10px] text-[#64748B] font-medium">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>

              {/* Duplicate & Overwrite Warnings */}
              {restoreAnalysis.willOverwriteExistingData && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    Advertencia de Sobrescritura de Datos Existentes
                  </div>
                  <p>
                    Actualmente hay{' '}
                    <strong>
                      {restoreAnalysis.currentCounts.farms} finca(s),{' '}
                      {restoreAnalysis.currentCounts.expenses} gastos,{' '}
                      {restoreAnalysis.currentCounts.applications} aplicaciones,{' '}
                      {restoreAnalysis.currentCounts.gasoil} gasoil y{' '}
                      {restoreAnalysis.currentCounts.production} cosechas
                    </strong>{' '}
                    en la aplicación. Al confirmar, esos datos serán reemplazados por el contenido del archivo Excel (se guardará un respaldo de seguridad automático previo).
                  </p>
                  {restoreAnalysis.recordsPotentiallyLostCount > 0 && (
                    <p className="font-semibold text-red-800">
                      Atención: Hay {restoreAnalysis.recordsPotentiallyLostCount}{' '}
                      registro(s) operativos actuales que no aparecen en este Excel y serán reemplazados.
                    </p>
                  )}
                </div>
              )}

              {(restoreAnalysis.internalDuplicates.length > 0 ||
                restoreAnalysis.existingMatches.length > 0) && (
                <div className="p-3 rounded-lg bg-white border border-amber-300 text-[11px] text-[#334155] space-y-2">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    Detección de Posibles Duplicados y Coincidencias (
                    {restoreAnalysis.internalDuplicates.length} internos en Excel ·{' '}
                    {restoreAnalysis.existingMatches.length} existentes en BD)
                  </div>
                  {restoreAnalysis.internalDuplicates.length > 0 && (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-red-800">
                        Duplicados dentro del Excel:
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 max-h-24 overflow-y-auto">
                        {restoreAnalysis.internalDuplicates
                          .slice(0, 8)
                          .map((d, i) => (
                            <li key={i}>
                              <strong>{d.entity}:</strong> {d.label} — {d.detail}
                            </li>
                          ))}
                        {restoreAnalysis.internalDuplicates.length > 8 && (
                          <li>
                            ... y {restoreAnalysis.internalDuplicates.length - 8}{' '}
                            más.
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                  {restoreAnalysis.existingMatches.length > 0 && (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-amber-900">
                        Registros que coinciden con datos actuales (se sobrescribirán):
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 max-h-24 overflow-y-auto">
                        {restoreAnalysis.existingMatches
                          .slice(0, 8)
                          .map((d, i) => (
                            <li key={i}>
                              <strong>{d.entity}:</strong> {d.label} — {d.detail}
                            </li>
                          ))}
                        {restoreAnalysis.existingMatches.length > 8 && (
                          <li>
                            ... y {restoreAnalysis.existingMatches.length - 8}{' '}
                            más.
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {parsedPreview.warnings.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1">
                  {parsedPreview.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setParsedPreview(null);
                    setSelectedFileName(null);
                    setConfirmOverwriteChecked(false);
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={restoring || !canRestore}
                  onClick={() => {
                    setConfirmOverwriteChecked(false);
                    setConfirmRestoreOpen(true);
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {restoring ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RotateCcw className="w-4 h-4" />
                  )}
                  {restoring
                    ? 'Restaurando información...'
                    : 'Continuar y Confirmar Restauración'}
                </button>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        {restoreFeedback && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>{restoreFeedback}</span>
          </div>
        )}

        {lastExportInfo && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                Respaldo descargado: {lastExportInfo.fileName}
              </div>
              <div className="text-[11px] text-emerald-900 mt-0.5">
                Hojas creadas ({lastExportInfo.sheetNames.length}):{' '}
                {lastExportInfo.sheetNames.join(' · ')}
              </div>
            </div>
          </div>
        )}
      </div>

      {confirmRestoreOpen && parsedPreview && restoreAnalysis && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#114C20]">
              Confirmar Restauración desde Excel
            </h3>
            <p className="text-xs text-[#334155] leading-relaxed">
              Se restaurará la aplicación con el archivo{' '}
              <strong>{selectedFileName}</strong> ({parsedPreview.summary.farms}{' '}
              finca(s), {parsedPreview.summary.expenses} gastos,{' '}
              {parsedPreview.summary.applications} aplicaciones,{' '}
              {parsedPreview.summary.gasoil} gasoil,{' '}
              {parsedPreview.summary.production} cosechas y{' '}
              {parsedPreview.summary.settlementItems} movimientos de liquidación).
              Antes de aplicar el cambio, el servidor guardará automáticamente un punto de respaldo de seguridad de los datos actuales.
            </p>
            <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[#EBF2DE] border border-[#B8CCA0] text-xs text-[#114C20] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmOverwriteChecked}
                onChange={(e) => setConfirmOverwriteChecked(e.target.checked)}
                className="mt-0.5 accent-[#114C20] w-4 h-4 shrink-0 cursor-pointer"
              />
              <span className="font-semibold">
                Confirmo que revisé el resumen y deseo sobrescribir los datos actuales con este respaldo Excel.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmRestoreOpen(false);
                  setConfirmOverwriteChecked(false);
                }}
                className="min-h-[38px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!confirmOverwriteChecked}
                onClick={handleConfirmRestore}
                className="min-h-[38px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Sí, restaurar ahora
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
