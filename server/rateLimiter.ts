import type { Request as ExpressRequest } from "express";

export interface QuotaSnapshot {
  remainingWindow: number;
  limitWindow: number;
  windowMinutes: number;
  remainingDay: number;
  limitDay: number;
  resetAt: string | null;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
  reason?: string;
  snapshot: QuotaSnapshot;
}

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TRACKED_KEYS = 10_000;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function formatWaitTimeIndonesian(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  if (totalSec < 60) {
    return `${totalSec} detik`;
  }
  const totalMin = Math.ceil(totalSec / 60);
  if (totalMin < 60) {
    return `${totalMin} menit`;
  }
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours} jam ${mins} menit` : `${hours} jam`;
}

function readHeader(
  headers: Headers | Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}

export function getClientKeyFromHeaders(
  headers: Headers | Record<string, string | string[] | undefined>,
  fallbackIp?: string
): string {
  const forwarded =
    readHeader(headers, "x-vercel-forwarded-for") ||
    readHeader(headers, "x-forwarded-for") ||
    readHeader(headers, "x-real-ip");

  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.toLowerCase();
  }

  return (fallbackIp || "unknown").trim().toLowerCase();
}

export function getClientKey(req: ExpressRequest): string {
  return getClientKeyFromHeaders(
    req.headers,
    req.ip || req.socket.remoteAddress || "unknown"
  );
}

export function buildRateLimitHeaders(
  snapshot: QuotaSnapshot
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(snapshot.limitDay),
    "X-RateLimit-Remaining": String(snapshot.remainingDay),
  };
  if (snapshot.resetAt) {
    headers["X-RateLimit-Reset"] = snapshot.resetAt;
  }
  return headers;
}

export function requiresAiForDocument(fileName: string, mimeType: string): boolean {
  const lowerName = (fileName || "").toLowerCase();
  const lowerMime = (mimeType || "").toLowerCase();
  const dot = lowerName.lastIndexOf(".");
  const ext = dot >= 0 ? lowerName.slice(dot) : "";

  if (ext === ".pdf" || lowerMime === "application/pdf") {
    return true;
  }
  if (
    ext === ".png" ||
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".webp" ||
    ext === ".gif" ||
    lowerMime.startsWith("image/")
  ) {
    return true;
  }
  return false;
}

export class SlidingWindowLimiter {
  private readonly timestamps = new Map<string, number[]>();
  private readonly activeLeases = new Map<string, number[]>();
  private readonly limitWindow: number;
  private readonly windowMs: number;
  private readonly limitDay: number;
  private readonly maxConcurrent: number;
  private readonly leaseTtlMs: number;

  constructor(options: {
    limitWindow: number;
    windowMs: number;
    limitDay: number;
    maxConcurrent?: number;
    leaseTtlMs?: number;
  }) {
    this.limitWindow = options.limitWindow;
    this.windowMs = options.windowMs;
    this.limitDay = options.limitDay;
    this.maxConcurrent = options.maxConcurrent ?? 2;
    this.leaseTtlMs = options.leaseTtlMs ?? 90_000;

    const cleanup = setInterval(() => this.prune(), TEN_MINUTES_MS);
    cleanup.unref();
  }

  private getRecent(key: string, now: number): number[] {
    const existing = this.timestamps.get(key);
    if (!existing) return [];
    const dayCutoff = now - ONE_DAY_MS;
    const recent = existing.filter((ts) => ts > dayCutoff);
    if (recent.length === 0) {
      this.timestamps.delete(key);
    } else if (recent.length !== existing.length) {
      this.timestamps.set(key, recent);
    }
    return recent;
  }

  private prune() {
    const now = Date.now();
    const dayCutoff = now - ONE_DAY_MS;
    for (const [key, list] of this.timestamps.entries()) {
      const recent = list.filter((ts) => ts > dayCutoff);
      if (recent.length === 0) {
        this.timestamps.delete(key);
      } else {
        this.timestamps.set(key, recent);
      }
    }
  }

  private buildSnapshot(recentDay: number[], now: number): QuotaSnapshot {
    const windowCutoff = now - this.windowMs;
    const recentWindow = recentDay.filter((ts) => ts > windowCutoff);

    const remainingWindow = Math.max(0, this.limitWindow - recentWindow.length);
    const remainingDay = Math.max(0, this.limitDay - recentDay.length);

    let resetAt: string | null = null;
    if (remainingDay === 0 && recentDay.length > 0) {
      resetAt = new Date(recentDay[0] + ONE_DAY_MS).toISOString();
    } else if (remainingWindow === 0 && recentWindow.length > 0) {
      resetAt = new Date(recentWindow[0] + this.windowMs).toISOString();
    }

    return {
      remainingWindow,
      limitWindow: this.limitWindow,
      windowMinutes: Math.round(this.windowMs / 60_000),
      remainingDay,
      limitDay: this.limitDay,
      resetAt,
    };
  }

  getQuota(key: string): QuotaSnapshot {
    const now = Date.now();
    const recentDay = this.getRecent(key, now);
    return this.buildSnapshot(recentDay, now);
  }

  consume(key: string): RateLimitCheckResult {
    const now = Date.now();
    const recentDay = this.getRecent(key, now);
    const windowCutoff = now - this.windowMs;
    const recentWindow = recentDay.filter((ts) => ts > windowCutoff);

    if (recentDay.length >= this.limitDay) {
      const waitMs = Math.max(1000, recentDay[0] + ONE_DAY_MS - now);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(waitMs / 1000),
        reason: `Batas kuota harian Anda (${this.limitDay} permintaan per 24 jam) telah tercapai. Silakan coba lagi dalam ${formatWaitTimeIndonesian(waitMs)}.`,
        snapshot: this.buildSnapshot(recentDay, now),
      };
    }

    if (recentWindow.length >= this.limitWindow) {
      const waitMs = Math.max(1000, recentWindow[0] + this.windowMs - now);
      const mins = Math.round(this.windowMs / 60_000);
      return {
        allowed: false,
        retryAfterSec: Math.ceil(waitMs / 1000),
        reason: `Terlalu banyak permintaan dalam waktu singkat (maksimal ${this.limitWindow} permintaan per ${mins} menit). Silakan coba lagi dalam ${formatWaitTimeIndonesian(waitMs)}.`,
        snapshot: this.buildSnapshot(recentDay, now),
      };
    }

    if (!this.timestamps.has(key) && this.timestamps.size >= MAX_TRACKED_KEYS) {
      const firstKey = this.timestamps.keys().next().value;
      if (firstKey !== undefined) {
        this.timestamps.delete(firstKey);
      }
    }

    const updated = [...recentDay, now];
    this.timestamps.set(key, updated);

    return {
      allowed: true,
      retryAfterSec: 0,
      snapshot: this.buildSnapshot(updated, now),
    };
  }

  tryAcquireConcurrency(key: string): boolean {
    const now = Date.now();
    const cutoff = now - this.leaseTtlMs;
    const active = (this.activeLeases.get(key) ?? []).filter((ts) => ts > cutoff);
    if (active.length >= this.maxConcurrent) {
      this.activeLeases.set(key, active);
      return false;
    }
    active.push(now);
    this.activeLeases.set(key, active);
    return true;
  }

  releaseConcurrency(key: string) {
    const now = Date.now();
    const cutoff = now - this.leaseTtlMs;
    const active = (this.activeLeases.get(key) ?? []).filter((ts) => ts > cutoff);
    if (active.length <= 1) {
      this.activeLeases.delete(key);
    } else {
      active.shift();
      this.activeLeases.set(key, active);
    }
  }
}

export function createRateLimiters() {
  const aiPer10Min = parsePositiveInt(process.env.RATE_LIMIT_AI_PER_10MIN, 3);
  const aiPerDay = parsePositiveInt(process.env.RATE_LIMIT_AI_PER_DAY, 5);
  const globalAiPerDay = parsePositiveInt(
    process.env.RATE_LIMIT_GLOBAL_AI_PER_DAY,
    40
  );
  const uploadPer10Min = parsePositiveInt(
    process.env.RATE_LIMIT_UPLOAD_PER_10MIN,
    15
  );

  const aiLimiter = new SlidingWindowLimiter({
    limitWindow: aiPer10Min,
    windowMs: TEN_MINUTES_MS,
    limitDay: aiPerDay,
    maxConcurrent: 2,
    leaseTtlMs: 90_000,
  });

  const globalAiLimiter = new SlidingWindowLimiter({
    limitWindow: globalAiPerDay,
    windowMs: ONE_DAY_MS,
    limitDay: globalAiPerDay,
    maxConcurrent: 5,
  });

  const uploadLimiter = new SlidingWindowLimiter({
    limitWindow: uploadPer10Min,
    windowMs: TEN_MINUTES_MS,
    limitDay: uploadPer10Min * 8,
    maxConcurrent: 2,
  });

  return { aiLimiter, globalAiLimiter, uploadLimiter };
}

let sharedLimiters: ReturnType<typeof createRateLimiters> | null = null;

export function getSharedRateLimiters() {
  if (!sharedLimiters) {
    sharedLimiters = createRateLimiters();
  }
  return sharedLimiters;
}
