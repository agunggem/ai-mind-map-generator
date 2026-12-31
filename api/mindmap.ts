import { metric } from "@vercel/functions";
import { formatGeminiErrorMessage } from "../server/geminiClient.js";
import {
  generateMindMap,
  validateDocumentText,
} from "../server/mindmapService.js";
import {
  buildRateLimitHeaders,
  getClientKeyFromHeaders,
  getSharedRateLimiters,
} from "../server/rateLimiter.js";
import { createSseResponse } from "../server/sse.js";

export async function POST(request: Request): Promise<Response> {
  let body: { documentText?: unknown } | undefined;
  try {
    body = (await request.json()) as { documentText?: unknown };
  } catch {
    return Response.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const validation = validateDocumentText(body?.documentText);
  if ("error" in validation) {
    return Response.json(
      { error: validation.error },
      { status: validation.status }
    );
  }

  const { aiLimiter, globalAiLimiter } = getSharedRateLimiters();
  const clientKey = getClientKeyFromHeaders(request.headers);

  if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
    return Response.json(
      {
        error:
          "Masih ada proses pembuatan mind map yang sedang berjalan dari perangkat Anda. Tunggu sebentar hingga selesai.",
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
  const rateLimitHeaders = buildRateLimitHeaders(aiCheck.snapshot);

  if (!aiCheck.allowed) {
    aiLimiter.releaseConcurrency(clientKey);
    metric("mindmap.generated", 1, { outcome: "rate_limited" });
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

  return createSseResponse(async (sendEvent) => {
    const startedAt = performance.now();
    try {
      const { mindMap, modelUsed } = await generateMindMap(validation.text);
      metric("mindmap.generated", 1, { outcome: "success", model: modelUsed });
      metric("mindmap.duration_ms", performance.now() - startedAt, {
        outcome: "success",
      });
      sendEvent("result", mindMap);
    } catch (error) {
      console.error("Error generating mind map:", error);
      metric("mindmap.generated", 1, { outcome: "error" });
      metric("mindmap.duration_ms", performance.now() - startedAt, {
        outcome: "error",
      });
      sendEvent("error", {
        error: formatGeminiErrorMessage(error, "mindmap"),
      });
    } finally {
      aiLimiter.releaseConcurrency(clientKey);
    }
  }, rateLimitHeaders);
}
