export const MAX_DOCUMENT_LENGTH = 500_000;
export const MAX_AI_INPUT_LENGTH = 120_000;
export const MAX_TREE_DEPTH = 20;

// Safe threshold below Vercel Functions' 4.5 MB request body ceiling
export const VERCEL_DIRECT_UPLOAD_MAX_BYTES = Math.floor(3.8 * 1024 * 1024);

export const DEFAULT_GEMINI_MODELS = [
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
] as const;

export const IS_VERCEL = Boolean(process.env.VERCEL);

export function isBlobUploadEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function getDirectUploadMaxBytes(): number {
  return IS_VERCEL ? VERCEL_DIRECT_UPLOAD_MAX_BYTES : getUploadMaxBytes();
}

export function getUploadMaxBytes(): number {
  const canUseLargeUpload = !IS_VERCEL || isBlobUploadEnabled();
  const defaultMb = canUseLargeUpload ? 20 : 4;
  const raw = process.env.MAX_UPLOAD_MB;
  if (!raw) return defaultMb * 1024 * 1024;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return defaultMb * 1024 * 1024;
  }
  const cappedMb = canUseLargeUpload
    ? Math.min(parsed, 50)
    : Math.min(parsed, 4.2);
  return Math.floor(cappedMb * 1024 * 1024);
}

export function getUploadMaxMbLabel(): string {
  const mb = getUploadMaxBytes() / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}

export function getConfiguredModels(): string[] {
  const raw = process.env.GEMINI_MODELS;
  if (raw) {
    const models = raw
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    if (models.length > 0) {
      return models;
    }
  }
  return [...DEFAULT_GEMINI_MODELS];
}
