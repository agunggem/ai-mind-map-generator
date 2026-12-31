import crypto from "node:crypto";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export const DEVICE_COOKIE_NAME = "mm_uid";

export interface PersistentQuotaStatus {
  userCode: string;
  remainingQuota: number;
  totalQuota: number;
  usedCount: number;
  paidQuotaAdded: number;
  freeQuotaLimit: number;
  isLocked: boolean;
  isBlocked: boolean;
  whatsappNumber: string;
  note: string | null;
  // Compatibility fields
  remainingDay: number;
  limitDay: number;
  remainingWindow: number;
  limitWindow: number;
  windowMinutes: number;
  resetAt: string | null;
}

export interface UserIdentityResolution {
  status: PersistentQuotaStatus;
  deviceToken: string;
  setCookieHeader: string | null;
}

export interface ConsumeQuotaResult {
  allowed: boolean;
  reason?: string;
  status: PersistentQuotaStatus;
  setCookieHeader: string | null;
}

export interface VoucherRecord {
  code: string;
  quotaAmount: number;
  note: string | null;
  createdAt: string;
  redeemedBy: string | null;
  redeemedAt: string | null;
}

export interface AdminUserRecord {
  userCode: string;
  totalQuota: number;
  usedCount: number;
  remainingQuota: number;
  paidQuotaAdded: number;
  isBlocked: boolean;
  isLocked: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface AdminOverviewData {
  stats: {
    totalUsers: number;
    lockedUsers: number;
    totalAiUses: number;
    activeVouchers: number;
    redeemedVouchers: number;
    freeQuotaLimit: number;
    whatsappNumber: string;
    storageMode: "postgres" | "memory";
  };
  users: AdminUserRecord[];
  vouchers: VoucherRecord[];
}

interface UserRow {
  user_code: string;
  device_token: string;
  ip_hash: string;
  total_quota: number;
  used_count: number;
  paid_quota_added: number;
  is_blocked: boolean;
  note: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  last_used_at: string | Date | null;
}

interface VoucherRow {
  code: string;
  quota_amount: number;
  note: string | null;
  created_at: string | Date;
  redeemed_by: string | null;
  redeemed_at: string | Date | null;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function getFreeQuotaLimit(): number {
  const raw = process.env.FREE_QUOTA_LIMIT;
  if (!raw) return 3;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 3;
}

export function getWhatsappAdminNumber(): string {
  const raw = (process.env.WHATSAPP_ADMIN_NUMBER || "6285172481940").replace(
    /\D/g,
    ""
  );
  if (raw.startsWith("0")) {
    return `62${raw.slice(1)}`;
  }
  return raw || "6285172481940";
}

function randomCodeSegment(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateUserCode(): string {
  return `USR-${randomCodeSegment(6)}`;
}

function generateVoucherCode(): string {
  return `RAEP-${randomCodeSegment(4)}-${randomCodeSegment(4)}`;
}

function generateDeviceToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

function hashIp(ip: string): string {
  const salt = process.env.ADMIN_SECRET || "ai-mind-map-ip-salt";
  return crypto
    .createHash("sha256")
    .update(`${salt}:${ip.trim().toLowerCase()}`)
    .digest("hex");
}

export function parseCookieValue(
  cookieHeader: string | undefined | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const val = part.slice(idx + 1).trim();
      if (val) return decodeURIComponent(val);
    }
  }
  return null;
}

export function buildDeviceCookieHeader(deviceToken: string): string {
  const isSecure =
    Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${365 * 24 * 60 * 60}`,
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function toIsoString(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toQuotaStatus(row: UserRow): PersistentQuotaStatus {
  const totalQuota = Number(row.total_quota) || 0;
  const usedCount = Number(row.used_count) || 0;
  const paidQuotaAdded = Number(row.paid_quota_added) || 0;
  const remainingQuota = Math.max(0, totalQuota - usedCount);
  const isBlocked = Boolean(row.is_blocked);
  const isLocked = isBlocked || remainingQuota <= 0;

  return {
    userCode: row.user_code,
    remainingQuota,
    totalQuota,
    usedCount,
    paidQuotaAdded,
    freeQuotaLimit: getFreeQuotaLimit(),
    isLocked,
    isBlocked,
    whatsappNumber: getWhatsappAdminNumber(),
    note: row.note ?? null,
    remainingDay: remainingQuota,
    limitDay: Math.max(totalQuota, getFreeQuotaLimit()),
    remainingWindow: remainingQuota,
    limitWindow: Math.max(totalQuota, getFreeQuotaLimit()),
    windowMinutes: 0,
    resetAt: null,
  };
}

function toAdminUser(row: UserRow): AdminUserRecord {
  const totalQuota = Number(row.total_quota) || 0;
  const usedCount = Number(row.used_count) || 0;
  const remainingQuota = Math.max(0, totalQuota - usedCount);
  const isBlocked = Boolean(row.is_blocked);

  return {
    userCode: row.user_code,
    totalQuota,
    usedCount,
    remainingQuota,
    paidQuotaAdded: Number(row.paid_quota_added) || 0,
    isBlocked,
    isLocked: isBlocked || remainingQuota <= 0,
    note: row.note ?? null,
    createdAt: toIsoString(row.created_at) || new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) || new Date().toISOString(),
    lastUsedAt: toIsoString(row.last_used_at),
  };
}

function toVoucherRecord(row: VoucherRow): VoucherRecord {
  return {
    code: row.code,
    quotaAmount: Number(row.quota_amount) || 0,
    note: row.note ?? null,
    createdAt: toIsoString(row.created_at) || new Date().toISOString(),
    redeemedBy: row.redeemed_by ?? null,
    redeemedAt: toIsoString(row.redeemed_at),
  };
}

// Lazy Neon SQL client (never throws at build time when DATABASE_URL is absent)
let sqlClient: NeonQueryFunction<false, false> | null = null;
let schemaInitializedPromise: Promise<void> | null = null;

function getDatabaseUrl(): string | null {
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    null
  );
}

export function isPostgresConfigured(): boolean {
  return Boolean(getDatabaseUrl());
}

function getSql(): NeonQueryFunction<false, false> {
  if (!sqlClient) {
    const url = getDatabaseUrl();
    if (!url) {
      throw new Error("DATABASE_URL is not configured.");
    }
    sqlClient = neon(url);
  }
  return sqlClient;
}

async function ensureSchema(): Promise<void> {
  if (!schemaInitializedPromise) {
    schemaInitializedPromise = (async () => {
      const sql = getSql();
      await sql`
        CREATE TABLE IF NOT EXISTS app_users (
          user_code text PRIMARY KEY,
          device_token text NOT NULL UNIQUE,
          ip_hash text NOT NULL,
          total_quota integer NOT NULL DEFAULT 3 CHECK (total_quota >= 0),
          used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
          paid_quota_added integer NOT NULL DEFAULT 0 CHECK (paid_quota_added >= 0),
          is_blocked boolean NOT NULL DEFAULT false,
          note text,
          created_at timestamptz NOT NULL DEFAULT NOW(),
          updated_at timestamptz NOT NULL DEFAULT NOW(),
          last_used_at timestamptz
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_app_users_ip_hash
        ON app_users (ip_hash)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_app_users_updated_at
        ON app_users (updated_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS ip_free_usage (
          ip_hash text PRIMARY KEY,
          free_used integer NOT NULL DEFAULT 0 CHECK (free_used >= 0),
          updated_at timestamptz NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS vouchers (
          code text PRIMARY KEY,
          quota_amount integer NOT NULL CHECK (quota_amount > 0),
          note text,
          created_at timestamptz NOT NULL DEFAULT NOW(),
          redeemed_by text REFERENCES app_users(user_code) ON DELETE SET NULL,
          redeemed_at timestamptz
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_vouchers_created_at
        ON vouchers (created_at DESC)
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS quota_transactions (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          user_code text NOT NULL REFERENCES app_users(user_code) ON DELETE CASCADE,
          delta integer NOT NULL,
          reason text NOT NULL,
          reference text,
          created_at timestamptz NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_quota_tx_user_created
        ON quota_transactions (user_code, created_at DESC)
      `;
    })().catch((err) => {
      schemaInitializedPromise = null;
      throw err;
    });
  }
  await schemaInitializedPromise;
}

// === In-memory fallback ONLY for local dev without DATABASE_URL ===
const memUsersByToken = new Map<string, UserRow>();
const memUsersByCode = new Map<string, UserRow>();
const memIpFreeUsed = new Map<string, number>();
const memVouchers = new Map<string, VoucherRow>();

function memResolveUser(
  existingToken: string | null,
  ipHash: string
): UserIdentityResolution {
  if (existingToken && memUsersByToken.has(existingToken)) {
    const existing = memUsersByToken.get(existingToken)!;
    return {
      status: toQuotaStatus(existing),
      deviceToken: existing.device_token,
      setCookieHeader: null,
    };
  }

  const freeLimit = getFreeQuotaLimit();
  const ipUsed = memIpFreeUsed.get(ipHash) ?? 0;
  const initialQuota = Math.max(0, freeLimit - ipUsed);
  const token = generateDeviceToken();
  const code = generateUserCode();
  const now = new Date().toISOString();
  const row: UserRow = {
    user_code: code,
    device_token: token,
    ip_hash: ipHash,
    total_quota: initialQuota,
    used_count: 0,
    paid_quota_added: 0,
    is_blocked: false,
    note: null,
    created_at: now,
    updated_at: now,
    last_used_at: null,
  };
  memUsersByToken.set(token, row);
  memUsersByCode.set(code, row);

  return {
    status: toQuotaStatus(row),
    deviceToken: token,
    setCookieHeader: buildDeviceCookieHeader(token),
  };
}

export async function resolveUserIdentity(
  cookieHeader: string | undefined | null,
  clientIp: string
): Promise<UserIdentityResolution> {
  const existingToken = parseCookieValue(cookieHeader, DEVICE_COOKIE_NAME);
  const ipHash = hashIp(clientIp);

  if (!isPostgresConfigured()) {
    return memResolveUser(existingToken, ipHash);
  }

  await ensureSchema();
  const sql = getSql();

  if (existingToken) {
    const rows = (await sql`
      SELECT * FROM app_users WHERE device_token = ${existingToken} LIMIT 1
    `) as UserRow[];
    if (rows.length > 0) {
      return {
        status: toQuotaStatus(rows[0]),
        deviceToken: rows[0].device_token,
        setCookieHeader: null,
      };
    }
  }

  // Check IP free usage so clearing cookies or Incognito cannot reset free trial
  const ipRows = (await sql`
    SELECT free_used FROM ip_free_usage WHERE ip_hash = ${ipHash} LIMIT 1
  `) as Array<{ free_used: number }>;
  const ipUsed = ipRows.length > 0 ? Number(ipRows[0].free_used) || 0 : 0;
  const initialQuota = Math.max(0, getFreeQuotaLimit() - ipUsed);

  const newToken = generateDeviceToken();
  for (let attempt = 0; attempt < 5; attempt++) {
    const userCode = generateUserCode();
    try {
      const inserted = (await sql`
        INSERT INTO app_users (user_code, device_token, ip_hash, total_quota)
        VALUES (${userCode}, ${newToken}, ${ipHash}, ${initialQuota})
        RETURNING *
      `) as UserRow[];
      if (inserted.length > 0) {
        return {
          status: toQuotaStatus(inserted[0]),
          deviceToken: newToken,
          setCookieHeader: buildDeviceCookieHeader(newToken),
        };
      }
    } catch (err) {
      if (attempt === 4) throw err;
    }
  }

  throw new Error("Gagal membuat identitas pengguna baru.");
}

export async function consumeUserQuota(
  cookieHeader: string | undefined | null,
  clientIp: string,
  reason: "mindmap" | "convert_ai"
): Promise<ConsumeQuotaResult> {
  const identity = await resolveUserIdentity(cookieHeader, clientIp);
  const ipHash = hashIp(clientIp);
  const waDisplay = `0${getWhatsappAdminNumber().replace(/^62/, "")}`;

  if (!isPostgresConfigured()) {
    const row = memUsersByCode.get(identity.status.userCode)!;
    if (row.is_blocked || row.used_count >= row.total_quota) {
      return {
        allowed: false,
        reason: `Kuota pemakaian Anda telah habis. Hubungi admin via WhatsApp ${waDisplay} untuk top-up kuota (ID: ${row.user_code}).`,
        status: toQuotaStatus(row),
        setCookieHeader: identity.setCookieHeader,
      };
    }
    row.used_count += 1;
    row.last_used_at = new Date().toISOString();
    row.updated_at = row.last_used_at;
    if (row.paid_quota_added === 0) {
      memIpFreeUsed.set(
        ipHash,
        Math.min(getFreeQuotaLimit(), (memIpFreeUsed.get(ipHash) ?? 0) + 1)
      );
    }
    return {
      allowed: true,
      status: toQuotaStatus(row),
      setCookieHeader: identity.setCookieHeader,
    };
  }

  await ensureSchema();
  const sql = getSql();

  const updated = (await sql`
    UPDATE app_users
    SET used_count = used_count + 1,
        last_used_at = NOW(),
        updated_at = NOW()
    WHERE user_code = ${identity.status.userCode}
      AND is_blocked = false
      AND used_count < total_quota
    RETURNING *
  `) as UserRow[];

  if (updated.length === 0) {
    const currentRows = (await sql`
      SELECT * FROM app_users WHERE user_code = ${identity.status.userCode} LIMIT 1
    `) as UserRow[];
    const status =
      currentRows.length > 0 ? toQuotaStatus(currentRows[0]) : identity.status;
    return {
      allowed: false,
      reason: status.isBlocked
        ? `Akses akun Anda sedang dibatasi. Hubungi admin via WhatsApp ${waDisplay} (ID: ${status.userCode}).`
        : `Kuota pemakaian Anda telah habis. Hubungi admin via WhatsApp ${waDisplay} untuk pembayaran & penambahan kuota (ID: ${status.userCode}).`,
      status,
      setCookieHeader: identity.setCookieHeader,
    };
  }

  const row = updated[0];
  const freeLimit = getFreeQuotaLimit();

  // Track free-tier usage per IP so clearing browser data doesn't reset free quota
  if (Number(row.paid_quota_added) === 0 && freeLimit > 0) {
    await sql`
      INSERT INTO ip_free_usage (ip_hash, free_used, updated_at)
      VALUES (${ipHash}, 1, NOW())
      ON CONFLICT (ip_hash)
      DO UPDATE SET
        free_used = LEAST(ip_free_usage.free_used + 1, ${freeLimit}),
        updated_at = NOW()
    `;
  }

  await sql`
    INSERT INTO quota_transactions (user_code, delta, reason)
    VALUES (${row.user_code}, -1, ${reason})
  `;

  return {
    allowed: true,
    status: toQuotaStatus(row),
    setCookieHeader: identity.setCookieHeader,
  };
}

export async function refundUserQuota(
  userCode: string,
  reason = "refund_error"
): Promise<void> {
  if (!isPostgresConfigured()) {
    const row = memUsersByCode.get(userCode);
    if (row && row.used_count > 0) {
      row.used_count -= 1;
      row.updated_at = new Date().toISOString();
    }
    return;
  }

  try {
    await ensureSchema();
    const sql = getSql();
    const rows = (await sql`
      UPDATE app_users
      SET used_count = GREATEST(0, used_count - 1),
          updated_at = NOW()
      WHERE user_code = ${userCode} AND used_count > 0
      RETURNING user_code
    `) as Array<{ user_code: string }>;

    if (rows.length > 0) {
      await sql`
        INSERT INTO quota_transactions (user_code, delta, reason)
        VALUES (${userCode}, 1, ${reason})
      `;
    }
  } catch (err) {
    console.error("Failed to refund quota for", userCode, err);
  }
}

export async function redeemVoucherForUser(
  cookieHeader: string | undefined | null,
  clientIp: string,
  rawCode: string
): Promise<{
  ok: boolean;
  message: string;
  addedQuota?: number;
  status: PersistentQuotaStatus;
  setCookieHeader: string | null;
}> {
  const normalizedCode = rawCode.trim().toUpperCase().replace(/\s+/g, "");
  const identity = await resolveUserIdentity(cookieHeader, clientIp);

  if (!normalizedCode || normalizedCode.length < 6) {
    return {
      ok: false,
      message: "Masukkan kode voucher yang valid (contoh: RAEP-XXXX-XXXX).",
      status: identity.status,
      setCookieHeader: identity.setCookieHeader,
    };
  }

  if (!isPostgresConfigured()) {
    const v = memVouchers.get(normalizedCode);
    if (!v) {
      return {
        ok: false,
        message: "Kode voucher tidak ditemukan. Periksa kembali kode dari admin.",
        status: identity.status,
        setCookieHeader: identity.setCookieHeader,
      };
    }
    if (v.redeemed_at) {
      return {
        ok: false,
        message: "Kode voucher ini sudah pernah digunakan.",
        status: identity.status,
        setCookieHeader: identity.setCookieHeader,
      };
    }
    v.redeemed_by = identity.status.userCode;
    v.redeemed_at = new Date().toISOString();
    const row = memUsersByCode.get(identity.status.userCode)!;
    row.total_quota += v.quota_amount;
    row.paid_quota_added += v.quota_amount;
    row.is_blocked = false;
    row.updated_at = new Date().toISOString();
    return {
      ok: true,
      addedQuota: v.quota_amount,
      message: `Berhasil! Kuota Anda bertambah +${v.quota_amount} pemakaian.`,
      status: toQuotaStatus(row),
      setCookieHeader: identity.setCookieHeader,
    };
  }

  await ensureSchema();
  const sql = getSql();

  // Atomic single-use claim prevents double-redemption race conditions
  const claimed = (await sql`
    UPDATE vouchers
    SET redeemed_by = ${identity.status.userCode},
        redeemed_at = NOW()
    WHERE code = ${normalizedCode}
      AND redeemed_at IS NULL
    RETURNING quota_amount, note
  `) as Array<{ quota_amount: number; note: string | null }>;

  if (claimed.length === 0) {
    const existing = (await sql`
      SELECT redeemed_at FROM vouchers WHERE code = ${normalizedCode} LIMIT 1
    `) as Array<{ redeemed_at: string | null }>;

    const message =
      existing.length > 0
        ? "Kode voucher ini sudah pernah digunakan."
        : "Kode voucher tidak ditemukan. Periksa kembali huruf/angka kode dari admin.";

    return {
      ok: false,
      message,
      status: identity.status,
      setCookieHeader: identity.setCookieHeader,
    };
  }

  const addedQuota = Number(claimed[0].quota_amount);
  const voucherNote = claimed[0].note;

  const updatedUsers = (await sql`
    UPDATE app_users
    SET total_quota = total_quota + ${addedQuota},
        paid_quota_added = paid_quota_added + ${addedQuota},
        is_blocked = false,
        note = COALESCE(NULLIF(${voucherNote || ""}, ''), note),
        updated_at = NOW()
    WHERE user_code = ${identity.status.userCode}
    RETURNING *
  `) as UserRow[];

  await sql`
    INSERT INTO quota_transactions (user_code, delta, reason, reference)
    VALUES (${identity.status.userCode}, ${addedQuota}, 'voucher_redeem', ${normalizedCode})
  `;

  return {
    ok: true,
    addedQuota,
    message: `Berhasil! Kuota Anda bertambah +${addedQuota} pemakaian dan aplikasi sudah terbuka kembali.`,
    status:
      updatedUsers.length > 0
        ? toQuotaStatus(updatedUsers[0])
        : identity.status,
    setCookieHeader: identity.setCookieHeader,
  };
}

export async function adminCreateVouchers(options: {
  quotaAmount: number;
  count?: number;
  note?: string;
}): Promise<VoucherRecord[]> {
  const quotaAmount = Math.max(1, Math.min(10_000, Math.floor(options.quotaAmount)));
  const count = Math.max(1, Math.min(20, Math.floor(options.count ?? 1)));
  const note = options.note?.trim().slice(0, 120) || null;
  const created: VoucherRecord[] = [];

  if (!isPostgresConfigured()) {
    for (let i = 0; i < count; i++) {
      const code = generateVoucherCode();
      const row: VoucherRow = {
        code,
        quota_amount: quotaAmount,
        note,
        created_at: new Date().toISOString(),
        redeemed_by: null,
        redeemed_at: null,
      };
      memVouchers.set(code, row);
      created.push(toVoucherRecord(row));
    }
    return created;
  }

  await ensureSchema();
  const sql = getSql();

  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateVoucherCode();
      try {
        const rows = (await sql`
          INSERT INTO vouchers (code, quota_amount, note)
          VALUES (${code}, ${quotaAmount}, ${note})
          RETURNING *
        `) as VoucherRow[];
        if (rows.length > 0) {
          created.push(toVoucherRecord(rows[0]));
          break;
        }
      } catch (err) {
        if (attempt === 4) throw err;
      }
    }
  }

  return created;
}

export async function adminTopUpUser(options: {
  userCode: string;
  amount: number;
  note?: string;
  setBlocked?: boolean;
}): Promise<AdminUserRecord> {
  const normalizedCode = options.userCode.trim().toUpperCase();
  const amount = Math.floor(options.amount);
  const note = options.note?.trim().slice(0, 120) || null;

  if (!normalizedCode) {
    throw new Error("ID Pengguna (contoh: USR-XXXXXX) wajib diisi.");
  }

  if (!isPostgresConfigured()) {
    const row = memUsersByCode.get(normalizedCode);
    if (!row) {
      throw new Error(`Pengguna dengan ID "${normalizedCode}" tidak ditemukan.`);
    }
    if (amount !== 0) {
      row.total_quota = Math.max(row.used_count, row.total_quota + amount);
      if (amount > 0) row.paid_quota_added += amount;
    }
    if (typeof options.setBlocked === "boolean") {
      row.is_blocked = options.setBlocked;
    } else if (amount > 0) {
      row.is_blocked = false;
    }
    if (note) row.note = note;
    row.updated_at = new Date().toISOString();
    return toAdminUser(row);
  }

  await ensureSchema();
  const sql = getSql();

  const existing = (await sql`
    SELECT * FROM app_users WHERE user_code = ${normalizedCode} LIMIT 1
  `) as UserRow[];

  if (existing.length === 0) {
    throw new Error(`Pengguna dengan ID "${normalizedCode}" tidak ditemukan.`);
  }

  const current = existing[0];
  const nextTotal = Math.max(
    Number(current.used_count),
    Number(current.total_quota) + amount
  );
  const nextPaid =
    amount > 0
      ? Number(current.paid_quota_added) + amount
      : Number(current.paid_quota_added);
  const nextBlocked =
    typeof options.setBlocked === "boolean"
      ? options.setBlocked
      : amount > 0
      ? false
      : Boolean(current.is_blocked);
  const nextNote = note !== null ? note : current.note;

  const updated = (await sql`
    UPDATE app_users
    SET total_quota = ${nextTotal},
        paid_quota_added = ${nextPaid},
        is_blocked = ${nextBlocked},
        note = ${nextNote},
        updated_at = NOW()
    WHERE user_code = ${normalizedCode}
    RETURNING *
  `) as UserRow[];

  if (amount !== 0) {
    await sql`
      INSERT INTO quota_transactions (user_code, delta, reason, reference)
      VALUES (${normalizedCode}, ${amount}, 'admin_topup', ${note})
    `;
  }

  return toAdminUser(updated[0]);
}

export async function adminGetOverview(search?: string): Promise<AdminOverviewData> {
  const query = search?.trim() || "";

  if (!isPostgresConfigured()) {
    const allUsers = Array.from(memUsersByCode.values())
      .map(toAdminUser)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const filteredUsers = query
      ? allUsers.filter(
          (u) =>
            u.userCode.toLowerCase().includes(query.toLowerCase()) ||
            (u.note || "").toLowerCase().includes(query.toLowerCase())
        )
      : allUsers;
    const allVouchers = Array.from(memVouchers.values())
      .map(toVoucherRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      stats: {
        totalUsers: allUsers.length,
        lockedUsers: allUsers.filter((u) => u.isLocked).length,
        totalAiUses: allUsers.reduce((acc, u) => acc + u.usedCount, 0),
        activeVouchers: allVouchers.filter((v) => !v.redeemedAt).length,
        redeemedVouchers: allVouchers.filter((v) => Boolean(v.redeemedAt)).length,
        freeQuotaLimit: getFreeQuotaLimit(),
        whatsappNumber: getWhatsappAdminNumber(),
        storageMode: "memory",
      },
      users: filteredUsers.slice(0, 100),
      vouchers: allVouchers.slice(0, 100),
    };
  }

  await ensureSchema();
  const sql = getSql();

  const [userStatsRows, voucherStatsRows, userRows, voucherRows] =
    await Promise.all([
      sql`
        SELECT
          COUNT(*)::int AS total_users,
          COUNT(*) FILTER (WHERE is_blocked = true OR used_count >= total_quota)::int AS locked_users,
          COALESCE(SUM(used_count), 0)::int AS total_ai_uses
        FROM app_users
      `,
      sql`
        SELECT
          COUNT(*) FILTER (WHERE redeemed_at IS NULL)::int AS active_vouchers,
          COUNT(*) FILTER (WHERE redeemed_at IS NOT NULL)::int AS redeemed_vouchers
        FROM vouchers
      `,
      query
        ? sql`
            SELECT * FROM app_users
            WHERE user_code ILIKE ${`%${query}%`}
               OR COALESCE(note, '') ILIKE ${`%${query}%`}
            ORDER BY updated_at DESC
            LIMIT 100
          `
        : sql`
            SELECT * FROM app_users
            ORDER BY updated_at DESC
            LIMIT 100
          `,
      sql`
        SELECT * FROM vouchers
        ORDER BY created_at DESC
        LIMIT 100
      `,
    ]);

  const uStat = (userStatsRows as Array<Record<string, number>>)[0] ?? {};
  const vStat = (voucherStatsRows as Array<Record<string, number>>)[0] ?? {};

  return {
    stats: {
      totalUsers: Number(uStat.total_users) || 0,
      lockedUsers: Number(uStat.locked_users) || 0,
      totalAiUses: Number(uStat.total_ai_uses) || 0,
      activeVouchers: Number(vStat.active_vouchers) || 0,
      redeemedVouchers: Number(vStat.redeemed_vouchers) || 0,
      freeQuotaLimit: getFreeQuotaLimit(),
      whatsappNumber: getWhatsappAdminNumber(),
      storageMode: "postgres",
    },
    users: (userRows as UserRow[]).map(toAdminUser),
    vouchers: (voucherRows as VoucherRow[]).map(toVoucherRecord),
  };
}
