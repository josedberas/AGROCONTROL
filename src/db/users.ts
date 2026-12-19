import crypto from 'node:crypto';
import { and, asc, desc, eq, lt, or } from 'drizzle-orm';
import { db } from './index.ts';
import { encargadoInvites, farms, users } from './schema.ts';

export type UserRole = 'admin' | 'encargado' | 'encargado_bitacora' | 'visor';

export interface AppUser {
  id: string;
  uid: string;
  name: string;
  email: string;
  username?: string | null;
  role: UserRole;
  assignedFarmIds: string[];
  hasPumpAccess: boolean;
  active: boolean;
  createdAt: string;
}

export interface EncargadoInviteRecord {
  id: string;
  token: string;
  label: string;
  assignedFarmIds: string[];
  hasPumpAccess: boolean;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  lastUsedBy: string | null;
  lastUsedAt: string | null;
}

export interface InvitePreviewInfo {
  valid: boolean;
  reason?: string;
  label: string;
  farmNames: string[];
  hasPumpAccess: boolean;
  expiresAt: string | null;
  remainingUses: number | null;
}

const PRIMARY_ADMIN_EMAIL = 'josedberas@gmail.com';

function toValidRole(role: string | undefined | null): UserRole {
  if (
    role === 'admin' ||
    role === 'encargado' ||
    role === 'encargado_bitacora' ||
    role === 'visor'
  ) {
    return role;
  }
  return 'encargado';
}

function mapUserRow(row: typeof users.$inferSelect): AppUser {
  return {
    id: String(row.id),
    uid: row.uid,
    name: row.name,
    email: row.email,
    username: row.username ?? null,
    role: toValidRole(row.role),
    assignedFarmIds: Array.isArray(row.assignedFarmIds) ? row.assignedFarmIds : [],
    hasPumpAccess: Boolean(row.hasPumpAccess),
    active: Boolean(row.active),
    createdAt: row.createdAt,
  };
}

export function normalizeEncargadoIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) {
    return trimmed.replace(/\s+/g, '');
  }
  const phoneCandidate = trimmed.replace(/[\s\-().+]/g, '');
  if (/^\d{6,15}$/.test(phoneCandidate)) {
    return phoneCandidate;
  }
  return trimmed.replace(/\s+/g, '');
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = crypto.scryptSync(password, salt, 64);
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

function mapInviteRow(row: typeof encargadoInvites.$inferSelect): EncargadoInviteRecord {
  return {
    id: row.id,
    token: row.token,
    label: row.label,
    assignedFarmIds: Array.isArray(row.assignedFarmIds) ? row.assignedFarmIds : [],
    hasPumpAccess: Boolean(row.hasPumpAccess),
    maxUses: Number(row.maxUses) || 0,
    usedCount: Number(row.usedCount) || 0,
    active: Boolean(row.active),
    expiresAt: row.expiresAt ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    lastUsedBy: row.lastUsedBy ?? null,
    lastUsedAt: row.lastUsedAt ?? null,
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  name?: string
): Promise<AppUser> {
  const cleanUid = String(uid || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const displayName =
    String(name || '').trim() ||
    (cleanEmail ? cleanEmail.split('@')[0] : 'Usuario');

  if (!cleanUid || !cleanEmail) {
    throw new Error('Perfil de usuario incompleto.');
  }

  try {
    // 1. Check if user already exists by Firebase UID
    const byUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, cleanUid))
      .limit(1);

    if (byUid.length > 0) {
      const existing = byUid[0];
      const nextRole =
        cleanEmail === PRIMARY_ADMIN_EMAIL ? 'admin' : toValidRole(existing.role);
      const keepName = existing.name?.trim() ? existing.name : displayName;
      const updated = await db
        .insert(users)
        .values({
          uid: cleanUid,
          name: keepName,
          email: cleanEmail,
          role: nextRole,
          assignedFarmIds: existing.assignedFarmIds ?? [],
          hasPumpAccess: Boolean(existing.hasPumpAccess),
          active: existing.active,
          createdAt: existing.createdAt,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: cleanEmail,
            name: keepName,
            role: nextRole,
          },
        })
        .returning();
      return mapUserRow(updated[0]);
    }

    // 2. Check if admin pre-authorized this email before their first Google sign-in
    const byEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (byEmail.length > 0) {
      const invited = byEmail[0];
      const nextRole =
        cleanEmail === PRIMARY_ADMIN_EMAIL ? 'admin' : toValidRole(invited.role);
      const linked = await db
        .update(users)
        .set({
          uid: cleanUid,
          name: invited.name?.trim() ? invited.name : displayName,
          role: nextRole,
        })
        .where(eq(users.id, invited.id))
        .returning();
      return mapUserRow(linked[0]);
    }

    // 3. First user in system or primary admin email gets admin role;
    // any other uninvited user must join via an Admin invite link or be added by Admin.
    const anyExisting = await db.select({ id: users.id }).from(users).limit(1);
    if (anyExisting.length > 0 && cleanEmail !== PRIMARY_ADMIN_EMAIL) {
      const forbiddenErr = new Error(
        'Tu cuenta aún no está autorizada. Pide al administrador un enlace de invitación para encargados.'
      ) as Error & { status?: number };
      forbiddenErr.status = 403;
      throw forbiddenErr;
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: cleanUid,
        name: displayName,
        email: cleanEmail,
        role: 'admin',
        assignedFarmIds: [],
        hasPumpAccess: true,
        active: true,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          name: displayName,
        },
      })
      .returning();

    return mapUserRow(inserted[0]);
  } catch (error: any) {
    if (error?.status === 403) throw error;
    console.error('Database user synchronization failed:', error);
    throw new Error('No se pudo sincronizar el perfil del usuario.', { cause: error });
  }
}

