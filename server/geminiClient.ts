import { GoogleGenAI } from "@google/genai";
import { getConfiguredModels } from "./config.js";

let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

const rateLimitedUntil = new Map<string, number>();
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in .env.local (local) or Vercel Project Settings > Environment Variables."
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }

  if (!aiClient || cachedApiKey !== apiKey) {
    aiClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return aiClient;
}

export function getOrderedModels(): string[] {
  const models = getConfiguredModels();
  const now = Date.now();
  const available = models.filter((m) => (rateLimitedUntil.get(m) ?? 0) <= now);
  const cooling = models.filter((m) => (rateLimitedUntil.get(m) ?? 0) > now);
  return [...available, ...cooling];
}

export function markModelRateLimited(model: string): void {
  rateLimitedUntil.set(model, Date.now() + RATE_LIMIT_COOLDOWN_MS);
}

export function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null) {
    const rec = error as Record<string, unknown>;
    if (typeof rec.status === "number") return rec.status;
    if (typeof rec.statusCode === "number") return rec.statusCode;
    if (rec.name === "RateLimitError") return 429;
  }
  if (error instanceof Error) {
    if (/\b429\b|RESOURCE_EXHAUSTED|RateLimitError|Rate limit/i.test(error.message)) {
      return 429;
    }
    if (/\b403\b|PERMISSION_DENIED/i.test(error.message)) {
      return 403;
    }
    if (/\b401\b|UNAUTHENTICATED/i.test(error.message)) {
      return 401;
    }
    if (/\b400\b|API_KEY_INVALID/i.test(error.message)) {
      return 400;
    }
  }
  return undefined;
}

export function isRetryableError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status !== undefined) {
    return status >= 500;
  }
  return false;
}

export async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries && isRetryableError(error)) {
        const delayMs = 600 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export function formatGeminiErrorMessage(
  error: unknown,
  context: "mindmap" | "convert"
): string {
  const status = getErrorStatus(error);
  const message =
    error instanceof Error
      ? error.message
      : context === "convert"
      ? "Gagal mengonversi dokumen ke teks Markdown."
      : "An unknown error occurred while generating the mind map.";

  if (status === 400 || status === 401 || status === 403) {
    return context === "convert"
      ? "Tidak dapat memproses dokumen dengan AI. Pastikan GEMINI_API_KEY valid dan sudah dikonfigurasi di environment variables."
      : "Unable to authorize the Gemini API request. Please verify that GEMINI_API_KEY is valid in your environment variables.";
  }

  if (status === 429) {
    return context === "convert"
      ? "Batas penggunaan Gemini API tercapai saat mengonversi dokumen. Tunggu sebentar lalu coba lagi."
      : "Kuota Gemini API sedang tercapai. Tunggu sebentar hingga kuota direset atau gunakan API key dengan tier lebih tinggi.";
  }

  return context === "convert"
    ? message
    : `Failed to generate or parse mind map from AI. Reason: ${message}`;
}
