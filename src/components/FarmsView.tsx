import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  CloudCheck,
  DatabaseBackup,
  Download,
  Edit3,
  FileText,
  Gauge,
  History,
  Layers,
  MapPin,
  Mic,
  Plus,
  RotateCcw,
  Shield,
  Sprout,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  AutoBackupStatus,
  Farm,
  FarmPlot,
  RiceVariety,
  UserAccount,
  UserRole,
} from '../types/agro';
import { api } from '../utils/api';
import { CalcNumberInput } from './FormulaCalculator';
import { FarmLocationPickerModal } from './FarmLocationPickerModal';
import {
  ISEKI_DEFAULT_GALLONS_PER_HOUR,
  ISEKI_PUMP_BRAND,
  ISEKI_REF_GALLONS,
  ISEKI_REF_HOURS,
  calculateCropAgeDays,
  calculateDaysToHarvest,
  calculateEstimatedHarvestDate,
  findVarietyInCatalog,
  formatDateDisplay,
  formatNumber,
  getFarmDisplayName,
  resolveFarmHarvestSummary,
} from '../utils/agroCalculations';
import { PdfReportType } from '../utils/pdfGenerator';

interface FarmsViewProps {
  farms: Farm[];
  varietiesCatalog?: RiceVariety[];
  currentUser: UserAccount;
  activeFarmId?: string | null;
  workspaceMode?: 'farm' | 'general_all';
  mapsApiKey?: string;
  quotaExceeded?: boolean;
  autoOpenNewForm?: boolean;
  onConsumeAutoOpen?: () => void;
  onOpenFarmTab?: (farmId: string) => void;
  onRefresh: () => void;
  onOpenPdf: (type: PdfReportType) => void;
  onOpenVoiceFarm?: () => void;
}