export async function listUsers(): Promise<AppUser[]> {
  try {
    const rows = await db.select().from(users).orderBy(asc(users.createdAt));
    return rows.map(mapUserRow);
  } catch (error) {
    console.error('Database query failed (listUsers):', error);
    throw new Error('Error al consultar la lista de usuarios.', { cause: error });
  }
}

export async function createInvitedUser(input: {
  name: string;
  email: string;
  role?: string;
  assignedFarmIds?: string[];
  hasPumpAccess?: boolean;
}): Promise<AppUser> {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanName = String(input.name || '').trim();
  const validRole = toValidRole(input.role);
  const farmsList = Array.isArray(input.assignedFarmIds) ? input.assignedFarmIds : [];

  if (!cleanName || !cleanEmail) {
    throw new Error('Nombre y correo electrónico son obligatorios.');
  }

  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (existing.length > 0) {
      const conflictErr = new Error('Ya existe un usuario con ese correo.') as Error & {
        status?: number;
      };
      conflictErr.status = 409;
      throw conflictErr;
    }

    const finalRole = cleanEmail === PRIMARY_ADMIN_EMAIL ? 'admin' : validRole;
    const inserted = await db
      .insert(users)
      .values({
        uid: `pending:${cleanEmail}`,
        name: cleanName,
        email: cleanEmail,
        role: finalRole,
        assignedFarmIds: farmsList,
        hasPumpAccess:
          finalRole === 'admin' ? true : Boolean(input.hasPumpAccess),
        active: true,
        createdAt: new Date().toISOString(),
      })
      .returning();

    return mapUserRow(inserted[0]);
  } catch (error: any) {
    if (error?.status === 409) throw error;
    console.error('Database insert failed (createInvitedUser):', error);
    throw new Error('No se pudo registrar el usuario.', { cause: error });
  }
}

