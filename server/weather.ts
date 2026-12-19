import crypto from 'node:crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { systemMeta, weatherAlertSettings, weatherNotifications } from '../src/db/schema.ts';

export type WeatherAlertType = 'raining_now' | 'high_rain_today' | 'advance_2_days';
export type WeatherAlertSeverity = 'critical' | 'warning' | 'info';

export interface WeatherHourlyPoint {
  timeIso: string;
  hourLabel: string;
  dayLabel: string;
  hoursAhead: number;
  temperatureC: number;
  rainProbabilityPct: number;
  precipitationMm: number;
  windKmh: number;
  humidityPct: number;
  conditionLabel: string;
  isRaining: boolean;
}

export interface WeatherDailyPoint {
  dateIso: string;
  dayLabel: string;
  shortDateLabel: string;
  daysAhead: number;
  tempMinC: number;
  tempMaxC: number;
  rainProbabilityMaxPct: number;
  precipitationSumMm: number;
  windMaxKmh: number;
  conditionLabel: string;
  willRain: boolean;
}

export interface FarmWeatherReport {
  farmId: string;
  farmName: string;
  latitud: number;
  longitud: number;
  source: 'google_weather' | 'open_meteo';
  timeZone: string;
  updatedAt: string;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    humidityPct: number;
    windKmh: number;
    cloudCoverPct: number;
    precipitationMm: number;
    rainProbabilityPct: number;
    conditionLabel: string;
    isDaytime: boolean;
    isRainingNow: boolean;
  };
  alerts: {
    isRainingNow: boolean;
    hasHighRainToday: boolean;
    peakTodayProbPct: number;
    todayRainMm: number;
    hasAdvance2DayAlert: boolean;
    day2DateIso: string | null;
    day2Label: string | null;
    day2ProbPct: number;
    day2RainMm: number;
    tomorrowProbPct: number;
    tomorrowRainMm: number;
    overallRisk: 'lloviendo' | 'alto' | 'precaucion_48h' | 'estable';
  };
  agronomicRecommendations: string[];
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  quotaExceeded?: boolean;
}

export interface WeatherAlertSettings {
  highRainProbThreshold: number;
  advanceDays: number;
  whatsappPhone: string;
  emailRecipient: string;
  browserNotificationsEnabled: boolean;
  updatedAt: string;
}

export interface WeatherAlertMessage {
  id: string;
  fincaId: string;
  fincaNombre: string;
  alertType: WeatherAlertType;
  severity: WeatherAlertSeverity;
  title: string;
  message: string;
  targetDate: string;
  rainProbability: number;
  precipitationMm: number;
  latitud: number | null;
  longitud: number | null;
  isRead: boolean;
  isTest?: boolean;
  createdAt: string;
}

export function getMapsServerApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
}

export function isValidCoordinates(lat: unknown, lng: unknown): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  const la = Number(lat);
  const lo = Number(lng);
  return (
    Number.isFinite(la) &&
    Number.isFinite(lo) &&
    la >= -90 &&
    la <= 90 &&
    lo >= -180 &&
    lo <= 180
  );
}

const weatherCache = new Map<
  string,
  { expiresAt: number; payload: Omit<FarmWeatherReport, 'farmId' | 'farmName' | 'alerts' | 'agronomicRecommendations'> }
>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function translateGoogleConditionType(type: string, fallbackText?: string): { label: string; isRain: boolean } {
  const t = String(type || '').toUpperCase();
  if (t.includes('THUNDER') || t.includes('STORM')) {
    return { label: 'Tormenta eléctrica', isRain: true };
  }
  if (t.includes('HEAVY_RAIN')) {
    return { label: 'Lluvia intensa', isRain: true };
  }
  if (t.includes('LIGHT_RAIN') || t.includes('DRIZZLE')) {
    return { label: 'Lluvia ligera / llovizna', isRain: true };
  }
  if (t.includes('SHOWER') || t.includes('RAIN')) {
    return { label: 'Lluvia / chubascos', isRain: true };
  }
  if (t === 'CLEAR' || t === 'SUNNY') {
    return { label: 'Despejado', isRain: false };
  }
  if (t === 'MOSTLY_CLEAR' || t === 'PARTLY_CLOUDY') {
    return { label: 'Parcialmente nublado', isRain: false };
  }
  if (t === 'MOSTLY_CLOUDY' || t === 'CLOUDY' || t === 'OVERCAST') {
    return { label: 'Nublado', isRain: false };
  }
  if (t.includes('FOG') || t.includes('MIST')) {
    return { label: 'Neblina', isRain: false };
  }
  return { label: fallbackText || 'Condición estable', isRain: false };
}

function translateWmoCode(code: number): { label: string; isRain: boolean } {
  if (code === 0) return { label: 'Despejado', isRain: false };
  if (code === 1) return { label: 'Mayormente despejado', isRain: false };
  if (code === 2) return { label: 'Parcialmente nublado', isRain: false };
  if (code === 3) return { label: 'Nublado', isRain: false };
  if (code === 45 || code === 48) return { label: 'Neblina húmeda', isRain: false };
  if (code >= 51 && code <= 57) return { label: 'Llovizna', isRain: true };
  if (code === 61 || code === 80) return { label: 'Lluvia ligera', isRain: true };
  if (code === 63 || code === 81) return { label: 'Lluvia moderada', isRain: true };
  if (code === 65 || code === 82) return { label: 'Lluvia fuerte', isRain: true };
  if (code >= 95) return { label: 'Tormenta con lluvia', isRain: true };
  return { label: 'Nubosidad variable', isRain: false };
}

