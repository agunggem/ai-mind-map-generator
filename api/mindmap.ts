import { metric } from "@vercel/functions";
import { formatGeminiErrorMessage } from "../server/geminiClient.js";
import {
  generateMindMap,
  validateDocumentText,
} from "../server/mindmapService.js";
import {
  consumeUserQuota,
  refundUserQuota,
} from "../server/quotaStore.js";
import {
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

  const { aiLimiter } = getSharedRateLimiters();
  const clientKey = getClientKeyFromHeaders(request.headers);

  if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
    return Response.json(
      {
        error:
          "Masih ada proses pembuatan mind map yang sedang berjalan dari perangkat Anda. Tunggu sebentar hingga selesai.",
      },
      { status: 429 }
    );
  }

  let quotaCheck;
  try {
    quotaCheck = await consumeUserQuota(
      request.headers.get("cookie"),
      clientKey,
      "mindmap"
    );
  } catch (error) {
    aiLimiter.releaseConcurrency(clientKey);
    console.error("Quota database error:", error);
    return Response.json(
      { error: "Gagal memeriksa kuota pengguna di server. Coba lagi sebentar." },
      { status: 500 }
    );
  }

  const extraHeaders: Record<string, string> = {
    "X-RateLimit-Limit": String(quotaCheck.status.totalQuota),
    "X-RateLimit-Remaining": String(quotaCheck.status.remainingQuota),
  };
  if (quotaCheck.setCookieHeader) {
    extraHeaders["Set-Cookie"] = quotaCheck.setCookieHeader;
  }

  if (!quotaCheck.allowed) {
    aiLimiter.releaseConcurrency(clientKey);
    metric("mindmap.generated", 1, { outcome: "quota_exceeded" });
    return Response.json(
      {
        error: quotaCheck.reason,
        code: "QUOTA_EXCEEDED",
        quota: quotaCheck.status,
      },
      { status: 402, headers: extraHeaders }
    );
  }

  const userCode = quotaCheck.status.userCode;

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
      // Refund quota so users never lose credits on upstream AI failure
      await refundUserQuota(userCode, "refund_mindmap_error");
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
  }, extraHeaders);
}