export async function updateUserAccount(
  id: number,
  input: {
    role?: string;
    assignedFarmIds?: string[];
    hasPumpAccess?: boolean;
    active?: boolean;
  },
  currentUserId: string
): Promise<boolean> {
  try {
    const existingRows = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (existingRows.length === 0) {
      return false;
    }
    const existing = existingRows[0];

    if (String(existing.id) === currentUserId && input.active === false) {
      const err = new Error(
        'No puedes desactivar tu propio usuario administrador.'
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const nextRole =
      input.role === 'admin' ||
      input.role === 'encargado' ||
      input.role === 'encargado_bitacora' ||
      input.role === 'visor'
        ? input.role
        : toValidRole(existing.role);
    const nextFarms = Array.isArray(input.assignedFarmIds)
      ? input.assignedFarmIds
      : existing.assignedFarmIds;
    const nextPumpAccess =
      input.hasPumpAccess !== undefined
        ? Boolean(input.hasPumpAccess)
        : Boolean(existing.hasPumpAccess);
    const nextActive = input.active !== undefined ? Boolean(input.active) : existing.active;

    await db
      .update(users)
      .set({
        role: nextRole,
        assignedFarmIds: nextFarms,
        hasPumpAccess: nextRole === 'admin' ? true : nextPumpAccess,
        active: nextActive,
      })
      .where(eq(users.id, id));

    return true;
  } catch (error: any) {
    if (error?.status === 400) throw error;
    console.error('Database update failed (updateUserAccount):', error);
    throw new Error('No se pudo actualizar el usuario.', { cause: error });
  }
}

// =========================================================================
// SHAREABLE INVITE LINKS FOR RESTRICTED FIELD ENCARGADOS
// =========================================================================

export async function listEncargadoInvites(): Promise<EncargadoInviteRecord[]> {
  try {
    const rows = await db
      .select()
      .from(encargadoInvites)
      .orderBy(desc(encargadoInvites.createdAt));
    return rows.map(mapInviteRow);
  } catch (error) {
    console.error('Database query failed (listEncargadoInvites):', error);
    throw new Error('Error al listar enlaces de invitación.', { cause: error });
  }
}

export async function createEncargadoInvite(input: {
  label?: string;
  assignedFarmIds?: string[];
  hasPumpAccess?: boolean;
  maxUses?: number;
  expiresInDays?: number | null;
  createdBy: string;
}): Promise<EncargadoInviteRecord> {
  const cleanLabel = String(input.label || '').trim() || 'Invitación de Encargado';
  const assignedFarmIds = Array.isArray(input.assignedFarmIds)
    ? Array.from(new Set(input.assignedFarmIds.map((id) => String(id).trim()).filter(Boolean)))
    : [];
  const maxUsesNum = Number(input.maxUses);
  const maxUses =
    Number.isFinite(maxUsesNum) && maxUsesNum >= 0 ? Math.floor(maxUsesNum) : 1;
  const expiresDaysNum =
    input.expiresInDays !== null && input.expiresInDays !== undefined
      ? Number(input.expiresInDays)
      : 7;
  const expiresAt =
    Number.isFinite(expiresDaysNum) && expiresDaysNum > 0
      ? new Date(Date.now() + expiresDaysNum * 86400000).toISOString()
      : null;

  const id = `inv-${crypto.randomUUID().slice(0, 8)}`;
  const token = crypto.randomBytes(24).toString('base64url');
  const now = new Date().toISOString();

  try {
    const inserted = await db
      .insert(encargadoInvites)
      .values({
        id,
        token,
        label: cleanLabel.slice(0, 80),
        assignedFarmIds,
        hasPumpAccess: Boolean(input.hasPumpAccess),
        maxUses,
        usedCount: 0,
        active: true,
        expiresAt,
        createdBy: String(input.createdBy || 'Administrador'),
        createdAt: now,
        lastUsedBy: null,
        lastUsedAt: null,
      })
      .returning();

    return mapInviteRow(inserted[0]);
  } catch (error) {
    console.error('Database insert failed (createEncargadoInvite):', error);
    throw new Error('No se pudo generar el enlace de invitación.', { cause: error });
  }
}

export async function revokeEncargadoInvite(id: string): Promise<boolean> {
  try {
    const res = await db
      .delete(encargadoInvites)
      .where(eq(encargadoInvites.id, id))
      .returning({ id: encargadoInvites.id });
    return res.length > 0;
  } catch (error) {
    console.error('Database delete failed (revokeEncargadoInvite):', error);
    throw new Error('No se pudo revocar el enlace de invitación.', { cause: error });
  }
}

function checkInviteValidity(row: typeof encargadoInvites.$inferSelect): {
  valid: boolean;
  reason?: string;
} {
  if (!row.active) {
    return { valid: false, reason: 'Este enlace ya fue utilizado o desactivado.' };
  }
  if (row.expiresAt && new Date(row.expiresAt).getTime() < Date.now()) {
    return { valid: false, reason: 'Este enlace de invitación ya venció.' };
  }
  if (row.maxUses > 0 && row.usedCount >= row.maxUses) {
    return { valid: false, reason: 'Este enlace alcanzó el límite máximo de usos.' };
  }
  return { valid: true };
}

export async function validateEncargadoInviteToken(
  token: string
): Promise<InvitePreviewInfo> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken || cleanToken.length < 12) {
    return {
      valid: false,
      reason: 'El enlace de invitación no es válido.',
      label: '',
      farmNames: [],
      hasPumpAccess: false,
      expiresAt: null,
      remainingUses: 0,
    };
  }

  try {
    const rows = await db
      .select()
      .from(encargadoInvites)
      .where(eq(encargadoInvites.token, cleanToken))
      .limit(1);

    if (rows.length === 0) {
      return {
        valid: false,
        reason: 'Este enlace no existe o fue revocado por el administrador.',
        label: '',
        farmNames: [],
        hasPumpAccess: false,
        expiresAt: null,
        remainingUses: 0,
      };
    }

    const invite = rows[0];
    const validity = checkInviteValidity(invite);
    const allFarms = await db
      .select({ id: farms.id, nombre: farms.nombre })
      .from(farms)
      .orderBy(asc(farms.createdAt));

    const assignedIds = Array.isArray(invite.assignedFarmIds)
      ? invite.assignedFarmIds
      : [];
    const farmNames =
      assignedIds.length === 0
        ? ['Todas las fincas asignadas']
        : assignedIds.map((fid) => {
            const idx = allFarms.findIndex((f) => f.id === fid);
            if (idx < 0) return 'Finca asignada';
            return allFarms[idx].nombre?.trim() || `Finca ${idx + 1}`;
          });

    return {
      valid: validity.valid,
      reason: validity.reason,
      label: invite.label,
      farmNames,
      hasPumpAccess: Boolean(invite.hasPumpAccess),
      expiresAt: invite.expiresAt ?? null,
      remainingUses:
        invite.maxUses > 0 ? Math.max(0, invite.maxUses - invite.usedCount) : null,
    };
  } catch (error) {
    console.error('Database query failed (validateEncargadoInviteToken):', error);
    throw new Error('Error al validar el enlace de invitación.', { cause: error });
  }
}