export const FarmsView: React.FC<FarmsViewProps> = ({
  farms,
  varietiesCatalog = [],
  currentUser,
  activeFarmId,
  workspaceMode = 'farm',
  mapsApiKey,
  quotaExceeded = false,
  autoOpenNewForm,
  onConsumeAutoOpen,
  onOpenFarmTab,
  onRefresh,
  onOpenPdf,
  onOpenVoiceFarm,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const canWrite = currentUser.role !== 'visor';

  const isSingleFarmIsolated = workspaceMode === 'farm' && Boolean(activeFarmId);
  const [showAllFarmsInList, setShowAllFarmsInList] = useState(false);

  const [showFarmForm, setShowFarmForm] = useState(false);
  const [editingFarmId, setEditingFarmId] = useState<string | null>(null);
  const [highlightedCampoId, setHighlightedCampoId] = useState<string | null>(null);
  const farmFormRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [quickPlotFarmId, setQuickPlotFarmId] = useState<string | null>(null);
  const [quickPlotForm, setQuickPlotForm] = useState({
    nombre: '',
    areaTareas: 0,
    variedad: '',
    etapa: '',
  });
  const [moveTargetByFarm, setMoveTargetByFarm] = useState<Record<string, string>>({});
  const [newFormMode, setNewFormMode] = useState<'new_farm' | 'plot_in_farm'>('new_farm');
  const [targetParentFarmId, setTargetParentFarmId] = useState<string>('');

  const [autoBackup, setAutoBackup] = useState<AutoBackupStatus | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [farmForm, setFarmForm] = useState({
    nombre: '',
    propietario: '',
    encargado: '',
    direccion: '',
    telefono: '',
    areaTotalTareas: 0,
    etapaActual: '',
    fechaSiembra: '',
    fechaEstCosecha: '',
    porcentajeEncargado: 0,
    usesPump: false,
    pumpGallonsPerHour: ISEKI_DEFAULT_GALLONS_PER_HOUR,
    latitud: null as number | null,
    longitud: null as number | null,
    variedadesText: '',
    campos: [] as FarmPlot[],
    notas: '',
  });
  const [manualHarvestOverride, setManualHarvestOverride] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);

  // Catalog of rice varieties + crop cycles
  const [varietyForm, setVarietyForm] = useState({
    id: '' as string,
    nombre: '',
    cicloDias: 120,
    notas: '',
  });
  const [savingVariety, setSavingVariety] = useState(false);
  const [inlineCycleDays, setInlineCycleDays] = useState(120);

  // Admin Users & Backup state
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    role: 'encargado' as UserRole,
  });
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const refreshAdminMeta = useCallback(() => {
    api.getAutoBackupStatus().then(setAutoBackup).catch(() => {});
    if (isAdmin) {
      api.listUsers().then((res) => setUsers(res.users)).catch(() => {});
    }
  }, [isAdmin]);

  useEffect(() => {
    refreshAdminMeta();
  }, [refreshAdminMeta, farms.length]);

  useEffect(() => {
    setShowAllFarmsInList(false);
    setQuickPlotFarmId(null);
  }, [activeFarmId, workspaceMode]);

  const openEditFarm = useCallback(
    (f: Farm, appendBlankCampo = false, focusCampoId: string | null = null) => {
      setEditingFarmId(f.id);
      setHighlightedCampoId(focusCampoId);
      const matched = findVarietyInCatalog(f.variedades, varietiesCatalog);
      const autoDate =
        f.fechaSiembra && matched?.cicloDias
          ? calculateEstimatedHarvestDate(f.fechaSiembra, matched.cicloDias)
          : '';
      const hasCustomManualDate =
        Boolean(f.fechaEstCosecha) && Boolean(autoDate) && f.fechaEstCosecha !== autoDate;
      setManualHarvestOverride(hasCustomManualDate);
      const baseCampos = f.campos.length > 0 ? [...f.campos] : [];
      if (appendBlankCampo) {
        baseCampos.push({
          id: `c-${Date.now()}`,
          nombre: `Campo ${baseCampos.length + 1}`,
          areaTareas: 0,
          variedad: f.variedades[0] || '',
          etapa: f.etapaActual || '',
        });
      }
      setFarmForm({
        nombre: f.nombre,
        propietario: f.propietario,
        encargado: f.encargado,
        direccion: f.direccion,
        telefono: f.telefono,
        areaTotalTareas: f.areaTotalTareas,
        etapaActual: f.etapaActual,
        fechaSiembra: f.fechaSiembra,
        fechaEstCosecha: f.fechaEstCosecha || autoDate,
        porcentajeEncargado: f.porcentajeEncargado,
        usesPump: Boolean(f.usesPump),
        pumpGallonsPerHour:
          typeof f.pumpGallonsPerHour === 'number' && f.pumpGallonsPerHour > 0
            ? f.pumpGallonsPerHour
            : ISEKI_DEFAULT_GALLONS_PER_HOUR,
        latitud: typeof f.latitud === 'number' ? f.latitud : null,
        longitud: typeof f.longitud === 'number' ? f.longitud : null,
        variedadesText: f.variedades.join(', '),
        campos: baseCampos,
        notas: f.notas,
      });
      setShowFarmForm(true);
      setTimeout(() => {
        if (focusCampoId) {
          const el = document.getElementById(`farm-campo-edit-${focusCampoId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
        }
        farmFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    },
    [varietiesCatalog]
  );

  const openNewFarm = useCallback(() => {
    setEditingFarmId(null);
    setHighlightedCampoId(null);
    setManualHarvestOverride(false);
    setNewFormMode('new_farm');
    setTargetParentFarmId(activeFarmId || farms[0]?.id || '');
    setFarmForm({
      nombre: '',
      propietario: '',
      encargado: '',
      direccion: '',
      telefono: '',
      areaTotalTareas: 0,
      etapaActual: '',
      fechaSiembra: '',
      fechaEstCosecha: '',
      porcentajeEncargado: 0,
      usesPump: false,
      pumpGallonsPerHour: ISEKI_DEFAULT_GALLONS_PER_HOUR,
      latitud: null,
      longitud: null,
      variedadesText: '',
      campos: [],
      notas: '',
    });
    setShowFarmForm(true);
  }, [activeFarmId, farms]);

  useEffect(() => {
    if (autoOpenNewForm && canWrite) {
      const activeF =
        isSingleFarmIsolated && activeFarmId
          ? farms.find((f) => f.id === activeFarmId)
          : undefined;
      if (activeF) {
        openEditFarm(activeF, true);
      } else {
        openNewFarm();
      }
      onConsumeAutoOpen?.();
    }
  }, [
    autoOpenNewForm,
    canWrite,
    isSingleFarmIsolated,
    activeFarmId,
    farms,
    openEditFarm,
    openNewFarm,
    onConsumeAutoOpen,
  ]);

  const applyAutoHarvestToForm = (
    nextForm: typeof farmForm,
    overrideActive = manualHarvestOverride
  ): typeof farmForm => {
    if (overrideActive || !nextForm.fechaSiembra) return nextForm;
    const matched = findVarietyInCatalog(nextForm.variedadesText, varietiesCatalog);
    if (!matched || matched.cicloDias <= 0) return nextForm;
    const computed = calculateEstimatedHarvestDate(
      nextForm.fechaSiembra,
      matched.cicloDias
    );
    return computed ? { ...nextForm, fechaEstCosecha: computed } : nextForm;
  };

  const matchedFormVariety = findVarietyInCatalog(
    farmForm.variedadesText,
    varietiesCatalog
  );
  const firstTypedVariety = farmForm.variedadesText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)[0] || '';

  // Strictly scope farm-derived suggestions to the edited/isolated farm so Laurel never mixes with Las Gordas
  const scopedSuggestionFarms = editingFarmId
    ? farms.filter((f) => f.id === editingFarmId)
    : isSingleFarmIsolated && activeFarmId
    ? farms.filter((f) => f.id === activeFarmId)
    : farms;

  const knownVarieties = Array.from(
    new Set(
      [
        ...varietiesCatalog.map((v) => v.nombre),
        ...scopedSuggestionFarms.flatMap((f) => f.variedades),
        ...scopedSuggestionFarms.flatMap((f) => f.campos.map((c) => c.variedad)),
      ].filter(Boolean)
    )
  );
  const knownEtapas = Array.from(
    new Set(
      [
        ...scopedSuggestionFarms.map((f) => f.etapaActual),
        ...scopedSuggestionFarms.flatMap((f) => f.campos.map((c) => c.etapa)),
      ].filter(Boolean)
    )
  );

  const visibleFarmsWithIndices = farms
    .map((f, idx) => ({ farm: f, idx }))
    .filter(({ farm }) => {
      if (isSingleFarmIsolated && !showAllFarmsInList && activeFarmId) {
        return farm.id === activeFarmId;
      }
      return true;
    });

  const handleSaveFarm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const variedades = farmForm.variedadesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanCampos = farmForm.campos.filter(
      (c) => c.nombre.trim() !== '' || (Number(c.areaTareas) || 0) > 0
    );
    const sumCampos = cleanCampos.reduce((acc, c) => acc + (Number(c.areaTareas) || 0), 0);
    const rawArea = Number(farmForm.areaTotalTareas) || 0;
    const areaCalc = rawArea > 0 ? rawArea : sumCampos;

    try {
      const payload = {
        nombre: farmForm.nombre,
        propietario: farmForm.propietario,
        encargado: farmForm.encargado,
        direccion: farmForm.direccion,
        telefono: farmForm.telefono,
        areaTotalTareas: areaCalc,
        etapaActual: farmForm.etapaActual,
        fechaSiembra: farmForm.fechaSiembra,
        fechaEstCosecha: farmForm.fechaEstCosecha,
        porcentajeEncargado: Number(farmForm.porcentajeEncargado) || 0,
        usesPump: Boolean(farmForm.usesPump),
        pumpGallonsPerHour: Math.max(0, Number(farmForm.pumpGallonsPerHour) || 0),
        latitud: farmForm.latitud,
        longitud: farmForm.longitud,
        variedades,
        campos: cleanCampos,
        notas: farmForm.notas,
      };
      if (editingFarmId) {
        await api.updateFarm(editingFarmId, payload);
        setShowFarmForm(false);
        onRefresh();
      } else if (newFormMode === 'plot_in_farm' && targetParentFarmId) {
        const parentFarm = farms.find((f) => f.id === targetParentFarmId);
        if (!parentFarm) {
          throw new Error('Selecciona la finca donde deseas guardar este campo.');
        }
        const plotName = farmForm.nombre.trim();
        if (!plotName) {
          throw new Error('Indica el nombre del campo a agregar dentro de la finca.');
        }
        const nextCampos: FarmPlot[] = [
          ...parentFarm.campos,
          {
            id: `c-${Date.now()}`,
            nombre: plotName,
            areaTareas: areaCalc,
            variedad: variedades[0] || parentFarm.variedades[0] || '',
            etapa: farmForm.etapaActual.trim() || parentFarm.etapaActual || '',
          },
        ];
        const sumParentCampos = nextCampos.reduce(
          (acc, c) => acc + (Number(c.areaTareas) || 0),
          0
        );
        const nextParentArea =
          parentFarm.areaTotalTareas > 0
            ? Math.max(parentFarm.areaTotalTareas, sumParentCampos)
            : sumParentCampos;
        await api.updateFarm(parentFarm.id, {
          campos: nextCampos,
          areaTotalTareas: nextParentArea,
          variedades: Array.from(new Set([...parentFarm.variedades, ...variedades])),
        });
        setShowFarmForm(false);
        setStatusMsg(
          `Campo "${plotName}" agregado dentro de "${parentFarm.nombre || 'la finca'}" (sin crear pestaña aparte).`
        );
        onRefresh();
        onOpenFarmTab?.(parentFarm.id);
      } else {
        const res = await api.createFarm(payload);
        setShowFarmForm(false);
        onRefresh();
        if (res?.farm?.id && onOpenFarmTab) {
          onOpenFarmTab(res.farm.id);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Error al guardar ficha de finca.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFarm = (farm: Farm) => {
    const farmLabel = farm.nombre.trim() || 'esta finca';
    setConfirmAction({
      title: 'Eliminar finca',
      message: `¿Deseas realmente eliminar "${farmLabel}" junto con todos sus campos y registros asociados? Esta acción no se puede deshacer.`,
      confirmLabel: 'Sí, eliminar finca',
      danger: true,
      onConfirm: async () => {
        try {
          await api.deleteFarm(farm.id);
          setStatusMsg(`Finca "${farmLabel}" eliminada.`);
          onRefresh();
        } catch (err: any) {
          setError(err?.message || 'Error al eliminar finca.');
        }
      },
    });
  };

  const handleSaveQuickPlot = async (farm: Farm) => {
    const plotName = quickPlotForm.nombre.trim();
    const plotArea = Number(quickPlotForm.areaTareas) || 0;
    if (!plotName) {
      setError('Indica el nombre del campo a agregar dentro de esta finca.');
      return;
    }
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const nextCampos: FarmPlot[] = [
        ...farm.campos,
        {
          id: `c-${Date.now()}`,
          nombre: plotName,
          areaTareas: plotArea,
          variedad: quickPlotForm.variedad.trim() || farm.variedades[0] || '',
          etapa: quickPlotForm.etapa.trim() || farm.etapaActual || '',
        },
      ];
      const sumCampos = nextCampos.reduce((acc, c) => acc + (Number(c.areaTareas) || 0), 0);
      const nextTotal =
        farm.areaTotalTareas > 0 ? Math.max(farm.areaTotalTareas, sumCampos) : sumCampos;
      await api.updateFarm(farm.id, {
        campos: nextCampos,
        areaTotalTareas: nextTotal,
      });
      setQuickPlotFarmId(null);
      setQuickPlotForm({ nombre: '', areaTareas: 0, variedad: '', etapa: '' });
      setStatusMsg(`Campo "${plotName}" agregado dentro de "${farm.nombre || 'la finca'}".`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al agregar el campo dentro de la finca.');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveFarmAsPlot = (sourceFarm: Farm, targetFarmId: string) => {
    const targetFarm = farms.find((f) => f.id === targetFarmId);
    if (!targetFarm) return;
    const sourceLabel = sourceFarm.nombre.trim() || 'Esta pestaña';
    const targetLabel = targetFarm.nombre.trim() || 'la finca destino';
    setConfirmAction({
      title: 'Mover pestaña como campo interno',
      message: `¿Confirmas mover "${sourceLabel}" (${formatNumber(
        sourceFarm.areaTotalTareas
      )} ta) como un campo interno dentro de "${targetLabel}"? Todos sus gastos, aplicaciones, gasoil, bitácora e historial se conservarán dentro de "${targetLabel}" y se eliminará la pestaña separada.`,
      confirmLabel: 'Sí, mover dentro de la finca',
      onConfirm: async () => {
        setSaving(true);
        setError(null);
        try {
          await api.moveFarmAsPlot(sourceFarm.id, targetFarm.id, sourceFarm.nombre.trim() || undefined);
          setStatusMsg(`"${sourceLabel}" movido exitosamente como campo dentro de "${targetLabel}".`);
          onRefresh();
          onOpenFarmTab?.(targetFarm.id);
        } catch (err: any) {
          setError(err?.message || 'Error al consolidar la pestaña dentro de la finca.');
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const handleSaveCatalogVariety = async (e: React.FormEvent) => {
    e.preventDefault();
    const nombre = varietyForm.nombre.trim();
    const cicloDias = Math.round(Number(varietyForm.cicloDias) || 0);
    if (!nombre || cicloDias <= 0) {
      setError('Indica el nombre de la variedad y un ciclo mayor que 0 días.');
      return;
    }
    setSavingVariety(true);
    setError(null);
    setStatusMsg(null);
    try {
      if (varietyForm.id) {
        await api.updateVariety(varietyForm.id, {
          nombre,
          cicloDias,
          notas: varietyForm.notas,
        });
        setStatusMsg(`Variedad "${nombre}" actualizada (${cicloDias} días).`);
      } else {
        await api.createVariety({
          nombre,
          cicloDias,
          notas: varietyForm.notas,
        });
        setStatusMsg(`Variedad "${nombre}" guardada en el sistema (${cicloDias} días).`);
      }
      setVarietyForm({ id: '', nombre: '', cicloDias: 120, notas: '' });
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Error al guardar la variedad.');
    } finally {
      setSavingVariety(false);
    }
  };

  const handleQuickSaveTypedVariety = async () => {
    const nombre = firstTypedVariety.trim();
    const cicloDias = Math.round(Number(inlineCycleDays) || 0);
    if (!nombre || cicloDias <= 0) {
      setError('Escribe el nombre de la variedad y un ciclo mayor que 0 días.');
      return;
    }
    setSavingVariety(true);
    setError(null);
    try {
      await api.createVariety({ nombre, cicloDias });
      if (farmForm.fechaSiembra) {
        const autoEst = calculateEstimatedHarvestDate(farmForm.fechaSiembra, cicloDias);
        if (autoEst) {
          setManualHarvestOverride(false);
          setFarmForm((prev) => ({ ...prev, fechaEstCosecha: autoEst }));
        }
      }
      setStatusMsg(`Variedad "${nombre}" (${cicloDias} días) agregada al sistema.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la variedad en el catálogo.');
    } finally {
      setSavingVariety(false);
    }
  };

  const handleDeleteCatalogVariety = (v: RiceVariety) => {
    setConfirmAction({
      title: 'Eliminar variedad de arroz',
      message: `¿Deseas realmente eliminar la variedad "${v.nombre}" (${v.cicloDias} días) del catálogo del sistema?`,
      confirmLabel: 'Sí, eliminar variedad',
      danger: true,
      onConfirm: async () => {
        setError(null);
        try {
          await api.deleteVariety(v.id);
          setStatusMsg(`Variedad "${v.nombre}" eliminada del catálogo.`);
          onRefresh();
        } catch (err: any) {
          setError(err?.message || 'No se pudo eliminar la variedad.');
        }
      },
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      await api.createUser({ ...newUser, assignedFarmIds: [] });
      setNewUser({ name: '', email: '', password: '', role: 'encargado' });
      const res = await api.listUsers();
      setUsers(res.users);
      setStatusMsg('Usuario creado correctamente.');
    } catch (err: any) {
      setError(err?.message || 'Error al crear usuario.');
    }
  };

  const triggerJsonDownload = (data: Record<string, unknown>, fileName: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAutoBackup = async (fileName?: string) => {
    setError(null);
    setBackupBusy(true);
    try {
      const data = await api.downloadAutoBackup(fileName);
      const targetName =
        fileName || `respaldo_nube_automatico_${new Date().toISOString().slice(0, 10)}.json`;
      triggerJsonDownload(data, targetName);
      setStatusMsg('Archivo de respaldo actualizado en la nube descargado correctamente.');
    } catch (err: any) {
      setError(err?.message || 'Error al descargar el respaldo automático.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCreateCheckpoint = async () => {
    setError(null);
    setBackupBusy(true);
    try {
      const status = await api.createBackupCheckpoint();
      setAutoBackup(status);
      setStatusMsg('Punto de control guardado en la nube.');
    } catch (err: any) {
      setError(err?.message || 'Error al crear punto de control.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreAutoBackup = (fileName?: string) => {
    setConfirmAction({
      title: 'Restaurar respaldo automático',
      message: fileName
        ? `¿Deseas restaurar la base de datos al punto de control "${fileName}"?`
        : '¿Deseas restaurar los datos desde el último archivo guardado automáticamente en la nube?',
      confirmLabel: 'Sí, restaurar',
      onConfirm: async () => {
        setBackupBusy(true);
        setError(null);
        try {
          await api.restoreAutoBackup(fileName);
          setStatusMsg('Base de datos restaurada desde el respaldo en la nube.');
          onRefresh();
          refreshAdminMeta();
        } catch (err: any) {
          setError(err?.message || 'Error al restaurar respaldo automático.');
        } finally {
          setBackupBusy(false);
        }
      },
    });
  };

  const handleRestoreBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api.restoreBackup(parsed);
      setStatusMsg('Respaldo restaurado y sincronizado en la base de datos.');
      onRefresh();
      refreshAdminMeta();
    } catch (err: any) {
      setError(err?.message || 'Archivo de respaldo inválido.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-[#EBF2DE] border border-[#C6D4B0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1F4E23]">
            {isSingleFarmIsolated && !showAllFarmsInList && visibleFarmsWithIndices[0]
              ? `Campos y Ficha de ${getFarmDisplayName(
                  visibleFarmsWithIndices[0].farm,
                  visibleFarmsWithIndices[0].idx
                )}`
              : 'Ficha Técnica de Fincas y Distribución de Campos'}
          </h2>
          <p className="text-xs text-[#475569]">
            {isSingleFarmIsolated && !showAllFarmsInList
              ? 'Mostrando exclusivamente esta finca y sus campos internos (no se mezclan con otras fincas).'
              : 'Cada pestaña es una finca; sus campos internos se administran dentro de esa misma finca.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSingleFarmIsolated && farms.length > 1 && (
            <div className="flex items-center bg-white border border-[#B8CCA0] rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setShowAllFarmsInList(false)}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  !showAllFarmsInList
                    ? 'bg-[#1F4E23] text-white'
                    : 'text-[#334155] hover:bg-[#F2F6EA]'
                }`}
              >
                Solo esta finca
              </button>
              <button
                type="button"
                onClick={() => setShowAllFarmsInList(true)}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  showAllFarmsInList
                    ? 'bg-[#1F4E23] text-white'
                    : 'text-[#334155] hover:bg-[#F2F6EA]'
                }`}
              >
                Ver todas ({farms.length})
              </button>
            </div>
          )}
          <button
            onClick={() => onOpenPdf('comparacion_fincas')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-[#4E7428] text-[#1F4E23] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Comparar Fincas (PDF)
          </button>
          {isAdmin && onOpenVoiceFarm && (
            <button
              onClick={onOpenVoiceFarm}
              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#2C5E2A] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              Crear finca por voz
            </button>
          )}
          {canWrite &&
            isSingleFarmIsolated &&
            !showAllFarmsInList &&
            visibleFarmsWithIndices[0] && (
              <button
                type="button"
                onClick={() => openEditFarm(visibleFarmsWithIndices[0].farm, true)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#4E7428] hover:bg-[#3F601E] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Agregar campo en{' '}
                {getFarmDisplayName(
                  visibleFarmsWithIndices[0].farm,
                  visibleFarmsWithIndices[0].idx
                )}
              </button>
            )}
          {isAdmin && (
            <button
              onClick={openNewFarm}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                isSingleFarmIsolated && !showAllFarmsInList
                  ? 'bg-white border border-[#4E7428] text-[#1F4E23] hover:bg-[#F5F8F1]'
                  : 'bg-[#4E7428] text-white'
              }`}
            >
              <Plus className="w-4 h-4" />
              {isSingleFarmIsolated && !showAllFarmsInList
                ? 'Crear otra finca aparte'
                : 'Nueva finca'}
            </button>
          )}
          <button
            onClick={() => onOpenPdf('ficha_tecnica')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#1F4E23] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            GENERAR INFORME PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* Farm Form */}
      {showFarmForm && canWrite && (
        <form
          ref={farmFormRef}
          onSubmit={handleSaveFarm}
          className="bg-white border border-[#B8CCA0] rounded-xl p-4 space-y-4"
        >
          <div className="flex justify-between items-center border-b border-[#E2E8F0] pb-2">
            <h3 className="text-sm font-bold text-[#1F4E23]">
              {editingFarmId
                ? 'Editar Ficha de Finca y sus Campos Internos'
                : newFormMode === 'plot_in_farm'
                ? 'Agregar Campo Interno dentro de una Finca Existente'
                : 'Registrar Nueva Finca Arrocera (Nueva Pestaña)'}
            </h3>
            <button
              type="button"
              onClick={() => setShowFarmForm(false)}
              className="text-xs text-[#64748B] cursor-pointer"
            >
              Cancelar
            </button>
          </div>

          {!editingFarmId && farms.length > 0 && (
            <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-lg p-3 space-y-2 text-xs">
              <div className="font-bold text-[#1F4E23]">
                ¿Qué deseas crear? (Recuerda: los campos van dentro de su finca, nunca como pestaña aparte)
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNewFormMode('plot_in_farm');
                    setTargetParentFarmId((prev) => prev || activeFarmId || farms[0]?.id || '');
                  }}
                  className={`px-3 py-1.5 rounded-lg border font-bold cursor-pointer ${
                    newFormMode === 'plot_in_farm'
                      ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                      : 'bg-white text-[#334155] border-[#CBD5E1]'
                  }`}
                >
                  Agregar como campo dentro de una finca existente
                </button>
                <button
                  type="button"
                  onClick={() => setNewFormMode('new_farm')}
                  className={`px-3 py-1.5 rounded-lg border font-bold cursor-pointer ${
                    newFormMode === 'new_farm'
                      ? 'bg-[#1F4E23] text-white border-[#1F4E23]'
                      : 'bg-white text-[#334155] border-[#CBD5E1]'
                  }`}
                >
                  Crear una nueva finca independiente (pestaña propia)
                </button>
              </div>
              {newFormMode === 'plot_in_farm' && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#334155]">Finca destino:</span>
                  <select
                    value={targetParentFarmId}
                    onChange={(e) => setTargetParentFarmId(e.target.value)}
                    className="px-2.5 py-1.5 border border-[#8BAE5C] rounded-lg bg-white font-bold text-[#1F4E23]"
                  >
                    {farms.map((fItem, fIdx) => (
                      <option key={fItem.id} value={fItem.id}>
                        {getFarmDisplayName(fItem, fIdx)} ({formatNumber(fItem.areaTotalTareas)} ta)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <datalist id="farms-variedades-list">
            {knownVarieties.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="farms-etapas-list">
            {Array.from(
              new Set(['1ra Etapa', '2da Etapa', '3ra Etapa', ...knownEtapas])
            ).map((et) => (
              <option key={et} value={et} />
            ))}
          </datalist>

          {(knownVarieties.length > 0 || knownEtapas.length > 0) && (
            <div className="bg-[#F5F8F1] border border-[#DCE6D0] rounded-lg px-3 py-2 text-[11px] space-y-1.5">
              <div className="font-bold text-[#1F4E23]">
                Datos internos disponibles al registrar este campo (clic para usar o escribe libremente):
              </div>
              {knownVarieties.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[#475569] font-semibold">Variedades:</span>
                  {knownVarieties.map((v) => {
                    const catMatch = findVarietyInCatalog(v, varietiesCatalog);
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() =>
                          setFarmForm((prev) => {
                            const current = prev.variedadesText
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const nextText = current.includes(v)
                              ? prev.variedadesText
                              : [...current, v].join(', ');
                            return applyAutoHarvestToForm(
                              { ...prev, variedadesText: nextText },
                              false
                            );
                          })
                        }
                        className="px-2 py-0.5 rounded bg-white border border-[#B8CCA0] text-[#114C20] font-medium hover:bg-[#EBF2DE] cursor-pointer"
                      >
                        + {v}
                        {catMatch ? ` (${catMatch.cicloDias}d)` : ''}
                      </button>
                    );
                  })}
                </div>
              )}
              {knownEtapas.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[#475569] font-semibold">Etapas:</span>
                  {knownEtapas.map((et) => (
                    <button
                      key={et}
                      type="button"
                      onClick={() =>
                        setFarmForm((prev) => ({ ...prev, etapaActual: et }))
                      }
                      className="px-2 py-0.5 rounded bg-white border border-[#B8CCA0] text-[#114C20] font-medium hover:bg-[#EBF2DE] cursor-pointer"
                    >
                      {et}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Nombre de la finca (pestaña principal) *
              </label>
              <input
                type="text"
                value={farmForm.nombre}
                onChange={(e) => setFarmForm({ ...farmForm, nombre: e.target.value })}
                placeholder="Ej. Las Gordas, Laurel..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Área total (tareas)
              </label>
              <div className="flex gap-1.5">
                <div className="flex-1">
                  <CalcNumberInput
                    value={farmForm.areaTotalTareas}
                    calcTitle="Calculadora — Área Total (tareas)"
                    onChangeValue={(val) =>
                      setFarmForm({ ...farmForm, areaTotalTareas: val })
                    }
                  />
                </div>
                {farmForm.campos.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setFarmForm((prev) => ({
                        ...prev,
                        areaTotalTareas: prev.campos.reduce(
                          (acc, c) => acc + (Number(c.areaTareas) || 0),
                          0
                        ),
                      }))
                    }
                    title="Sumar áreas de las parcelas"
                    className="px-2 py-1 rounded-lg border border-[#B8CCA0] bg-[#EBF2DE] text-[#1F4E23] text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    Sumar
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Propietario</label>
              <input
                type="text"
                value={farmForm.propietario}
                onChange={(e) => setFarmForm({ ...farmForm, propietario: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Encargado</label>
              <input
                type="text"
                value={farmForm.encargado}
                onChange={(e) => setFarmForm({ ...farmForm, encargado: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Teléfono</label>
              <input
                type="text"
                value={farmForm.telefono}
                onChange={(e) => setFarmForm({ ...farmForm, telefono: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Dirección / Ubicación</label>
              <input
                type="text"
                value={farmForm.direccion}
                onChange={(e) => setFarmForm({ ...farmForm, direccion: e.target.value })}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[#114C20] flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#54AB2E]" />
                    Coordenadas GPS para Predictor Climático y Alertas de Lluvia
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Necesarias para recibir alertas si está lloviendo en la finca o si lloverá en 2 días.
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLocationPickerOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Ubicar en Mapa Google
                  </button>
                  {(farmForm.latitud !== null || farmForm.longitud !== null) && (
                    <button
                      type="button"
                      onClick={() =>
                        setFarmForm((prev) => ({
                          ...prev,
                          latitud: null,
                          longitud: null,
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#475569] font-semibold cursor-pointer"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Latitud (ej. 19.3833)
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={farmForm.latitud ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      setFarmForm({
                        ...farmForm,
                        latitud: raw === '' ? null : Number(raw),
                      });
                    }}
                    placeholder="Ej. 19.383300"
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Longitud (ej. -69.8500)
                  </label>
                  <input
                    type="number"
                    step="0.000001"
                    value={farmForm.longitud ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      setFarmForm({
                        ...farmForm,
                        longitud: raw === '' ? null : Number(raw),
                      });
                    }}
                    placeholder="Ej. -69.850000"
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
                  />
                </div>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={farmForm.usesPump}
                  onChange={(e) =>
                    setFarmForm({ ...farmForm, usesPump: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#114C20]"
                />
                <Gauge className="w-4 h-4 text-[#4E7428]" />
                <span className="font-bold text-[#114C20]">
                  Esta finca usa bomba de riego (habilita Reloj de la Bomba)
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <label className="font-semibold text-[#334155]">
                  Consumo estimado (gal/hora):
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  disabled={!farmForm.usesPump}
                  value={farmForm.pumpGallonsPerHour}
                  onChange={(e) =>
                    setFarmForm({
                      ...farmForm,
                      pumpGallonsPerHour: Number(e.target.value) || 0,
                    })
                  }
                  className="w-28 px-2.5 py-1.5 border border-[#CBD5E1] rounded-lg bg-white tabular-nums disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={!farmForm.usesPump}
                  onClick={() =>
                    setFarmForm({
                      ...farmForm,
                      pumpGallonsPerHour: ISEKI_DEFAULT_GALLONS_PER_HOUR,
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[#8BAE5C] bg-white hover:bg-[#EBF2DE] text-[#114C20] font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  Patrón {ISEKI_PUMP_BRAND} ({ISEKI_REF_GALLONS} gal / {ISEKI_REF_HOURS} h)
                </button>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Etapa productiva actual</label>
              <input
                type="text"
                list="farms-etapas-list"
                value={farmForm.etapaActual}
                onChange={(e) => setFarmForm({ ...farmForm, etapaActual: e.target.value })}
                placeholder="Ej. 1ra Etapa, Preparación..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">% Participación Encargado</label>
              <CalcNumberInput
                value={farmForm.porcentajeEncargado}
                calcTitle="Calculadora — % Participación"
                onChangeValue={(val) =>
                  setFarmForm({ ...farmForm, porcentajeEncargado: val })
                }
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Fecha de siembra</label>
              <input
                type="date"
                value={farmForm.fechaSiembra}
                onChange={(e) => {
                  const nextSiembra = e.target.value;
                  setManualHarvestOverride(false);
                  setFarmForm((prev) =>
                    applyAutoHarvestToForm({ ...prev, fechaSiembra: nextSiembra }, false)
                  );
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="block font-semibold text-[#334155]">
                  Fecha estimada cosecha
                </label>
                {matchedFormVariety && farmForm.fechaSiembra && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualHarvestOverride(false);
                      setFarmForm((prev) => applyAutoHarvestToForm(prev, false));
                    }}
                    className="text-[10px] font-bold text-[#1F4E23] hover:underline cursor-pointer"
                  >
                    Auto ({matchedFormVariety.cicloDias}d)
                  </button>
                )}
              </div>
              <input
                type="date"
                value={farmForm.fechaEstCosecha}
                onChange={(e) => {
                  const val = e.target.value;
                  setManualHarvestOverride(Boolean(val));
                  setFarmForm({ ...farmForm, fechaEstCosecha: val });
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 space-y-2">
              <label className="block font-semibold text-[#334155]">
                Variedades (escribe libremente o elige una del catálogo para calcular la cosecha automática)
              </label>
              <input
                type="text"
                list="farms-variedades-list"
                value={farmForm.variedadesText}
                onChange={(e) => {
                  const nextText = e.target.value;
                  setFarmForm((prev) =>
                    applyAutoHarvestToForm({ ...prev, variedadesText: nextText }, false)
                  );
                }}
                placeholder="Ej. Juma 6920, Robusta..."
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
              />

              {/* Inline quick-save if typed variety doesn't have a cycle in catalog yet */}
              {firstTypedVariety && !matchedFormVariety && (
                <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#475569]">
                    ¿Quieres guardar <strong>“{firstTypedVariety}”</strong> con su ciclo en días para calcular la cosecha automáticamente?
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="w-28">
                      <CalcNumberInput
                        value={inlineCycleDays}
                        calcTitle={`Ciclo (días) — ${firstTypedVariety}`}
                        onChangeValue={(val) => setInlineCycleDays(Math.max(1, Math.round(val)))}
                        placeholder="Días"
                      />
                    </div>
                    <span className="text-[#475569] font-semibold">días</span>
                    <button
                      type="button"
                      disabled={savingVariety}
                      onClick={handleQuickSaveTypedVariety}
                      className="px-2.5 py-1.5 rounded-lg bg-[#4E7428] hover:bg-[#3F5F20] text-white font-bold cursor-pointer disabled:opacity-60"
                    >
                      {savingVariety ? 'Guardando...' : 'Guardar ciclo y calcular'}
                    </button>
                  </div>
                </div>
              )}

              {/* Live Estimated Harvest Date Preview Casilla */}
              {(farmForm.fechaEstCosecha || (farmForm.fechaSiembra && matchedFormVariety)) && (
                <div className="bg-[#EBF2DE] border border-[#B8CCA0] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1F4E23]">
                  <div>
                    <span className="font-bold">Casilla de Fecha Estimada de Cosecha:</span>{' '}
                    <span>
                      {farmForm.nombre.trim() || 'Este campo'} (
                      {formatNumber(Number(farmForm.areaTotalTareas) || 0, 0)} tareas)
                      {matchedFormVariety
                        ? ` · ${matchedFormVariety.nombre} (ciclo ${matchedFormVariety.cicloDias} días)`
                        : firstTypedVariety
                        ? ` · ${firstTypedVariety}`
                        : ''}
                    </span>
                  </div>
                  <div className="font-extrabold tabular-nums">
                    Cosecha est.: {formatDateDisplay(farmForm.fechaEstCosecha)}
                    {(() => {
                      const rem = calculateDaysToHarvest(farmForm.fechaEstCosecha);
                      if (rem === null) return '';
                      if (rem > 0) return ` · Faltan ${rem} días`;
                      if (rem === 0) return ' · Hoy';
                      return ` · Hace ${Math.abs(rem)} días`;
                    })()}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Parcelas / Campos */}
          <div className="border-t border-[#E2E8F0] pt-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-[#1F4E23] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#54AB2E]" />
                  Distribución de Campos dentro de {farmForm.nombre.trim() || 'esta Finca'} (no crean otra pestaña)
                </span>
                {farmForm.campos.length > 0 && (
                  <p className="text-[11px] text-[#475569] tabular-nums">
                    Suma distribuida en campos:{' '}
                    <strong>
                      {formatNumber(
                        farmForm.campos.reduce((acc, c) => acc + (Number(c.areaTareas) || 0), 0),
                        2
                      )}{' '}
                      ta
                    </strong>{' '}
                    de {formatNumber(Number(farmForm.areaTotalTareas) || 0, 2)} ta totales de la finca.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {farmForm.campos.length === 0 && Number(farmForm.areaTotalTareas) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const total = Number(farmForm.areaTotalTareas) || 0;
                      const half1 = Math.round((total / 2) * 100) / 100;
                      const half2 = Math.round((total - half1) * 100) / 100;
                      const baseVar = farmForm.variedadesText.split(',')[0]?.trim() || '';
                      setFarmForm((prev) => ({
                        ...prev,
                        campos: [
                          {
                            id: `c-${Date.now()}-1`,
                            nombre: 'Campo 1',
                            areaTareas: half1,
                            variedad: baseVar,
                            etapa: prev.etapaActual || '',
                          },
                          {
                            id: `c-${Date.now()}-2`,
                            nombre: 'Campo 2',
                            areaTareas: half2,
                            variedad: baseVar,
                            etapa: prev.etapaActual || '',
                          },
                        ],
                      }));
                    }}
                    className="px-2.5 py-1 rounded bg-[#EBF2DE] border border-[#B8CCA0] text-[11px] font-bold text-[#1F4E23] cursor-pointer"
                  >
                    Dividir en 2 campos
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setFarmForm((prev) => ({
                      ...prev,
                      campos: [
                        ...prev.campos,
                        {
                          id: `c-${Date.now()}`,
                          nombre: `Campo ${prev.campos.length + 1}`,
                          areaTareas: 0,
                          variedad: prev.variedadesText.split(',')[0]?.trim() || '',
                          etapa: prev.etapaActual || '',
                        },
                      ],
                    }))
                  }
                  className="px-2.5 py-1 rounded bg-[#4E7428] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar campo dentro de la finca
                </button>
              </div>
            </div>
            {farmForm.campos.length === 0 ? (
              <p className="text-[11px] text-[#64748B] bg-[#FAFBF7] border border-dashed border-[#CBD5E1] rounded-lg px-3 py-2">
                Esta finca aún no tiene sub-campos divididos. Haz clic en “+ Agregar campo dentro de la finca” para dividir su tareaje entre 2 o más campos dentro de esta misma pestaña.
              </p>
            ) : (
              farmForm.campos.map((c, idx) => (
                <div
                  key={c.id}
                  id={`farm-campo-edit-${c.id}`}
                  className={`grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs p-1.5 rounded-lg transition-colors ${
                    highlightedCampoId === c.id
                      ? 'bg-[#EBF5E5] ring-2 ring-[#54AB2E]'
                      : ''
                  }`}
                >
                  <input
                    type="text"
                    value={c.nombre}
                    onChange={(e) => {
                      const next = [...farmForm.campos];
                      next[idx] = { ...c, nombre: e.target.value };
                      setFarmForm({ ...farmForm, campos: next });
                    }}
                    placeholder="Nombre del campo (ej. Campo El Guardia)"
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded"
                  />
                  <CalcNumberInput
                    value={c.areaTareas}
                    calcTitle={`Calculadora — Área (${c.nombre || 'Campo'})`}
                    onChangeValue={(val) => {
                      const next = [...farmForm.campos];
                      next[idx] = { ...c, areaTareas: val };
                      setFarmForm({ ...farmForm, campos: next });
                    }}
                    placeholder="Tareas"
                    className="w-full px-2 py-1.5 border border-[#CBD5E1] rounded tabular-nums"
                  />
                  <input
                    type="text"
                    list="farms-variedades-list"
                    value={c.variedad}
                    onChange={(e) => {
                      const next = [...farmForm.campos];
                      next[idx] = { ...c, variedad: e.target.value };
                      setFarmForm({ ...farmForm, campos: next });
                    }}
                    placeholder="Variedad (libre)"
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded"
                  />
                  <input
                    type="text"
                    list="farms-etapas-list"
                    value={c.etapa}
                    onChange={(e) => {
                      const next = [...farmForm.campos];
                      next[idx] = { ...c, etapa: e.target.value };
                      setFarmForm({ ...farmForm, campos: next });
                    }}
                    placeholder="Etapa (libre)"
                    className="px-2 py-1.5 border border-[#CBD5E1] rounded"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const plotLabel = c.nombre.trim() || `Campo ${idx + 1}`;
                      setConfirmAction({
                        title: 'Quitar campo de la finca',
                        message: `¿Deseas realmente quitar el campo "${plotLabel}" (${formatNumber(
                          c.areaTareas
                        )} ta) de esta finca?`,
                        confirmLabel: 'Sí, quitar campo',
                        danger: true,
                        onConfirm: async () => {
                          setFarmForm((prev) => ({
                            ...prev,
                            campos: prev.campos.filter((_, i) => i !== idx),
                          }));
                        },
                      });
                    }}
                    className="text-red-600 text-xs font-semibold hover:underline cursor-pointer text-left sm:text-center"
                  >
                    Quitar
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-lg bg-[#1F4E23] text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Guardar Finca'}
            </button>
          </div>
        </form>
      )}

      {/* Farms Grid */}
      {farms.length === 0 ? (
        <div className="bg-white border border-[#C6D4B0] rounded-xl p-6 text-center space-y-3">
          <p className="text-sm font-bold text-[#1F4E23]">
            No hay fincas registradas (Modo Inicio en Cero)
          </p>
          <p className="text-xs text-[#475569] max-w-lg mx-auto">
            Crea tu primera finca hablando por voz (nombre, tareas, variedad, encargado y fecha de siembra) o usando el formulario manual.
          </p>
          {isAdmin && (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {onOpenVoiceFarm && (
                <button
                  type="button"
                  onClick={onOpenVoiceFarm}
                  className="min-h-[40px] px-4 rounded-lg bg-[#1F4E23] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  Crear Primera Finca por Voz
                </button>
              )}
              <button
                type="button"
                onClick={openNewFarm}
                className="min-h-[40px] px-4 rounded-lg bg-[#4E7428] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Crear Finca Manualmente
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          className={`grid gap-4 ${
            visibleFarmsWithIndices.length === 1
              ? 'grid-cols-1'
              : 'grid-cols-1 md:grid-cols-2'
          }`}
        >
          {visibleFarmsWithIndices.map(({ farm: f, idx }) => {
            const isActiveTab = activeFarmId === f.id;
            const displayName = getFarmDisplayName(f, idx);
            const harvestInfo = resolveFarmHarvestSummary(f, varietiesCatalog);
            const sumCamposTareas = f.campos.reduce(
              (acc, c) => acc + (Number(c.areaTareas) || 0),
              0
            );
            const effectiveBaseTareas = Math.max(f.areaTotalTareas || 0, sumCamposTareas);
            const unassignedTareas = Math.max(0, (f.areaTotalTareas || 0) - sumCamposTareas);
            const otherFarms = farms.filter((other) => other.id !== f.id);
            const chosenMoveTarget =
              moveTargetByFarm[f.id] || (otherFarms[0]?.id ?? '');

            return (
            <div
              key={f.id}
              className={`bg-white rounded-lg overflow-hidden flex flex-col border ${
                isActiveTab ? 'border-[#1F4E23] ring-2 ring-[#8BAE5C]/40' : 'border-[#D4DFC1]'
              }`}
            >
              <div className="bg-[#1F4E23] text-white px-4 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold">{displayName}</h3>
                    {isActiveTab && (
                      <span className="px-1.5 py-0.5 rounded bg-[#4E7428] text-[10px] font-bold text-[#EBF2DE]">
                        Finca abierta
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#DCE6CA]">
                    {f.etapaActual ? `${f.etapaActual} · ` : ''}
                    {formatNumber(f.areaTotalTareas)} tareas · {formatNumber(f.porcentajeEncargado)}% enc.
                    {f.usesPump ? ` · Bomba ${ISEKI_PUMP_BRAND} (${formatNumber(f.pumpGallonsPerHour || 0, 2)} gal/h)` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {onOpenFarmTab && !isActiveTab && (
                    <button
                      type="button"
                      onClick={() => onOpenFarmTab(f.id)}
                      className="px-2.5 py-1 rounded bg-[#4E7428] hover:bg-[#5E8932] text-[11px] font-bold text-white cursor-pointer"
                    >
                      Abrir finca →
                    </button>
                  )}
                  {canWrite && (
                    <button
                      onClick={() => openEditFarm(f)}
                      className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                      title="Editar finca"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => handleDeleteFarm(f)}
                      className="p-1.5 rounded hover:bg-red-500/30 cursor-pointer"
                      title="Eliminar finca"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 text-xs space-y-2.5 flex-1">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-[#64748B] block">Propietario</span>
                    <span className="font-semibold">{f.propietario || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Encargado</span>
                    <span className="font-semibold">{f.encargado || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Siembra / Edad</span>
                    <span className="font-semibold tabular-nums">
                      {f.fechaSiembra
                        ? `${formatDateDisplay(f.fechaSiembra)} (${calculateCropAgeDays(f.fechaSiembra)} días)`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Variedades</span>
                    <span className="font-semibold">
                      {f.variedades.length > 0 ? f.variedades.join(', ') : '—'}
                      {harvestInfo.cicloDias ? ` (${harvestInfo.cicloDias}d)` : ''}
                    </span>
                  </div>
                </div>

                {/* Coordenadas GPS / Clima */}
                <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[#54AB2E] shrink-0" />
                    <span className="text-[#334155] truncate tabular-nums">
                      {typeof f.latitud === 'number' && typeof f.longitud === 'number'
                        ? `GPS clima: ${f.latitud.toFixed(4)}, ${f.longitud.toFixed(4)}`
                        : 'Sin coordenadas climáticas'}
                    </span>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => openEditFarm(f)}
                      className="text-[#114C20] font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      {typeof f.latitud === 'number' ? 'Cambiar' : 'Ubicar'}
                    </button>
                  )}
                </div>

                {/* Casilla dedicada: Fecha estimada de cosecha */}
                <div className="bg-[#F4F8EC] border border-[#C6D4B0] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="w-4 h-4 text-[#1F4E23] shrink-0" />
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[#4E7428] block">
                        Fecha estimada de cosecha
                      </span>
                      <span className="font-bold text-[#1F4E23] tabular-nums">
                        {harvestInfo.fechaEstCosecha
                          ? `${displayName} (${formatNumber(f.areaTotalTareas, f.areaTotalTareas % 1 === 0 ? 0 : 2)} ta): ${formatDateDisplay(harvestInfo.fechaEstCosecha)}`
                          : 'Pendiente (registra variedad + siembra)'}
                      </span>
                    </div>
                  </div>
                  {harvestInfo.fechaEstCosecha && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {harvestInfo.cicloDias && (
                        <span className="px-1.5 py-0.5 rounded bg-white border border-[#B8CCA0] text-[10px] font-bold text-[#1F4E23] tabular-nums">
                          {harvestInfo.cicloDias} días
                        </span>
                      )}
                      {harvestInfo.daysRemaining !== null && (
                        <span className="px-2 py-0.5 rounded bg-[#1F4E23] text-white text-[10px] font-bold tabular-nums">
                          {harvestInfo.daysRemaining > 0
                            ? `Faltan ${harvestInfo.daysRemaining}d`
                            : harvestInfo.daysRemaining === 0
                            ? 'Hoy'
                            : `Hace ${Math.abs(harvestInfo.daysRemaining)}d`}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Distribución de Campos exclusivos dentro de ESTA Finca */}
                <div className="pt-2.5 border-t border-[#E2E8F0] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#1F4E23] flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#54AB2E]" />
                        Distribución de Campos dentro de {displayName}
                      </span>
                      <span className="text-[11px] text-[#64748B] tabular-nums">
                        {f.campos.length} {f.campos.length === 1 ? 'campo' : 'campos'} ·{' '}
                        {formatNumber(sumCamposTareas)} ta asignadas
                        {unassignedTareas > 0
                          ? ` · ${formatNumber(unassignedTareas)} ta sin asignar`
                          : ''}
                      </span>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => {
                          if (quickPlotFarmId === f.id) {
                            setQuickPlotFarmId(null);
                          } else {
                            setQuickPlotFarmId(f.id);
                            setQuickPlotForm({
                              nombre: `Campo ${f.campos.length + 1}`,
                              areaTareas: unassignedTareas > 0 ? unassignedTareas : 0,
                              variedad: f.variedades[0] || '',
                              etapa: f.etapaActual || '',
                            });
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[#4E7428] hover:bg-[#3F5F20] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Agregar campo aquí
                      </button>
                    )}
                  </div>

                  {quickPlotFarmId === f.id && canWrite && (
                    <div className="bg-[#F4F8EC] border border-[#8BAE5C] rounded-lg p-2.5 space-y-2">
                      <div className="text-[11px] font-bold text-[#1F4E23]">
                        Nuevo campo dentro de {displayName} (se guarda en esta misma pestaña):
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={quickPlotForm.nombre}
                          onChange={(e) =>
                            setQuickPlotForm((prev) => ({ ...prev, nombre: e.target.value }))
                          }
                          placeholder="Nombre del campo"
                          className="px-2 py-1.5 border border-[#CBD5E1] rounded bg-white text-xs font-semibold text-[#1F4E23]"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={quickPlotForm.areaTareas || ''}
                          onChange={(e) =>
                            setQuickPlotForm((prev) => ({
                              ...prev,
                              areaTareas: Number(e.target.value) || 0,
                            }))
                          }
                          placeholder="Tareas (ej. 85)"
                          className="px-2 py-1.5 border border-[#CBD5E1] rounded bg-white text-xs tabular-nums font-semibold"
                        />
                        <input
                          type="text"
                          value={quickPlotForm.variedad}
                          onChange={(e) =>
                            setQuickPlotForm((prev) => ({ ...prev, variedad: e.target.value }))
                          }
                          placeholder="Variedad (ej. JUMA 69-20)"
                          className="px-2 py-1.5 border border-[#CBD5E1] rounded bg-white text-xs"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setQuickPlotFarmId(null)}
                          className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveQuickPlot(f)}
                          className="px-3 py-1 rounded bg-[#1F4E23] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {saving ? 'Guardando...' : 'Guardar campo en esta finca'}
                        </button>
                      </div>
                    </div>
                  )}

                  {f.campos.length === 0 ? (
                    <span className="text-[11px] text-[#94A3B8] block">
                      Sin campos divididos aún dentro de {displayName}.
                    </span>
                  ) : (
                    <div className="space-y-1.5">
                      {f.campos.map((c) => {
                        const pct =
                          effectiveBaseTareas > 0
                            ? Math.round(((Number(c.areaTareas) || 0) / effectiveBaseTareas) * 1000) /
                              10
                            : 0;
                        return (
                          <div
                            key={c.id}
                            onClick={() => {
                              if (canWrite) openEditFarm(f, false, c.id);
                            }}
                            title={canWrite ? `Toca para editar ${c.nombre || 'este campo'}` : undefined}
                            className={`bg-[#F7F9F2] px-3 py-1.5 rounded border border-[#E2E8F0] space-y-1 ${
                              canWrite ? 'hover:border-[#54AB2E] hover:bg-[#EBF5E5]/60 cursor-pointer transition-colors' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#1F4E23]">
                                {c.nombre || 'Campo'}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="text-[#334155] font-semibold tabular-nums">
                                  {c.variedad || '—'} · {formatNumber(c.areaTareas)} ta ({pct}%)
                                </span>
                                {canWrite && (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      openEditFarm(f, false, c.id);
                                    }}
                                    title={`Editar ${c.nombre || 'campo'}`}
                                    className="px-2 py-0.5 rounded bg-[#EBF2DE] hover:bg-[#D8E7BF] border border-[#B8CCA0] text-[#1F4E23] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    Editar
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                              <div
                                className="h-full bg-[#54AB2E] rounded-full"
                                style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Admin Utility: Move misplaced tab cleanly inside another Finca */}
                {isAdmin && otherFarms.length > 0 && (
                  <div className="pt-2.5 border-t border-dashed border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#475569] flex items-center gap-1 font-medium">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-[#4E7428]" />
                      ¿Esta pestaña es un campo dentro de otra finca?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={chosenMoveTarget}
                        onChange={(e) =>
                          setMoveTargetByFarm((prev) => ({
                            ...prev,
                            [f.id]: e.target.value,
                          }))
                        }
                        aria-label={`Mover ${displayName} dentro de otra finca`}
                        className="px-2 py-1 border border-[#CBD5E1] rounded bg-[#FAFBF7] text-[#1E293B] font-semibold"
                      >
                        {otherFarms.map((other) => {
                          const oIdx = farms.findIndex((item) => item.id === other.id);
                          return (
                            <option key={other.id} value={other.id}>
                              Dentro de: {getFarmDisplayName(other, oIdx)}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={!chosenMoveTarget || saving}
                        onClick={() => handleMoveFarmAsPlot(f, chosenMoveTarget)}
                        className="px-2.5 py-1 rounded bg-[#FAFBF7] hover:bg-[#EBF2DE] border border-[#8BAE5C] text-[#1F4E23] font-bold cursor-pointer disabled:opacity-50"
                      >
                        Mover como campo
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Catálogo del Sistema: Variedades de Arroz y Ciclo (Días) */}
      <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
        <div className="bg-[#234B1E] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
          <span className="flex items-center gap-2">
            <Sprout className="w-4 h-4 text-[#DCE6CA]" />
            Catálogo del Sistema: Variedades de Arroz y Ciclo (Días)
          </span>
          <span className="text-[11px] font-normal text-[#DCE6CA]">
            {varietiesCatalog.length} {varietiesCatalog.length === 1 ? 'variedad registrada' : 'variedades registradas'}
          </span>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <p className="text-[#475569]">
            Agrega libremente el nombre de cada variedad y su ciclo en días (por ejemplo: <strong>Juma 6920</strong> → <strong>120 días</strong>). Cada vez que registres un campo y pongas la fecha de siembra, la fecha estimada de cosecha se calculará automáticamente.
          </p>

          {canWrite && (
            <form
              onSubmit={handleSaveCatalogVariety}
              className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block font-semibold text-[#334155] mb-1">
                  Nombre de la variedad *
                </label>
                <input
                  type="text"
                  required
                  value={varietyForm.nombre}
                  onChange={(e) =>
                    setVarietyForm((prev) => ({ ...prev, nombre: e.target.value }))
                  }
                  placeholder="Ej. Juma 6920, Robusta..."
                  className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-[#334155] mb-1">
                  Ciclo del cultivo (días) *
                </label>
                <CalcNumberInput
                  value={varietyForm.cicloDias}
                  calcTitle="Calculadora — Ciclo (días)"
                  onChangeValue={(val) =>
                    setVarietyForm((prev) => ({
                      ...prev,
                      cicloDias: Math.max(1, Math.round(val)),
                    }))
                  }
                  placeholder="Ej. 120"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-[#334155] mb-1">
                  Notas (opcional)
                </label>
                <input
                  type="text"
                  value={varietyForm.notas}
                  onChange={(e) =>
                    setVarietyForm((prev) => ({ ...prev, notas: e.target.value }))
                  }
                  placeholder="Ej. Ciclo medio..."
                  className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                />
              </div>
              <div className="sm:col-span-2 flex gap-1.5">
                <button
                  type="submit"
                  disabled={savingVariety}
                  className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#1F4E23] hover:bg-[#2B632F] text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingVariety
                    ? 'Guardando...'
                    : varietyForm.id
                    ? 'Actualizar'
                    : 'Agregar'}
                </button>
                {varietyForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setVarietyForm({ id: '', nombre: '', cicloDias: 120, notas: '' })
                    }
                    className="px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[#475569] font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          )}

          {varietiesCatalog.length === 0 ? (
            <div className="text-center py-4 bg-[#FAFBF7] border border-dashed border-[#CBD8B8] rounded-lg text-[#64748B]">
              No hay variedades guardadas en el sistema todavía. Agrega tu primera variedad arriba (ej. Juma 6920 · 120 días).
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {varietiesCatalog.map((v) => (
                <div
                  key={v.id}
                  className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#1F4E23] truncate">{v.nombre}</div>
                    <div className="text-[11px] text-[#475569] tabular-nums">
                      Ciclo: <strong className="text-[#114C20]">{v.cicloDias} días</strong>
                      {v.notas ? ` · ${v.notas}` : ''}
                    </div>
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setVarietyForm({
                            id: v.id,
                            nombre: v.nombre,
                            cicloDias: v.cicloDias,
                            notas: v.notas || '',
                          })
                        }
                        title="Editar variedad"
                        className="p-1.5 rounded hover:bg-[#EBF2DE] text-[#1F4E23] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCatalogVariety(v)}
                        title="Eliminar variedad"
                        className="p-1.5 rounded hover:bg-red-50 text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Admin Only: Users & Roles + Automatic Cloud Backup & Field Trial Mode */}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          {/* Control de Usuarios y Permisos */}
          <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden">
            <div className="bg-[#234B1E] text-white px-4 py-2.5 flex items-center gap-2 text-sm font-bold">
              <Shield className="w-4 h-4" />
              Control de Usuarios y Permisos
            </div>
            <div className="p-4 space-y-4">
              <div className="divide-y divide-[#E2E8F0] text-xs">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-[#1E293B]">{u.name}</div>
                      <div className="text-[11px] text-[#64748B]">{u.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={u.role}
                        disabled={u.id === currentUser.id}
                        onChange={async (e) => {
                          await api.updateUser(u.id, { role: e.target.value });
                          const res = await api.listUsers();
                          setUsers(res.users);
                        }}
                        className="px-2 py-1 border border-[#CBD5E1] rounded bg-[#FAFBF7] text-xs"
                      >
                        <option value="admin">Administrador</option>
                        <option value="encargado">Encargado</option>
                        <option value="encargado_bitacora">
                          Encargado Campo (Bitácora y Bomba)
                        </option>
                        <option value="visor">Solo Lectura</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleCreateUser}
                className="border-t border-[#E2E8F0] pt-3 space-y-2 text-xs"
              >
                <div className="font-bold text-[#1F4E23] flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4" />
                  Agregar Usuario (Encargado / Contador)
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
                    placeholder="Correo electrónico"
                    value={newUser.email}
                    onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Contraseña (mín. 6)"
                    value={newUser.password}
                    onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg"
                  />
                  <select
                    value={newUser.role}
                    onChange={(e) =>
                      setNewUser({ ...newUser, role: e.target.value as UserRole })
                    }
                    className="px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="encargado_bitacora">
                      Encargado Campo (Bitácora y Bomba)
                    </option>
                    <option value="encargado">Encargado (Operaciones)</option>
                    <option value="visor">Visor / Contador (Solo lectura)</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-lg bg-[#4E7428] text-white font-semibold cursor-pointer"
                >
                  Crear Usuario
                </button>
              </form>
            </div>
          </div>

          {/* Respaldo Automático en la Nube & Modo Prueba Real */}
          <div className="bg-white border border-[#D4DFC1] rounded-lg overflow-hidden flex flex-col">
            <div className="bg-[#234B1E] text-white px-4 py-2.5 flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-2">
                <DatabaseBackup className="w-4 h-4" />
                Respaldo Automático en la Nube y Modo Cero
              </span>
              <span className="text-[11px] font-medium text-[#DCE6CA] flex items-center gap-1">
                <CloudCheck className="w-3.5 h-3.5" />
                Auto-guardado activo
              </span>
            </div>

            <div className="p-4 space-y-3.5 text-xs text-[#475569] flex-1">
              {/* Live Auto Cloud Backup Status Box */}
              <div className="bg-[#F4F8EC] border border-[#C6D4B0] rounded-lg p-3 space-y-1.5">
                <div className="font-bold text-[#1F4E23] flex items-center justify-between">
                  <span>Archivo continuo en la nube (respaldo_nube_automatico.json)</span>
                  {autoBackup?.latest && (
                    <span className="text-[11px] font-normal text-[#475569] tabular-nums">
                      {(autoBackup.latest.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                  )}
                </div>
                {autoBackup?.latest ? (
                  <>
                    <p className="text-[11px] text-[#334155]">
                      Última actualización automática:{' '}
                      <strong className="tabular-nums">
                        {new Date(autoBackup.latest.updatedAt).toLocaleString('es-DO')}
                      </strong>
                    </p>
                    <p className="text-[11px] text-[#475569] tabular-nums">
                      Contenido: {autoBackup.latest.farmsCount} fincas ·{' '}
                      {autoBackup.latest.expensesCount} gastos ·{' '}
                      {autoBackup.latest.applicationsCount} aplicaciones ·{' '}
                      {autoBackup.latest.gasoilCount} gasoil ·{' '}
                      {autoBackup.latest.productionCount} cosechas
                    </p>
                  </>
                ) : (
                  <p className="text-[11px]">Sincronizando archivo de respaldo automático...</p>
                )}
              </div>

              {/* Action buttons */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => handleDownloadAutoBackup()}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1F4E23] text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  Descargar Respaldo Actualizado
                </button>

                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleCreateCheckpoint}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-[#4E7428] text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <History className="w-4 h-4" />
                  Guardar Punto de Control
                </button>

                <button
                  type="button"
                  disabled={backupBusy || !autoBackup?.latest}
                  onClick={() => handleRestoreAutoBackup()}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-[#4E7428] bg-[#EBF2DE] text-[#1F4E23] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-4 h-4" />
                  Restaurar desde Nube
                </button>

                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => handleRestoreBackup(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => restoreInputRef.current?.click()}
                  className="min-h-[40px] px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-[#334155] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Subir Archivo JSON
                </button>
              </div>

              {/* Checkpoint history */}
              {autoBackup && autoBackup.history.length > 0 && (
                <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1.5">
                  <div className="text-[11px] font-bold text-[#1F4E23]">
                    Historial reciente de puntos de control en la nube:
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {autoBackup.history.map((cp) => (
                      <div
                        key={cp.fileName}
                        className="flex items-center justify-between gap-2 bg-[#FAFBF7] border border-[#E2E8F0] rounded px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="truncate">
                          <span className="font-semibold text-[#1E293B] tabular-nums">
                            {new Date(cp.updatedAt).toLocaleString('es-DO')}
                          </span>
                          <span className="text-[#64748B] ml-2">
                            ({cp.farmsCount} fincas, {cp.expensesCount} gastos)
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownloadAutoBackup(cp.fileName)}
                            className="text-[#1F4E23] hover:underline font-semibold cursor-pointer"
                          >
                            Descargar
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => handleRestoreAutoBackup(cp.fileName)}
                            className="text-[#4E7428] hover:underline font-semibold cursor-pointer"
                          >
                            Restaurar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom In-App Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FAFBF7] border border-[#C6D4B0] rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#1F4E23]">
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
                    : 'bg-[#1F4E23] hover:bg-[#2B632F]'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      <FarmLocationPickerModal
        isOpen={locationPickerOpen}
        farmName={farmForm.nombre || undefined}
        initialLat={farmForm.latitud}
        initialLng={farmForm.longitud}
        mapsApiKey={mapsApiKey}
        quotaExceeded={quotaExceeded}
        onClose={() => setLocationPickerOpen(false)}
        onConfirm={(lat, lng, label) => {
          setFarmForm((prev) => ({
            ...prev,
            latitud: lat,
            longitud: lng,
            direccion: prev.direccion || label || '',
          }));
          setLocationPickerOpen(false);
        }}
      />
    </div>
  );
};
