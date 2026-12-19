import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import type { AppUser } from '../db/users.ts';
import {
  getActiveCredentialUserById,
  getOrCreateUser,
} from '../db/users.ts';

export interface AuthedRequest extends Request {
  user?: AppUser;
  decodedToken?: DecodedIdToken;
  authSource?: 'bearer' | 'cookie';
  refreshedEncToken?: string;
}

const ENC_SESSION_COOKIE_NAME = 'agro_enc_session';

const SESSION_SIGNING_KEY: Buffer = (() => {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return crypto.randomBytes(32);
})();

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.split(',')[0].trim() === 'https';
}

export function setEncargadoSessionCookie(req: Request, res: Response, token: string) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${ENC_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearEncargadoSessionCookie(req: Request, res: Response) {
  const parts = [
    `${ENC_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function isSameOriginCookieMutationSafe(req: Request): boolean {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const requestedWith = String(req.headers['x-requested-with'] || '');
  if (requestedWith !== 'AgroArroz') {
    return false;
  }
  const expectedHost = String(
    req.headers['x-forwarded-host'] || req.headers.host || ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  const originHeader = String(req.headers.origin || req.headers.referer || '').trim();
  if (originHeader && expectedHost) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function issueEncargadoSessionToken(user: AppUser): string {
  const numericId = Number(user.id);
  const now = Date.now();
  const payload = {
    sub: numericId,
    uid: user.uid,
    role: user.role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  return `enc.${payloadB64}.${sig}`;
}

export function verifyEncargadoSessionToken(
  token: string
): { id: number; uid: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'enc') return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_KEY)
      .update(payloadB64)
      .digest();
    const actualSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { sub?: number; uid?: string; role?: string; exp?: number };

    if (
      !payload ||
      !Number.isInteger(payload.sub) ||
      typeof payload.uid !== 'string' ||
      !payload.uid ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now() ||
      payload.role === 'admin'
    ) {
      return null;
    }

    return { id: payload.sub as number, uid: payload.uid };
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : typeof req.query.token === 'string'
    ? req.query.token.trim()
    : '';

  let token = bearerToken;
  let source: 'bearer' | 'cookie' = 'bearer';

  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    const cookieTok = String(cookies[ENC_SESSION_COOKIE_NAME] || '').trim();
    if (cookieTok && cookieTok.startsWith('enc.')) {
      if (!isSameOriginCookieMutationSafe(req)) {
        return res.status(403).json({ error: 'Solicitud rechazada por validación de origen.' });
      }
      token = cookieTok;
      source = 'cookie';
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Sesión requerida o expirada.' });
  }

  if (token.startsWith('enc.')) {
    const verified = verifyEncargadoSessionToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'Sesión inválida o expirada.' });
    }
    try {
      const dbUser = await getActiveCredentialUserById(verified.id, verified.uid);
      if (!dbUser) {
        return res
          .status(401)
          .json({ error: 'Sesión no válida o usuario desactivado.' });
      }
      req.user = dbUser;
      req.authSource = source;
      if (source === 'cookie') {
        req.refreshedEncToken = token;
      }
      return next();
    } catch (error) {
      console.error('Error loading credential user:', error);
      return res.status(401).json({ error: 'Sesión inválida o expirada.' });
    }
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || '',
      decodedToken.name || decodedToken.email || 'Usuario'
    );

    if (!dbUser.active) {
      return res
        .status(403)
        .json({ error: 'Tu usuario está desactivado. Contacta al administrador.' });
    }

    req.decodedToken = decodedToken;
    req.user = dbUser;
    req.authSource = 'bearer';
    next();
  } catch (error: any) {
    if (error?.status === 403) {
      return res.status(403).json({
        error:
          error.message ||
          'Tu cuenta aún no está autorizada. Solicita un enlace de invitación al administrador.',
      });
    }
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }
}

export function requireWriteAccess(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    return res.status(401).json({ error: 'No autenticado.' });
  }
  if (req.user.role === 'visor') {
    return res
      .status(403)
      .json({ error: 'Tu perfil de solo lectura no permite modificar registros.' });
  }
  next();
}

export function requireFullOperationsAccess(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user) {
    return res.status(401).json({ error: 'No autenticado.' });
  }
  if (req.user.role === 'visor' || req.user.role === 'encargado_bitacora') {
    return res
      .status(403)
      .json({ error: 'Tu perfil tiene acceso limitado a bitácora, siembra, tareaje y bomba.' });
  }
  next();
}

export function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.user || req.user.role !== 'admin') {
    return res
      .status(403)
      .json({ error: 'Acción reservada para administradores.' });
  }
  next();
}

export function canAccessFarm(user: AppUser, fincaId: string): boolean {
  if (user.role === 'admin') return true;
  if (!user.assignedFarmIds || user.assignedFarmIds.length === 0) return true;
  return user.assignedFarmIds.includes(fincaId);
}