export async function acceptEncargadoInvite(input: {
  token: string;
  uid: string;
  email: string;
  displayName?: string;
}): Promise<AppUser> {
  const cleanToken = String(input.token || '').trim();
  const cleanUid = String(input.uid || '').trim();
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanName =
    String(input.displayName || '').trim() ||
    (cleanEmail ? cleanEmail.split('@')[0] : 'Encargado');

  if (!cleanToken || !cleanUid || !cleanEmail) {
    const err = new Error('Datos de invitación o cuenta de Google incompletos.') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  if (cleanEmail === PRIMARY_ADMIN_EMAIL) {
    const err = new Error(
      'Tu correo pertenece al Administrador principal. Inicia sesión normalmente sin usar enlace de encargado.'
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  return db.transaction(async (tx) => {
    const inviteRows = await tx
      .select()
      .from(encargadoInvites)
      .where(eq(encargadoInvites.token, cleanToken))
      .limit(1);

    if (inviteRows.length === 0) {
      const err = new Error('Este enlace de invitación no existe o fue revocado.') as Error & {
        status?: number;
      };
      err.status = 404;
      throw err;
    }

    const invite = inviteRows[0];
    const validity = checkInviteValidity(invite);
    if (!validity.valid) {
      const err = new Error(validity.reason || 'Enlace de invitación inválido.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    const assignedFarms = Array.isArray(invite.assignedFarmIds)
      ? invite.assignedFarmIds
      : [];
    const pumpAccess = Boolean(invite.hasPumpAccess);
    const now = new Date().toISOString();

    // Check existing user by UID or Email (never downgrade an existing admin)
    const byUid = await tx
      .select()
      .from(users)
      .where(eq(users.uid, cleanUid))
      .limit(1);
    const byEmail =
      byUid.length === 0
        ? await tx.select().from(users).where(eq(users.email, cleanEmail)).limit(1)
        : [];
    const existing = byUid[0] || byEmail[0] || null;

    if (existing && existing.role === 'admin') {
      const err = new Error(
        'Esta cuenta ya es Administradora. Inicia sesión normalmente.'
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    let savedUser: AppUser;
    if (existing) {
      const updated = await tx
        .update(users)
        .set({
          uid: cleanUid,
          name: cleanName,
          email: cleanEmail,
          role: 'encargado_bitacora',
          assignedFarmIds: assignedFarms,
          hasPumpAccess: pumpAccess,
          active: true,
        })
        .where(eq(users.id, existing.id))
        .returning();
      savedUser = mapUserRow(updated[0]);
    } else {
      const inserted = await tx
        .insert(users)
        .values({
          uid: cleanUid,
          name: cleanName,
          email: cleanEmail,
          // Strictly locked to restricted encargado role — never elevated from client
          role: 'encargado_bitacora',
          assignedFarmIds: assignedFarms,
          hasPumpAccess: pumpAccess,
          active: true,
          createdAt: now,
        })
        .returning();
      savedUser = mapUserRow(inserted[0]);
    }

    const nextUsedCount = (Number(invite.usedCount) || 0) + 1;
    const stillActive = invite.maxUses === 0 || nextUsedCount < invite.maxUses;

    const claimed = await tx
      .update(encargadoInvites)
      .set({
        usedCount: nextUsedCount,
        active: stillActive,
        lastUsedBy: `${cleanName} (${cleanEmail})`,
        lastUsedAt: now,
      })
      .where(
        invite.maxUses > 0
          ? and(
              eq(encargadoInvites.id, invite.id),
              eq(encargadoInvites.active, true),
              lt(encargadoInvites.usedCount, invite.maxUses)
            )
          : and(
              eq(encargadoInvites.id, invite.id),
              eq(encargadoInvites.active, true)
            )
      )
      .returning({ id: encargadoInvites.id });

    if (claimed.length === 0) {
      const err = new Error('Este enlace de invitación ya alcanzó su límite de usos.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    return savedUser;
  });
}

export async function acceptEncargadoInviteWithCredentials(input: {
  token: string;
  displayName: string;
  identifier: string;
  password: string;
}): Promise<AppUser> {
  const cleanToken = String(input.token || '').trim();
  const cleanName = String(input.displayName || '').trim();
  const rawIdentifier = String(input.identifier || '').trim();
  const normIdentifier = normalizeEncargadoIdentifier(rawIdentifier);
  const password = String(input.password || '');

  if (!cleanToken) {
    const err = new Error('Enlace de invitación requerido.') as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (cleanName.length < 2) {
    const err = new Error('Escribe tu nombre completo (mínimo 2 caracteres).') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }
  if (normIdentifier.length < 3) {
    const err = new Error(
      'Escribe un teléfono, correo o usuario válido (mínimo 3 caracteres).'
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (password.length < 6) {
    const err = new Error('La contraseña debe tener al menos 6 caracteres.') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  const isEmail = rawIdentifier.includes('@');
  if (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normIdentifier)) {
    const err = new Error('El correo electrónico no tiene un formato válido.') as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  const cleanEmail = isEmail
    ? normIdentifier
    : `${normIdentifier.replace(/[^a-z0-9._-]/g, '') || 'usuario'}@encargado.campo`;

  if (cleanEmail === PRIMARY_ADMIN_EMAIL || normIdentifier === PRIMARY_ADMIN_EMAIL) {
    const err = new Error(
      'Este correo pertenece al Administrador principal. Inicia sesión normalmente con Google.'
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  return db.transaction(async (tx) => {
    const inviteRows = await tx
      .select()
      .from(encargadoInvites)
      .where(eq(encargadoInvites.token, cleanToken))
      .limit(1);

    if (inviteRows.length === 0) {
      const err = new Error('Este enlace de invitación no existe o fue revocado.') as Error & {
        status?: number;
      };
      err.status = 404;
      throw err;
    }

    const invite = inviteRows[0];
    const validity = checkInviteValidity(invite);
    if (!validity.valid) {
      const err = new Error(validity.reason || 'Enlace de invitación inválido.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    const existingRows = await tx
      .select()
      .from(users)
      .where(or(eq(users.username, normIdentifier), eq(users.email, cleanEmail)))
      .limit(1);

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      if (existing.role === 'admin') {
        const err = new Error('Esta cuenta es Administradora. Inicia sesión con Google.') as Error & {
          status?: number;
        };
        err.status = 400;
        throw err;
      }
      const err = new Error(
        'Ya existe un usuario con ese teléfono o correo. Entra con tu clave desde "Ya tengo cuenta de encargado".'
      ) as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const assignedFarms = Array.isArray(invite.assignedFarmIds) ? invite.assignedFarmIds : [];
    const pumpAccess = Boolean(invite.hasPumpAccess);
    const now = new Date().toISOString();
    const uid = `enc-${crypto.randomUUID()}`;
    const passwordHash = hashPasswordScrypt(password);

    const inserted = await tx
      .insert(users)
      .values({
        uid,
        name: cleanName.slice(0, 100),
        email: cleanEmail,
        username: normIdentifier,
        passwordHash,
        // Strictly locked to restricted encargado role — never elevated from client
        role: 'encargado_bitacora',
        assignedFarmIds: assignedFarms,
        hasPumpAccess: pumpAccess,
        active: true,
        createdAt: now,
      })
      .returning();

    const savedUser = mapUserRow(inserted[0]);

    const nextUsedCount = (Number(invite.usedCount) || 0) + 1;
    const stillActive = invite.maxUses === 0 || nextUsedCount < invite.maxUses;

    const claimed = await tx
      .update(encargadoInvites)
      .set({
        usedCount: nextUsedCount,
        active: stillActive,
        lastUsedBy: `${cleanName} (${normIdentifier})`,
        lastUsedAt: now,
      })
      .where(
        invite.maxUses > 0
          ? and(
              eq(encargadoInvites.id, invite.id),
              eq(encargadoInvites.active, true),
              lt(encargadoInvites.usedCount, invite.maxUses)
            )
          : and(eq(encargadoInvites.id, invite.id), eq(encargadoInvites.active, true))
      )
      .returning({ id: encargadoInvites.id });

    if (claimed.length === 0) {
      const err = new Error('Este enlace de invitación ya alcanzó su límite de usos.') as Error & {
        status?: number;
      };
      err.status = 400;
      throw err;
    }

    return savedUser;
  });
}

export async function authenticateEncargadoCredentials(input: {
  identifier: string;
  password: string;
}): Promise<AppUser | null> {
  const raw = String(input.identifier || '').trim().toLowerCase();
  const norm = normalizeEncargadoIdentifier(raw);
  const password = String(input.password || '');

  if (!norm || !password) return null;

  const rows = await db
    .select()
    .from(users)
    .where(or(eq(users.username, norm), eq(users.email, raw), eq(users.email, norm)))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  if (!row.passwordHash || !row.active || row.role === 'admin') {
    return null;
  }

  if (!verifyPasswordScrypt(password, row.passwordHash)) {
    return null;
  }

  return mapUserRow(row);
}

export async function getActiveCredentialUserById(
  idNum: number,
  uid: string
): Promise<AppUser | null> {
  if (!Number.isInteger(idNum) || idNum <= 0 || !uid) return null;
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.id, idNum), eq(users.uid, uid)))
    .limit(1);
  if (rows.length === 0) return null;
  const row = rows[0];
  if (!row.active || row.role === 'admin') return null;
  return mapUserRow(row);
}

