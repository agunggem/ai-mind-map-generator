export const MAX_DOCUMENT_LENGTH = 500_000;
export const MAX_AI_INPUT_LENGTH = 120_000;
export const MAX_TREE_DEPTH = 20;

export const DEFAULT_GEMINI_MODELS = [
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
] as const;

export const IS_VERCEL = Boolean(process.env.VERCEL);

export function getUploadMaxBytes(): number {
  const defaultMb = IS_VERCEL ? 4 : 20;
  const raw = process.env.MAX_UPLOAD_MB;
  if (!raw) return defaultMb * 1024 * 1024;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return defaultMb * 1024 * 1024;
  }
  // Vercel Functions enforce a 4.5 MB request body ceiling
  const cappedMb = IS_VERCEL ? Math.min(parsed, 4.2) : Math.min(parsed, 50);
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
