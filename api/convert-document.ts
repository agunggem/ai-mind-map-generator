import { metric } from "@vercel/functions";
import { getUploadMaxBytes, getUploadMaxMbLabel } from "../server/config.js";
import { convertDocumentBuffer } from "../server/documentConverter.js";
import {
  formatGeminiErrorMessage,
  getGeminiClient,
  withRetry,
} from "../server/geminiClient.js";
import {
  buildRateLimitHeaders,
  getClientKeyFromHeaders,
  getSharedRateLimiters,
  requiresAiForDocument,
} from "../server/rateLimiter.js";
import { createSseResponse } from "../server/sse.js";

export async function POST(request: Request): Promise<Response> {
  const { aiLimiter, globalAiLimiter, uploadLimiter } = getSharedRateLimiters();
  const clientKey = getClientKeyFromHeaders(request.headers);

  const uploadCheck = uploadLimiter.consume(clientKey);
  if (!uploadCheck.allowed) {
    metric("document.converted", 1, { outcome: "rate_limited" });
    return Response.json(
      {
        error: uploadCheck.reason,
        retryAfterSec: uploadCheck.retryAfterSec,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(uploadCheck.retryAfterSec),
        },
      }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    console.error("Error parsing multipart form data:", error);
    return Response.json(
      { error: "Gagal membaca berkas yang diunggah. Pastikan format multipart/form-data valid." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File) || fileEntry.size === 0) {
    return Response.json(
      {
        error:
          "Pilih atau seret berkas dokumen terlebih dahulu untuk dikonversi.",
      },
      { status: 400 }
    );
  }

  const maxBytes = getUploadMaxBytes();
  if (fileEntry.size > maxBytes) {
    return Response.json(
      {
        error: `Ukuran berkas melebihi batas maksimum ${getUploadMaxMbLabel()}.`,
      },
      { status: 413 }
    );
  }

  const fileName = fileEntry.name || "dokumen";
  const mimeType = fileEntry.type || "";
  const needsAi = requiresAiForDocument(fileName, mimeType);
  let rateLimitHeaders: Record<string, string> = {};

  if (needsAi) {
    if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
      return Response.json(
        {
          error:
            "Masih ada proses AI yang sedang berjalan dari perangkat Anda. Tunggu proses sebelumnya selesai.",
          quota: aiLimiter.getQuota(clientKey),
        },
        { status: 429 }
      );
    }

    if (globalAiLimiter.getQuota("global").remainingDay === 0) {
      aiLimiter.releaseConcurrency(clientKey);
      return Response.json(
        {
          error:
            "Kuota harian bersama aplikasi ini sedang penuh. Silakan coba lagi nanti.",
          quota: aiLimiter.getQuota(clientKey),
        },
        { status: 429 }
      );
    }

    const aiCheck = aiLimiter.consume(clientKey);
    rateLimitHeaders = buildRateLimitHeaders(aiCheck.snapshot);
    if (!aiCheck.allowed) {
      aiLimiter.releaseConcurrency(clientKey);
      metric("document.converted", 1, { outcome: "rate_limited" });
      return Response.json(
        {
          error: aiCheck.reason,
          retryAfterSec: aiCheck.retryAfterSec,
          quota: aiCheck.snapshot,
        },
        {
          status: 429,
          headers: {
            ...rateLimitHeaders,
            "Retry-After": String(aiCheck.retryAfterSec),
          },
        }
      );
    }

    globalAiLimiter.consume("global");
  }

  const buffer = Buffer.from(await fileEntry.arrayBuffer());

  return createSseResponse(async (sendEvent) => {
    const startedAt = performance.now();
    try {
      const result = await withRetry(() =>
        convertDocumentBuffer(buffer, fileName, mimeType, getGeminiClient)
      );
      metric("document.converted", 1, {
        outcome: "success",
        method: result.method,
      });
      metric(
        "document.conversion_duration_ms",
        performance.now() - startedAt,
        { outcome: "success", method: result.method }
      );
      sendEvent("result", result);
    } catch (error) {
      console.error("Error converting document:", error);
      metric("document.converted", 1, {
        outcome: "error",
        method: needsAi ? "ai-ocr" : "parser",
      });
      metric(
        "document.conversion_duration_ms",
        performance.now() - startedAt,
        { outcome: "error" }
      );
      sendEvent("error", {
        error: formatGeminiErrorMessage(error, "convert"),
      });
    } finally {
      if (needsAi) {
        aiLimiter.releaseConcurrency(clientKey);
      }
    }
  }, rateLimitHeaders);
}
