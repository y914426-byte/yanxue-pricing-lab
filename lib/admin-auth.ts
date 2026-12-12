import { getDb } from '@/db';
import {
  authCookie,
  getGoogleUser,
  hashToken,
  randomToken,
  readCookie,
  type GoogleUser,
} from '@/lib/google-auth';
import { isRootAdminEmail } from '@/lib/calendar-auth';
import { DEFAULT_SITE_CONFIG, normalizeSiteConfig, type SiteConfig } from '@/lib/site-config';

export const ADMIN_LOCAL_EMAIL = 'admin@yanxue.local';
const SITE_CONFIG_KEY = 'site_config';
const PBKDF2_ITERATIONS = 100000;

let adminSchemaReady: Promise<void> | undefined;

export async function ensureAdminSchema(db: D1Database) {
  if (!adminSchemaReady) {
    adminSchemaReady = (async () => {
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS site_settings (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL,
            updated_by TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
          )`
        )
        .run();

      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS admin_credentials (
            username TEXT PRIMARY KEY NOT NULL,
            password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL DEFAULT '后台管理员',
            email TEXT NOT NULL DEFAULT 'admin@yanxue.local',
            updated_at TEXT NOT NULL
          )`
        )
        .run();
    })();
  }
  try {
    await adminSchemaReady;
  } catch (error) {
    adminSchemaReady = undefined;
    throw error;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hashAdminPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyAdminPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10000 || !saltHex || !expectedHex) return false;

  const salt = hexToBytes(saltHex);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return timingSafeEqualHex(bytesToHex(new Uint8Array(derived)), expectedHex);
}

export async function createAdminSession(
  request: Request,
  db: D1Database,
  account: { username: string; displayName: string; email: string }
): Promise<string> {
  const now = Date.now();
  const token = randomToken();
  const old = readCookie(request, 'session');
  const statements = [
    db
      .prepare(
        'INSERT INTO google_sessions (token_hash, owner_id, display_name, email, expires_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(await hashToken(token), `admin:${account.username}`, account.displayName, account.email, now + 604800000),
    db
      .prepare(
        'DELETE FROM google_sessions WHERE token_hash IN (SELECT token_hash FROM google_sessions WHERE expires_at <= ? LIMIT 1000)'
      )
      .bind(now),
  ];
  if (old) {
    statements.push(
      db.prepare('DELETE FROM google_sessions WHERE token_hash = ?').bind(await hashToken(old))
    );
  }
  await db.batch(statements);
  return authCookie(request, 'session', token, 604800);
}

export function isAdminGoogleUser(user: GoogleUser | null): boolean {
  return Boolean(user && user.userId.startsWith('google:') && isRootAdminEmail(user.email));
}

export async function requireAdminUser(
  request: Request
): Promise<{ user: GoogleUser; db: D1Database } | null> {
  const db = getDb();
  const user = await getGoogleUser(request, () => db);
  if (!isAdminGoogleUser(user) || !user) return null;

  return { user, db };
}

export async function readSiteConfig(db: D1Database): Promise<SiteConfig> {
  await ensureAdminSchema(db);
  const row = await db
    .prepare('SELECT value, updated_by, updated_at FROM site_settings WHERE key = ?')
    .bind(SITE_CONFIG_KEY)
    .first<{ value: string; updated_by: string; updated_at: string }>();

  if (!row) {
    return { ...DEFAULT_SITE_CONFIG };
  }

  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    return normalizeSiteConfig({
      ...parsed,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
    });
  } catch {
    return { ...DEFAULT_SITE_CONFIG };
  }
}

export async function saveSiteConfig(
  db: D1Database,
  input: unknown,
  updatedBy: string
): Promise<SiteConfig> {
  await ensureAdminSchema(db);
  const now = new Date().toISOString();
  const current = await readSiteConfig(db);
  const patch = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const normalized = normalizeSiteConfig({
    ...current,
    ...patch,
    updatedAt: now,
    updatedBy,
  });

  const payload = {
    brandName: normalized.brandName,
    brandMark: normalized.brandMark,
    heroBadge: normalized.heroBadge,
    workbenchTitle: normalized.workbenchTitle,
    workbenchSubtitle: normalized.workbenchSubtitle,
    announcementEnabled: normalized.announcementEnabled,
    announcementText: normalized.announcementText,
    announcementType: normalized.announcementType,
    contactPhone: normalized.contactPhone,
    contactWechat: normalized.contactWechat,
    defaultLocation: normalized.defaultLocation,
    footerText: normalized.footerText,
    homeSections: normalized.homeSections,
    navModules: normalized.navModules,
    workspaceCards: normalized.workspaceCards,
    featuredSchemes: normalized.featuredSchemes,
  };

  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .bind(SITE_CONFIG_KEY, JSON.stringify(payload), updatedBy, now)
    .run();

  return {
    ...payload,
    updatedAt: now,
    updatedBy,
  };
}

export async function hasAdminCredentials(db: D1Database): Promise<{
  initialized: boolean;
  username?: string;
  displayName?: string;
  updatedAt?: string;
}> {
  await ensureAdminSchema(db);
  const row = await db
    .prepare('SELECT username, display_name, updated_at FROM admin_credentials ORDER BY updated_at DESC LIMIT 1')
    .first<{ username: string; display_name: string; updated_at: string }>();

  if (!row) {
    return { initialized: false };
  }
  return {
    initialized: true,
    username: row.username,
    displayName: row.display_name,
    updatedAt: row.updated_at,
  };
}