function formatDayLabelEs(dateIso: string, daysAhead: number): { dayLabel: string; shortDateLabel: string } {
  const parts = dateIso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0));
  const weekday = dt.toLocaleDateString('es-DO', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
  const shortDateLabel = dt.toLocaleDateString('es-DO', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
  if (daysAhead === 0) return { dayLabel: 'Hoy', shortDateLabel };
  if (daysAhead === 1) return { dayLabel: 'Mañana', shortDateLabel };
  if (daysAhead === 2) return { dayLabel: 'En 2 días', shortDateLabel };
  return { dayLabel: weekday.charAt(0).toUpperCase() + weekday.slice(1), shortDateLabel };
}

async function fetchGoogleWeatherRaw(lat: number, lng: number, apiKey: string) {
  const headers = {
    'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
  };

  const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
  currentUrl.searchParams.set('key', apiKey);
  currentUrl.searchParams.set('location.latitude', String(lat));
  currentUrl.searchParams.set('location.longitude', String(lng));

  const dailyUrl = new URL('https://weather.googleapis.com/v1/forecast/days:lookup');
  dailyUrl.searchParams.set('key', apiKey);
  dailyUrl.searchParams.set('location.latitude', String(lat));
  dailyUrl.searchParams.set('location.longitude', String(lng));
  dailyUrl.searchParams.set('days', '7');
  dailyUrl.searchParams.set('pageSize', '7');

  const hourlyUrl = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup');
  hourlyUrl.searchParams.set('key', apiKey);
  hourlyUrl.searchParams.set('location.latitude', String(lat));
  hourlyUrl.searchParams.set('location.longitude', String(lng));
  hourlyUrl.searchParams.set('hours', '72');
  hourlyUrl.searchParams.set('pageSize', '24');

  const [currRes, dayRes, hrRes1] = await Promise.all([
    fetch(currentUrl.toString(), { headers }),
    fetch(dailyUrl.toString(), { headers }),
    fetch(hourlyUrl.toString(), { headers }),
  ]);

  if (currRes.status === 429 || dayRes.status === 429 || hrRes1.status === 429) {
    const err: any = new Error('GOOGLE_WEATHER_QUOTA_EXCEEDED');
    err.quotaExceeded = true;
    throw err;
  }

  if (!currRes.ok || !dayRes.ok || !hrRes1.ok) {
    throw new Error(`Google Weather HTTP ${currRes.status}/${dayRes.status}/${hrRes1.status}`);
  }

  const currJson: any = await currRes.json();
  const dayJson: any = await dayRes.json();
  const hrJson1: any = await hrRes1.json();

  if (
    currJson?.error?.status === 'RESOURCE_EXHAUSTED' ||
    dayJson?.error?.status === 'RESOURCE_EXHAUSTED'
  ) {
    const err: any = new Error('GOOGLE_WEATHER_QUOTA_EXCEEDED');
    err.quotaExceeded = true;
    throw err;
  }

  const allHours: any[] = [...(hrJson1.forecastHours || [])];
  let pageToken: string | null = hrJson1.nextPageToken || null;
  let guard = 0;
  while (pageToken && allHours.length < 72 && guard < 3) {
    guard++;
    const nextUrl = new URL(hourlyUrl.toString());
    nextUrl.searchParams.set('pageToken', pageToken);
    const nextRes = await fetch(nextUrl.toString(), { headers });
    if (!nextRes.ok) break;
    const nextJson: any = await nextRes.json();
    if (Array.isArray(nextJson.forecastHours)) {
      allHours.push(...nextJson.forecastHours);
    }
    pageToken = nextJson.nextPageToken || null;
  }

  const timeZone = currJson.timeZone?.id || dayJson.timeZone?.id || 'America/Santo_Domingo';
  const currCond = translateGoogleConditionType(
    currJson.weatherCondition?.type || '',
    currJson.weatherCondition?.description?.text
  );
  const currPrecip = Number(currJson.precipitation?.qpf?.quantity || 0);
  const currProb = Number(currJson.precipitation?.probability?.percent || 0);
  const isRainingNow = currPrecip > 0.1 || currCond.isRain;

  const hourly: WeatherHourlyPoint[] = allHours.slice(0, 72).map((h, idx) => {
    const dt = h.displayDateTime || {};
    const y = dt.year || new Date().getUTCFullYear();
    const m = String(dt.month || 1).padStart(2, '0');
    const d = String(dt.day || 1).padStart(2, '0');
    const hh = String(dt.hours ?? 0).padStart(2, '0');
    const dateIso = `${y}-${m}-${d}`;
    const cond = translateGoogleConditionType(
      h.weatherCondition?.type || '',
      h.weatherCondition?.description?.text
    );
    const mm = Number(h.precipitation?.qpf?.quantity || 0);
    const prob = Number(h.precipitation?.probability?.percent || 0);
    return {
      timeIso: h.interval?.startTime || `${dateIso}T${hh}:00:00`,
      hourLabel: `${hh}:00`,
      dayLabel: `${d}/${m}`,
      hoursAhead: idx,
      temperatureC: Number(h.temperature?.degrees ?? 27),
      rainProbabilityPct: prob,
      precipitationMm: mm,
      windKmh: Number(h.wind?.speed?.value ?? 0),
      humidityPct: Number(h.relativeHumidity ?? 75),
      conditionLabel: cond.label,
      isRaining: mm >= 0.15 || cond.isRain,
    };
  });

  const dailyList: any[] = dayJson.forecastDays || [];
  const daily: WeatherDailyPoint[] = dailyList.slice(0, 7).map((dItem, idx) => {
    const dd = dItem.displayDate || {};
    const dateIso = dd.year
      ? `${dd.year}-${String(dd.month).padStart(2, '0')}-${String(dd.day).padStart(2, '0')}`
      : new Date(Date.now() + idx * 86400000).toISOString().slice(0, 10);
    const { dayLabel, shortDateLabel } = formatDayLabelEs(dateIso, idx);
    const dayProb = Number(dItem.daytimeForecast?.precipitation?.probability?.percent || 0);
    const nightProb = Number(dItem.nighttimeForecast?.precipitation?.probability?.percent || 0);
    const maxProb = Math.max(dayProb, nightProb);
    const dayMm = Number(dItem.daytimeForecast?.precipitation?.qpf?.quantity || 0);
    const nightMm = Number(dItem.nighttimeForecast?.precipitation?.qpf?.quantity || 0);
    const sumMm = Number((dayMm + nightMm).toFixed(1));
    const cond = translateGoogleConditionType(
      dItem.daytimeForecast?.weatherCondition?.type || '',
      dItem.daytimeForecast?.weatherCondition?.description?.text
    );
    return {
      dateIso,
      dayLabel,
      shortDateLabel,
      daysAhead: idx,
      tempMinC: Number(dItem.minTemperature?.degrees ?? 22),
      tempMaxC: Number(dItem.maxTemperature?.degrees ?? 31),
      rainProbabilityMaxPct: maxProb,
      precipitationSumMm: sumMm,
      windMaxKmh: Number(dItem.daytimeForecast?.wind?.speed?.value ?? 10),
      conditionLabel: cond.label,
      willRain: maxProb >= 55 || sumMm >= 1 || cond.isRain,
    };
  });

  return {
    latitud: lat,
    longitud: lng,
    source: 'google_weather' as const,
    timeZone,
    updatedAt: new Date().toISOString(),
    current: {
      temperatureC: Number(currJson.temperature?.degrees ?? 27),
      feelsLikeC: Number(currJson.feelsLikeTemperature?.degrees ?? 28),
      humidityPct: Number(currJson.relativeHumidity ?? 75),
      windKmh: Number(currJson.wind?.speed?.value ?? 10),
      cloudCoverPct: Number(currJson.cloudCover ?? 35),
      precipitationMm: currPrecip,
      rainProbabilityPct: currProb,
      conditionLabel: currCond.label,
      isDaytime: Boolean(currJson.isDaytime ?? true),
      isRainingNow,
    },
    hourly,
    daily,
  };
}

async function fetchOpenMeteoRaw(lat: number, lng: number) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(lat));
  url.searchParams.set('longitude', String(lng));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,weather_code,cloud_cover,wind_speed_10m'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,rain,weather_code,wind_speed_10m'
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max'
  );
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('forecast_days', '7');

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }
  const data: any = await res.json();

  const curr = data.current || {};
  const currCode = Number(curr.weather_code ?? 0);
  const currCond = translateWmoCode(currCode);
  const currPrecip = Number(curr.precipitation ?? curr.rain ?? 0);
  const isRainingNow = currPrecip >= 0.1 || currCond.isRain;

  const hTimes: string[] = data.hourly?.time || [];
  const hTemp: number[] = data.hourly?.temperature_2m || [];
  const hHum: number[] = data.hourly?.relative_humidity_2m || [];
  const hProb: number[] = data.hourly?.precipitation_probability || [];
  const hPrec: number[] = data.hourly?.precipitation || [];
  const hWind: number[] = data.hourly?.wind_speed_10m || [];
  const hCode: number[] = data.hourly?.weather_code || [];

  // Start hourly series from current local hour
  const currIsoHour = String(curr.time || '').slice(0, 13);
  let startIdx = hTimes.findIndex((t) => t.slice(0, 13) >= currIsoHour);
  if (startIdx < 0) startIdx = 0;

  const hourly: WeatherHourlyPoint[] = [];
  for (let i = startIdx; i < Math.min(hTimes.length, startIdx + 72); i++) {
    const tStr = hTimes[i];
    const cond = translateWmoCode(Number(hCode[i] ?? 0));
    const mm = Number(hPrec[i] ?? 0);
    const prob = Number(hProb[i] ?? 0);
    const datePart = tStr.slice(0, 10);
    const hourPart = tStr.slice(11, 16) || '00:00';
    const [, m, d] = datePart.split('-');
    hourly.push({
      timeIso: tStr,
      hourLabel: hourPart,
      dayLabel: `${d}/${m}`,
      hoursAhead: hourly.length,
      temperatureC: Number(hTemp[i] ?? 27),
      rainProbabilityPct: prob,
      precipitationMm: Number(mm.toFixed(1)),
      windKmh: Number(hWind[i] ?? 0),
      humidityPct: Number(hHum[i] ?? 75),
      conditionLabel: cond.label,
      isRaining: mm >= 0.15 || cond.isRain,
    });
  }

  const dTimes: string[] = data.daily?.time || [];
  const dCode: number[] = data.daily?.weather_code || [];
  const dMax: number[] = data.daily?.temperature_2m_max || [];
  const dMin: number[] = data.daily?.temperature_2m_min || [];
  const dSum: number[] = data.daily?.precipitation_sum || [];
  const dProb: number[] = data.daily?.precipitation_probability_max || [];
  const dWind: number[] = data.daily?.wind_speed_10m_max || [];

  const daily: WeatherDailyPoint[] = dTimes.slice(0, 7).map((dateIso, idx) => {
    const cond = translateWmoCode(Number(dCode[idx] ?? 0));
    const maxProb = Number(dProb[idx] ?? 0);
    const sumMm = Number(Number(dSum[idx] ?? 0).toFixed(1));
    const { dayLabel, shortDateLabel } = formatDayLabelEs(dateIso, idx);
    return {
      dateIso,
      dayLabel,
      shortDateLabel,
      daysAhead: idx,
      tempMinC: Number(dMin[idx] ?? 21),
      tempMaxC: Number(dMax[idx] ?? 31),
      rainProbabilityMaxPct: maxProb,
      precipitationSumMm: sumMm,
      windMaxKmh: Number(dWind[idx] ?? 10),
      conditionLabel: cond.label,
      willRain: maxProb >= 55 || sumMm >= 1 || cond.isRain,
    };
  });

  const currentHourProb = hourly[0]?.rainProbabilityPct ?? daily[0]?.rainProbabilityMaxPct ?? 0;

  return {
    latitud: lat,
    longitud: lng,
    source: 'open_meteo' as const,
    timeZone: String(data.timezone || 'America/Santo_Domingo'),
    updatedAt: new Date().toISOString(),
    current: {
      temperatureC: Number(curr.temperature_2m ?? 27),
      feelsLikeC: Number(curr.apparent_temperature ?? curr.temperature_2m ?? 28),
      humidityPct: Number(curr.relative_humidity_2m ?? 75),
      windKmh: Number(curr.wind_speed_10m ?? 10),
      cloudCoverPct: Number(curr.cloud_cover ?? 35),
      precipitationMm: Number(currPrecip.toFixed(1)),
      rainProbabilityPct: currentHourProb,
      conditionLabel: currCond.label,
      isDaytime: Boolean(curr.is_day ?? 1),
      isRainingNow,
    },
    hourly,
    daily,
  };
}

