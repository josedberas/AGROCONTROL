import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  Crosshair,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { api } from '../utils/api';

interface FarmLocationPickerModalProps {
  isOpen: boolean;
  farmName?: string;
  initialLat?: number | null;
  initialLng?: number | null;
  mapsApiKey?: string;
  quotaExceeded?: boolean;
  onClose: () => void;
  onConfirm: (lat: number, lng: number, label?: string) => void;
}

const DR_RICE_ZONES: { label: string; region: string; lat: number; lng: number }[] = [
  { label: 'Las Gordas / Nagua', region: 'María Trinidad Sánchez', lat: 19.3833, lng: -69.85 },
  { label: 'Cotuí / La Vega', region: 'Sánchez Ramírez', lat: 19.0527, lng: -70.1494 },
  { label: 'Rincón / La Vega', region: 'La Vega', lat: 19.1667, lng: -70.4 },
  { label: 'Juma / Bonao', region: 'Monseñor Nouel', lat: 18.9167, lng: -70.3833 },
  { label: 'Mao / Valverde', region: 'Valverde', lat: 19.5519, lng: -71.0781 },
  { label: 'San Juan de la Maguana', region: 'San Juan', lat: 18.8059, lng: -71.2299 },
];

const DEFAULT_CENTER = { lat: 19.18, lng: -70.25 };

class MapErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export const FarmLocationPickerModal: React.FC<FarmLocationPickerModalProps> = ({
  isOpen,
  farmName,
  initialLat,
  initialLng,
  mapsApiKey,
  quotaExceeded = false,
  onClose,
  onConfirm,
}) => {
  const [lat, setLat] = useState<number>(
    typeof initialLat === 'number' && Number.isFinite(initialLat)
      ? initialLat
      : DEFAULT_CENTER.lat
  );
  const [lng, setLng] = useState<number>(
    typeof initialLng === 'number' && Number.isFinite(initialLng)
      ? initialLng
      : DEFAULT_CENTER.lng
  );
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    { name: string; region: string; country: string; latitud: number; longitud: number }[]
  >([]);
  const [selectedLabel, setSelectedLabel] = useState<string>('');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>(DEFAULT_CENTER);

  useEffect(() => {
    if (!isOpen) return;
    const validInitial =
      typeof initialLat === 'number' &&
      Number.isFinite(initialLat) &&
      typeof initialLng === 'number' &&
      Number.isFinite(initialLng);
    const startLat = validInitial ? (initialLat as number) : DEFAULT_CENTER.lat;
    const startLng = validInitial ? (initialLng as number) : DEFAULT_CENTER.lng;
    setLat(startLat);
    setLng(startLng);
    setMapCenter({ lat: startLat, lng: startLng });
    setSearchResults([]);
    setGpsStatus(null);
    setSelectedLabel('');
  }, [isOpen, initialLat, initialLng]);

  if (!isOpen) return null;

  const effectiveKey =
    (mapsApiKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const canRenderMap = Boolean(effectiveKey) && !quotaExceeded;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim()) return;
    setSearching(true);
    setGpsStatus(null);
    try {
      const res = await api.geocodeLocation(searchText.trim());
      setSearchResults(res.results || []);
      if (!res.results || res.results.length === 0) {
        setGpsStatus('No se encontraron coincidencias. Prueba otra localidad o elige una zona arrocera.');
      }
    } catch {
      setGpsStatus('No se pudo consultar el buscador de lugares en este momento.');
    } finally {
      setSearching(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Tu navegador no admite geolocalización GPS.');
      return;
    }
    setGpsStatus('Obteniendo ubicación GPS actual...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        setLat(nextLat);
        setLng(nextLng);
        setMapCenter({ lat: nextLat, lng: nextLng });
        setSelectedLabel('Ubicación GPS actual');
        setGpsStatus(null);
      },
      () => {
        setGpsStatus('No se obtuvo permiso GPS. Selecciona el punto en el mapa o ingresa coordenadas.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const mapFallbackPanel = (
    <div className="h-[260px] rounded-xl border border-dashed border-[#B8CCA0] bg-[#FAFBF7] flex flex-col items-center justify-center p-5 text-center space-y-2">
      <Compass className="w-8 h-8 text-[#4E7428]" />
      <p className="text-xs font-bold text-[#114C20]">
        {quotaExceeded
          ? 'Límite de cuota del mapa interactivo alcanzado'
          : 'Selector por coordenadas, buscador y zonas arroceras'}
      </p>
      <p className="text-[11px] text-[#475569] max-w-md">
        Puedes buscar el nombre del municipio arriba, usar el botón GPS o elegir una zona arrocera abajo para fijar exactamente la latitud y longitud del predictor climático.
      </p>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-[#C6D4B0] rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="bg-[#114C20] text-white px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-[#DCE6CA] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                Ubicar Finca en Mapa {farmName ? `· ${farmName}` : ''}
              </h3>
              <p className="text-[11px] text-[#DCE6CA] truncate">
                Haz clic en el mapa, busca la localidad o usa tu GPS para activar alertas de lluvia exactas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de mapa"
            className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          {/* Place Search & GPS Controls */}
          <div className="flex flex-col sm:flex-row gap-2">
            <form onSubmit={handleSearch} className="flex-1 flex gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Buscar ciudad o paraje (ej. Las Gordas, Nagua, Juma...)"
                  className="w-full h-9 pl-8 pr-2.5 border border-[#CBD5E1] rounded-lg bg-[#FAFBF7]"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="h-9 px-3.5 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </form>

            <button
              type="button"
              onClick={handleUseGps}
              className="h-9 px-3 rounded-lg border border-[#B8CCA0] bg-[#EBF2DE] hover:bg-[#DCE7C9] text-[#114C20] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
              Usar GPS actual
            </button>
          </div>

          {gpsStatus && (
            <div className="px-3 py-2 rounded-lg bg-[#F5F8F1] border border-[#DCE6D0] text-[11px] text-[#334155]">
              {gpsStatus}
            </div>
          )}

          {searchResults.length > 0 && (
            <div className="bg-[#FAFBF7] border border-[#DCE6D0] rounded-lg p-2 space-y-1 max-h-32 overflow-y-auto">
              <div className="text-[11px] font-bold text-[#114C20] px-1">
                Resultados encontrados (clic para ubicar):
              </div>
              {searchResults.map((r, idx) => (
                <button
                  key={`${r.name}-${idx}`}
                  type="button"
                  onClick={() => {
                    const nextLat = Number(r.latitud.toFixed(6));
                    const nextLng = Number(r.longitud.toFixed(6));
                    setLat(nextLat);
                    setLng(nextLng);
                    setMapCenter({ lat: nextLat, lng: nextLng });
                    setSelectedLabel([r.name, r.region].filter(Boolean).join(', '));
                    setSearchResults([]);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#EBF2DE] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-[#0F2417] truncate">
                    {r.name}
                    {r.region ? ` · ${r.region}` : ''}
                    {r.country ? `, ${r.country}` : ''}
                  </span>
                  <span className="text-[11px] text-[#475569] tabular-nums shrink-0">
                    {r.latitud.toFixed(4)}, {r.longitud.toFixed(4)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Quick Rice Zone Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#475569] mr-1">
              Zonas arroceras frecuentes:
            </span>
            {DR_RICE_ZONES.map((z) => (
              <button
                key={z.label}
                type="button"
                onClick={() => {
                  setLat(z.lat);
                  setLng(z.lng);
                  setMapCenter({ lat: z.lat, lng: z.lng });
                  setSelectedLabel(`${z.label}, ${z.region}`);
                }}
                className="px-2 py-1 rounded-md border border-[#CBD8B8] bg-[#FAFBF7] hover:bg-[#EBF2DE] text-[11px] font-medium text-[#114C20] cursor-pointer"
              >
                {z.label}
              </button>
            ))}
          </div>

          {/* Interactive Google Map */}
          {canRenderMap ? (
            <div className="h-[300px] rounded-xl overflow-hidden border border-[#C6D4B0] relative">
              <MapErrorBoundary fallback={mapFallbackPanel}>
                <APIProvider apiKey={effectiveKey}>
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    center={mapCenter}
                    defaultCenter={mapCenter}
                    defaultZoom={11}
                    gestureHandling="greedy"
                    onClick={(ev) => {
                      const latLng = ev.detail?.latLng;
                      if (!latLng) return;
                      const nextLat = Number(latLng.lat.toFixed(6));
                      const nextLng = Number(latLng.lng.toFixed(6));
                      setLat(nextLat);
                      setLng(nextLng);
                      setMapCenter({ lat: nextLat, lng: nextLng });
                    }}
                  >
                    <AdvancedMarker position={{ lat, lng }}>
                      <Pin
                        background="#114C20"
                        borderColor="#FFFFFF"
                        glyphColor="#DCE6CA"
                      />
                    </AdvancedMarker>
                  </GoogleMap>
                </APIProvider>
              </MapErrorBoundary>
            </div>
          ) : (
            mapFallbackPanel
          )}

          {/* Manual Decimal Lat/Lng Confirmation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#FAFBF7] border border-[#DCE6D0] rounded-xl p-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Latitud (Norte + / Sur -)
              </label>
              <input
                type="number"
                step="0.000001"
                value={lat}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    setLat(v);
                    setMapCenter({ lat: v, lng });
                  }
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Longitud (Oeste - / Este +)
              </label>
              <input
                type="number"
                step="0.000001"
                value={lng}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    setLng(v);
                    setMapCenter({ lat, lng: v });
                  }
                }}
                className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="px-4 py-3 bg-[#FAFBF7] border-t border-[#DCE6D0] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#475569] tabular-nums">
            Coordenadas seleccionadas: <strong>{lat.toFixed(5)}, {lng.toFixed(5)}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => onConfirm(lat, lng, selectedLabel || undefined)}
              className="min-h-[38px] px-4 rounded-lg bg-[#114C20] hover:bg-[#19662D] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              Confirmar Ubicación de la Finca
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