export async function getWeatherAlertSettings(): Promise<WeatherAlertSettings> {
  try {
    const rows = await db
      .select()
      .from(weatherAlertSettings)
      .where(eq(weatherAlertSettings.id, 'default'))
      .limit(1);

    if (rows.length === 0) {
      const now = new Date().toISOString();
      const inserted = await db
        .insert(weatherAlertSettings)
        .values({
          id: 'default',
          highRainProbThreshold: 65,
          advanceDays: 2,
          whatsappPhone: '',
          emailRecipient: '',
          browserNotificationsEnabled: true,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();
      const row = inserted[0];
      if (!row) {
        return {
          highRainProbThreshold: 65,
          advanceDays: 2,
          whatsappPhone: '',
          emailRecipient: '',
          browserNotificationsEnabled: true,
          updatedAt: now,
        };
      }
      return {
        highRainProbThreshold: Number(row.highRainProbThreshold) || 65,
        advanceDays: Number(row.advanceDays) || 2,
        whatsappPhone: row.whatsappPhone || '',
        emailRecipient: row.emailRecipient || '',
        browserNotificationsEnabled: Boolean(row.browserNotificationsEnabled),
        updatedAt: row.updatedAt || now,
      };
    }

    const row = rows[0];
    return {
      highRainProbThreshold: Number(row.highRainProbThreshold) || 65,
      advanceDays: Number(row.advanceDays) || 2,
      whatsappPhone: row.whatsappPhone || '',
      emailRecipient: row.emailRecipient || '',
      browserNotificationsEnabled: Boolean(row.browserNotificationsEnabled),
      updatedAt: row.updatedAt || new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database query failed (getWeatherAlertSettings):', error);
    return {
      highRainProbThreshold: 65,
      advanceDays: 2,
      whatsappPhone: '',
      emailRecipient: '',
      browserNotificationsEnabled: true,
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function updateWeatherAlertSettings(input: {
  highRainProbThreshold?: unknown;
  advanceDays?: unknown;
  whatsappPhone?: unknown;
  emailRecipient?: unknown;
  browserNotificationsEnabled?: unknown;
}): Promise<WeatherAlertSettings> {
  const existing = await getWeatherAlertSettings();
  const thresholdRaw =
    input.highRainProbThreshold !== undefined
      ? Number(input.highRainProbThreshold)
      : existing.highRainProbThreshold;
  const threshold = Math.max(
    30,
    Math.min(95, Number.isFinite(thresholdRaw) ? Math.round(thresholdRaw) : 65)
  );
  const advanceRaw =
    input.advanceDays !== undefined ? Number(input.advanceDays) : existing.advanceDays;
  const advanceDays = Math.max(
    1,
    Math.min(5, Number.isFinite(advanceRaw) ? Math.round(advanceRaw) : 2)
  );
  const whatsappPhone =
    input.whatsappPhone !== undefined
      ? String(input.whatsappPhone).trim().slice(0, 40)
      : existing.whatsappPhone;
  const emailRecipient =
    input.emailRecipient !== undefined
      ? String(input.emailRecipient).trim().slice(0, 120)
      : existing.emailRecipient;
  const browserNotificationsEnabled =
    input.browserNotificationsEnabled !== undefined
      ? Boolean(input.browserNotificationsEnabled)
      : existing.browserNotificationsEnabled;
  const updatedAt = new Date().toISOString();

  try {
    await db
      .insert(weatherAlertSettings)
      .values({
        id: 'default',
        highRainProbThreshold: threshold,
        advanceDays,
        whatsappPhone,
        emailRecipient,
        browserNotificationsEnabled,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: weatherAlertSettings.id,
        set: {
          highRainProbThreshold: threshold,
          advanceDays,
          whatsappPhone,
          emailRecipient,
          browserNotificationsEnabled,
          updatedAt,
        },
      });
    return await getWeatherAlertSettings();
  } catch (error) {
    console.error('Database update failed (updateWeatherAlertSettings):', error);
    throw new Error('Error al guardar la configuración de alertas climáticas.', {
      cause: error,
    });
  }
}

export async function listWeatherNotifications(
  allowedFarmIds?: Set<string>
): Promise<WeatherAlertMessage[]> {
  try {
    const rows = await db
      .select()
      .from(weatherNotifications)
      .orderBy(desc(weatherNotifications.createdAt))
      .limit(80);

    return rows
      .filter((r) => !allowedFarmIds || allowedFarmIds.has(r.fincaId))
      .map((r) => ({
        id: r.id,
        fincaId: r.fincaId,
        fincaNombre: r.fincaNombre,
        alertType: r.alertType as WeatherAlertType,
        severity: r.severity as WeatherAlertSeverity,
        title: r.title,
        message: r.message,
        targetDate: r.targetDate,
        rainProbability: Number(r.rainProbability) || 0,
        precipitationMm: Number(r.precipitationMm) || 0,
        latitud: r.latitud !== null && r.latitud !== undefined ? Number(r.latitud) : null,
        longitud: r.longitud !== null && r.longitud !== undefined ? Number(r.longitud) : null,
        isRead: Boolean(r.isRead),
        isTest: Boolean(r.isTest),
        createdAt: r.createdAt,
      }));
  } catch (error) {
    console.error('Database query failed (listWeatherNotifications):', error);
    throw new Error('Error al consultar notificaciones climáticas.', { cause: error });
  }
}

export async function getWeatherNotificationById(
  id: string
): Promise<{ id: string; fincaId: string } | null> {
  try {
    const rows = await db
      .select({ id: weatherNotifications.id, fincaId: weatherNotifications.fincaId })
      .from(weatherNotifications)
      .where(eq(weatherNotifications.id, id))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed (getWeatherNotificationById):', error);
    throw new Error('Error al consultar la notificación.', { cause: error });
  }
}

export async function markWeatherNotificationsReadById(id: string): Promise<void> {
  try {
    await db
      .update(weatherNotifications)
      .set({ isRead: true })
      .where(eq(weatherNotifications.id, id));
  } catch (error) {
    console.error('Database update failed (markWeatherNotificationsReadById):', error);
    throw new Error('Error al marcar notificación como leída.', { cause: error });
  }
}

export async function markWeatherNotificationsReadByFarms(
  farmIds: string[]
): Promise<void> {
  if (farmIds.length === 0) return;
  try {
    await db
      .update(weatherNotifications)
      .set({ isRead: true })
      .where(inArray(weatherNotifications.fincaId, farmIds));
  } catch (error) {
    console.error('Database update failed (markWeatherNotificationsReadByFarms):', error);
    throw new Error('Error al marcar notificaciones como leídas.', { cause: error });
  }
}

const DISMISSED_WEATHER_KEYS_META = 'dismissed_weather_dedup_keys';
let dismissedWeatherKeysCache: string[] | null = null;

async function getDismissedWeatherDedupKeys(): Promise<string[]> {
  if (dismissedWeatherKeysCache) return dismissedWeatherKeysCache;
  try {
    const rows = await db
      .select({ value: systemMeta.value })
      .from(systemMeta)
      .where(eq(systemMeta.key, DISMISSED_WEATHER_KEYS_META))
      .limit(1);
    const parsed = rows[0]?.value ? JSON.parse(rows[0].value) : [];
    dismissedWeatherKeysCache = Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
    return dismissedWeatherKeysCache;
  } catch {
    dismissedWeatherKeysCache = [];
    return [];
  }
}

async function recordDismissedWeatherDedupKey(dedupKey: string | null | undefined): Promise<void> {
  if (!dedupKey) return;
  const current = await getDismissedWeatherDedupKeys();
  const next = Array.from(new Set([...current.filter((k) => k !== dedupKey), dedupKey])).slice(-500);
  dismissedWeatherKeysCache = next;
  try {
    await db
      .insert(systemMeta)
      .values({ key: DISMISSED_WEATHER_KEYS_META, value: JSON.stringify(next) })
      .onConflictDoUpdate({
        target: systemMeta.key,
        set: { value: JSON.stringify(next) },
      });
  } catch (error) {
    console.error('Failed saving dismissed weather dedupKey:', error);
  }
}

export async function getWeatherNotificationFullById(id: string) {
  try {
    const rows = await db
      .select()
      .from(weatherNotifications)
      .where(eq(weatherNotifications.id, id))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database query failed (getWeatherNotificationFullById):', error);
    throw new Error('Error al consultar la notificación.', { cause: error });
  }
}

export async function restoreWeatherNotificationFromSnapshot(
  snapshot: typeof weatherNotifications.$inferInsert
): Promise<void> {
  try {
    if (snapshot.dedupKey) {
      const current = await getDismissedWeatherDedupKeys();
      const next = current.filter((k) => k !== snapshot.dedupKey);
      dismissedWeatherKeysCache = next;
      await db
        .insert(systemMeta)
        .values({ key: DISMISSED_WEATHER_KEYS_META, value: JSON.stringify(next) })
        .onConflictDoUpdate({
          target: systemMeta.key,
          set: { value: JSON.stringify(next) },
        });
    }

    await db
      .insert(weatherNotifications)
      .values({
        id: String(snapshot.id),
        fincaId: String(snapshot.fincaId),
        fincaNombre: String(snapshot.fincaNombre || 'Finca'),
        alertType: String(snapshot.alertType || 'high_rain_today'),
        severity: String(snapshot.severity || 'warning'),
        title: String(snapshot.title || 'Alerta climática'),
        message: String(snapshot.message || ''),
        targetDate: String(snapshot.targetDate || new Date().toISOString().slice(0, 10)),
        rainProbability: Number(snapshot.rainProbability) || 0,
        precipitationMm: Number(snapshot.precipitationMm) || 0,
        latitud:
          snapshot.latitud !== null && snapshot.latitud !== undefined
            ? Number(snapshot.latitud)
            : null,
        longitud:
          snapshot.longitud !== null && snapshot.longitud !== undefined
            ? Number(snapshot.longitud)
            : null,
        dedupKey: snapshot.dedupKey ? String(snapshot.dedupKey) : null,
        isRead: Boolean(snapshot.isRead),
        isTest: Boolean(snapshot.isTest),
        createdAt: String(snapshot.createdAt || new Date().toISOString()),
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Database restore failed (restoreWeatherNotificationFromSnapshot):', error);
    throw new Error('Error al restaurar la notificación climática.', { cause: error });
  }
}

export async function deleteWeatherNotificationById(id: string): Promise<boolean> {
  try {
    const existing = await db
      .select({ id: weatherNotifications.id, dedupKey: weatherNotifications.dedupKey })
      .from(weatherNotifications)
      .where(eq(weatherNotifications.id, id))
      .limit(1);
    if (!existing[0]) return false;

    if (existing[0].dedupKey) {
      await recordDismissedWeatherDedupKey(existing[0].dedupKey);
    }

    await db.delete(weatherNotifications).where(eq(weatherNotifications.id, id));
    return true;
  } catch (error) {
    console.error('Database delete failed (deleteWeatherNotificationById):', error);
    throw new Error('Error al eliminar la notificación climática.', { cause: error });
  }
}

function buildAgronomicRecommendations(
  etapaActual: string,
  isRainingNow: boolean,
  hasHighRainToday: boolean,
  hasAdvance2DayAlert: boolean,
  day2Label: string | null,
  day2ProbPct: number
): string[] {
  const recs: string[] = [];
  const etapaLower = String(etapaActual || '').toLowerCase();

  if (isRainingNow) {
    recs.push(
      'Lloviendo actualmente en la finca: suspende fumigaciones foliares, herbicidas y aplicaciones con dron para evitar lavado del producto.'
    );
    recs.push(
      'Revisa las compuertas y desagües de las melgas para controlar la lámina de agua y evitar arrastre de fertilizantes.'
    );
  } else if (hasHighRainToday) {
    recs.push(
      'Probabilidad alta de lluvia hoy: prioriza labores secas temprano y evita aplicar urea o agroquímicos sin ventana mínima de 4 horas secas.'
    );
    recs.push(
      'Apaga bombas de riego si la precipitación esperada supera 8 mm para ahorrar combustible (gasoil).'
    );
  }

  if (hasAdvance2DayAlert) {
    recs.push(
      `Alerta anticipada (2 días antes · ${day2Label || '48h'} · ${Math.round(day2ProbPct)}% prob.): adelanta fumigaciones pendientes y asegúrate de cosechar lotes maduros antes de las lluvias.`
    );
  }

  if (etapaLower.includes('cosech') || etapaLower.includes('madur') || etapaLower.includes('3ra')) {
    if (isRainingNow || hasHighRainToday || hasAdvance2DayAlert) {
      recs.push(
        'Por etapa cercana a cosecha: coordina con la combinada y el transporte para evitar acame del arroz o atascamiento en el terreno.'
      );
    }
  }

  if (recs.length === 0) {
    recs.push(
      'Ventana climática favorable para aplicaciones agrícolas, fertilización y labores de campo programadas.'
    );
  }

  return recs;
}

async function insertNotificationIfNew(payload: {
  fincaId: string;
  fincaNombre: string;
  alertType: WeatherAlertType;
  severity: WeatherAlertSeverity;
  title: string;
  message: string;
  targetDate: string;
  rainProbability: number;
  precipitationMm: number;
  latitud: number | null;
  longitud: number | null;
  dedupKey: string;
  isTest?: boolean;
}): Promise<WeatherAlertMessage | null> {
  const dismissedKeys = await getDismissedWeatherDedupKeys();
  if (payload.dedupKey && dismissedKeys.includes(payload.dedupKey)) {
    return null;
  }

  const id = `wnotif-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  try {
    const inserted = await db
      .insert(weatherNotifications)
      .values({
        id,
        fincaId: payload.fincaId,
        fincaNombre: payload.fincaNombre,
        alertType: payload.alertType,
        severity: payload.severity,
        title: payload.title,
        message: payload.message,
        targetDate: payload.targetDate,
        rainProbability: payload.rainProbability,
        precipitationMm: payload.precipitationMm,
        latitud: payload.latitud,
        longitud: payload.longitud,
        dedupKey: payload.dedupKey,
        isRead: false,
        isTest: Boolean(payload.isTest),
        createdAt: now,
      })
      .onConflictDoNothing({ target: weatherNotifications.dedupKey })
      .returning();

    if (inserted.length === 0) return null;

    return {
      id,
      fincaId: payload.fincaId,
      fincaNombre: payload.fincaNombre,
      alertType: payload.alertType,
      severity: payload.severity,
      title: payload.title,
      message: payload.message,
      targetDate: payload.targetDate,
      rainProbability: payload.rainProbability,
      precipitationMm: payload.precipitationMm,
      latitud: payload.latitud,
      longitud: payload.longitud,
      isRead: false,
      isTest: Boolean(payload.isTest),
      createdAt: now,
    };
  } catch (error) {
    console.error('Database insert failed (insertNotificationIfNew):', error);
    return null;
  }
}

export async function getFarmWeatherAndEvaluateAlerts(
  farm: {
    id: string;
    nombre: string;
    etapaActual?: string;
    latitud: number;
    longitud: number;
  },
  options?: { forceRefresh?: boolean; persistAlerts?: boolean }
): Promise<{ report: FarmWeatherReport; newNotifications: WeatherAlertMessage[] }> {
  const lat = Number(farm.latitud);
  const lng = Number(farm.longitud);
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;

  let baseData = !options?.forceRefresh ? weatherCache.get(cacheKey) : undefined;
  let quotaExceeded = false;

  if (!baseData || baseData.expiresAt <= Date.now()) {
    const apiKey = getMapsServerApiKey();
    let fetched: Omit<
      FarmWeatherReport,
      'farmId' | 'farmName' | 'alerts' | 'agronomicRecommendations'
    > | null = null;

    if (apiKey) {
      try {
        fetched = await fetchGoogleWeatherRaw(lat, lng, apiKey);
      } catch (err: any) {
        if (err?.quotaExceeded) {
          quotaExceeded = true;
        }
      }
    }

    if (!fetched) {
      fetched = await fetchOpenMeteoRaw(lat, lng);
      if (quotaExceeded) {
        fetched.quotaExceeded = true;
      }
    }

    baseData = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload: fetched,
    };
    weatherCache.set(cacheKey, baseData);
  }

  const raw = baseData.payload;
  const settings = await getWeatherAlertSettings();
  const threshold = Math.max(30, Math.min(95, settings.highRainProbThreshold || 65));

  const todayHourly = raw.hourly.slice(0, 24);
  const peakTodayProbPct = Math.max(
    raw.current.rainProbabilityPct,
    raw.daily[0]?.rainProbabilityMaxPct ?? 0,
    ...todayHourly.map((h) => h.rainProbabilityPct)
  );
  const todayRainMm = Math.max(
    raw.daily[0]?.precipitationSumMm ?? 0,
    Number(todayHourly.reduce((s, h) => s + h.precipitationMm, 0).toFixed(1))
  );

  const day1 = raw.daily[1];
  const day2 = raw.daily[2]; // Exactamente +2 días (pasado mañana)
  const day2ProbPct = day2?.rainProbabilityMaxPct ?? 0;
  const day2RainMm = day2?.precipitationSumMm ?? 0;
  const tomorrowProbPct = day1?.rainProbabilityMaxPct ?? 0;
  const tomorrowRainMm = day1?.precipitationSumMm ?? 0;

  const isRainingNow = raw.current.isRainingNow;
  const hasHighRainToday = peakTodayProbPct >= threshold || todayRainMm >= 5;
  const hasAdvance2DayAlert = day2ProbPct >= threshold || day2RainMm >= 4;

  const overallRisk: FarmWeatherReport['alerts']['overallRisk'] = isRainingNow
    ? 'lloviendo'
    : hasHighRainToday
    ? 'alto'
    : hasAdvance2DayAlert
    ? 'precaucion_48h'
    : 'estable';

  const report: FarmWeatherReport = {
    ...raw,
    farmId: farm.id,
    farmName: farm.nombre,
    alerts: {
      isRainingNow,
      hasHighRainToday,
      peakTodayProbPct: Math.round(peakTodayProbPct),
      todayRainMm: Number(todayRainMm.toFixed(1)),
      hasAdvance2DayAlert,
      day2DateIso: day2?.dateIso || null,
      day2Label: day2 ? `${day2.dayLabel} (${day2.shortDateLabel})` : null,
      day2ProbPct: Math.round(day2ProbPct),
      day2RainMm: Number(day2RainMm.toFixed(1)),
      tomorrowProbPct: Math.round(tomorrowProbPct),
      tomorrowRainMm: Number(tomorrowRainMm.toFixed(1)),
      overallRisk,
    },
    agronomicRecommendations: buildAgronomicRecommendations(
      farm.etapaActual || '',
      isRainingNow,
      hasHighRainToday,
      hasAdvance2DayAlert,
      day2 ? `${day2.dayLabel} ${day2.shortDateLabel}` : null,
      day2ProbPct
    ),
  };

  const newNotifications: WeatherAlertMessage[] = [];
  if (options?.persistAlerts !== false) {
    const todayIso = raw.daily[0]?.dateIso || new Date().toISOString().slice(0, 10);

    if (isRainingNow) {
      const hourBucket = new Date().toISOString().slice(0, 13);
      const created = await insertNotificationIfNew({
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        alertType: 'raining_now',
        severity: 'critical',
        title: `Lloviendo ahora en ${farm.nombre}`,
        message: `Alerta en tiempo real (${lat.toFixed(4)}, ${lng.toFixed(4)}): se registra ${raw.current.conditionLabel.toLowerCase()} (${raw.current.precipitationMm} mm, ${Math.round(raw.current.temperatureC)}°C). Suspende fumigaciones y revisa drenajes.`,
        targetDate: todayIso,
        rainProbability: Math.max(peakTodayProbPct, 85),
        precipitationMm: raw.current.precipitationMm,
        latitud: lat,
        longitud: lng,
        dedupKey: `${farm.id}:raining_now:${hourBucket}`,
      });
      if (created) newNotifications.push(created);
    }

    if (hasHighRainToday) {
      const created = await insertNotificationIfNew({
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        alertType: 'high_rain_today',
        severity: 'warning',
        title: `Alta probabilidad de lluvia hoy en ${farm.nombre} (${Math.round(peakTodayProbPct)}%)`,
        message: `Pronóstico para las próximas 24 horas en ${farm.nombre}: probabilidad máxima de ${Math.round(peakTodayProbPct)}% con acumulado estimado de ${todayRainMm.toFixed(1)} mm. Programa aplicaciones y manejo de riego.`,
        targetDate: todayIso,
        rainProbability: Math.round(peakTodayProbPct),
        precipitationMm: todayRainMm,
        latitud: lat,
        longitud: lng,
        dedupKey: `${farm.id}:high_rain_today:${todayIso}`,
      });
      if (created) newNotifications.push(created);
    }

    if (hasAdvance2DayAlert && day2) {
      const created = await insertNotificationIfNew({
        fincaId: farm.id,
        fincaNombre: farm.nombre,
        alertType: 'advance_2_days',
        severity: 'info',
        title: `Aviso 2 días antes: lluvias en ${farm.nombre} el ${day2.shortDateLabel}`,
        message: `Proyección con 2 días de antelación (${day2.dayLabel} ${day2.shortDateLabel}): ${Math.round(day2ProbPct)}% de probabilidad de lluvia (${day2RainMm.toFixed(1)} mm esperados). Adelanta fumigaciones o cortes de cosecha.`,
        targetDate: day2.dateIso,
        rainProbability: Math.round(day2ProbPct),
        precipitationMm: day2RainMm,
        latitud: lat,
        longitud: lng,
        dedupKey: `${farm.id}:advance_2_days:${day2.dateIso}`,
      });
      if (created) newNotifications.push(created);
    }
  }

  return { report, newNotifications };
}

export async function createTestWeatherNotification(
  farm: { id: string; nombre: string; latitud?: number | null; longitud?: number | null },
  scenario: WeatherAlertType
): Promise<WeatherAlertMessage> {
  const id = `wnotif-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date();
  const targetDt =
    scenario === 'advance_2_days'
      ? new Date(now.getTime() + 2 * 86400000)
      : now;
  const targetDate = targetDt.toISOString().slice(0, 10);
  const shortDate = targetDt.toLocaleDateString('es-DO', { day: '2-digit', month: 'short' });

  let title = '';
  let message = '';
  let severity: WeatherAlertSeverity = 'warning';
  let prob = 85;
  let mm = 12.5;

  if (scenario === 'raining_now') {
    severity = 'critical';
    prob = 95;
    mm = 6.4;
    title = `[Prueba] Lloviendo ahora en ${farm.nombre}`;
    message = `Alerta de prueba en tiempo real para ${farm.nombre}: lluvia activa detectada en sus coordenadas (${mm} mm/h). Suspender aplicaciones foliares y verificar compuertas de agua.`;
  } else if (scenario === 'high_rain_today') {
    severity = 'warning';
    prob = 84;
    mm = 14.0;
    title = `[Prueba] Probabilidad alta de lluvia hoy en ${farm.nombre} (${prob}%)`;
    message = `Alerta de prueba 24h: ${prob}% de probabilidad de lluvia (${mm} mm) en ${farm.nombre}. Planifica fertilización y apaga bomba de riego si entra lluvia.`;
  } else {
    severity = 'info';
    prob = 88;
    mm = 18.2;
    title = `[Prueba] Aviso 2 días antes: lluvia proyectada en ${farm.nombre} (${shortDate})`;
    message = `Alerta anticipada de prueba con 2 días de antelación (${shortDate}): ${prob}% de probabilidad de lluvia (${mm} mm). Ventana recomendada para completar aplicaciones o cosecha antes del frente lluvioso.`;
  }

  const createdAt = now.toISOString();
  try {
    await db.insert(weatherNotifications).values({
      id,
      fincaId: farm.id,
      fincaNombre: farm.nombre,
      alertType: scenario,
      severity,
      title,
      message,
      targetDate,
      rainProbability: prob,
      precipitationMm: mm,
      latitud: farm.latitud ?? null,
      longitud: farm.longitud ?? null,
      dedupKey: null,
      isRead: false,
      isTest: true,
      createdAt,
    });
  } catch (error) {
    console.error('Database insert failed (createTestWeatherNotification):', error);
    throw new Error('Error al guardar la notificación de prueba.', { cause: error });
  }

  return {
    id,
    fincaId: farm.id,
    fincaNombre: farm.nombre,
    alertType: scenario,
    severity,
    title,
    message,
    targetDate,
    rainProbability: prob,
    precipitationMm: mm,
    latitud: farm.latitud ?? null,
    longitud: farm.longitud ?? null,
    isRead: false,
    isTest: true,
    createdAt,
  };
}

export async function geocodeLocationQuery(query: string) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const apiKey = getMapsServerApiKey();
  if (apiKey) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', clean);
      url.searchParams.set('region', 'do');
      url.searchParams.set('language', 'es');
      url.searchParams.set('key', apiKey);
      const res = await fetch(url.toString());
      if (res.ok) {
        const json: any = await res.json();
        if (json.status === 'OK' && Array.isArray(json.results) && json.results.length > 0) {
          return json.results.slice(0, 5).map((r: any) => ({
            name: r.formatted_address || clean,
            region:
              r.address_components?.find((c: any) =>
                c.types?.includes('administrative_area_level_1')
              )?.long_name || '',
            country:
              r.address_components?.find((c: any) => c.types?.includes('country'))
                ?.long_name || '',
            latitud: Number(r.geometry?.location?.lat || 0),
            longitud: Number(r.geometry?.location?.lng || 0),
          }));
        }
      }
    } catch {
      // fall through to Open-Meteo geocoding
    }
  }

  try {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', clean);
    url.searchParams.set('count', '6');
    url.searchParams.set('language', 'es');
    url.searchParams.set('format', 'json');
    const res = await fetch(url.toString());
    if (!res.ok) return [];
    const json: any = await res.json();
    if (!Array.isArray(json.results)) return [];
    return json.results.map((r: any) => ({
      name: r.name,
      region: r.admin1 || '',
      country: r.country || '',
      latitud: Number(r.latitude),
      longitud: Number(r.longitude),
    }));
  } catch {
    return [];
  }
}
