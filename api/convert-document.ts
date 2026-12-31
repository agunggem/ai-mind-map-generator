import { del, get } from "@vercel/blob";
import { metric } from "@vercel/functions";
import {
  getUploadMaxBytes,
  getUploadMaxMbLabel,
  isBlobUploadEnabled,
} from "../server/config.js";
import { convertDocumentBuffer } from "../server/documentConverter.js";
import {
  formatGeminiErrorMessage,
  getGeminiClient,
  withRetry,
} from "../server/geminiClient.js";
import {
  consumeUserQuota,
  refundUserQuota,
} from "../server/quotaStore.js";
import {
  getClientKeyFromHeaders,
  getSharedRateLimiters,
  requiresAiForDocument,
} from "../server/rateLimiter.js";
import { createSseResponse } from "../server/sse.js";

const ALLOWED_BLOB_PREFIX = "tmp-uploads/";

async function readStreamToBuffer(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(
          `Ukuran berkas melebihi batas maksimum ${getUploadMaxMbLabel()}.`
        );
      }
      chunks.push(Buffer.from(value));
    }
  }

  return Buffer.concat(chunks);
}

export async function POST(request: Request): Promise<Response> {
  const { aiLimiter, uploadLimiter } = getSharedRateLimiters();
  const clientKey = getClientKeyFromHeaders(request.headers);
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const maxBytes = getUploadMaxBytes();

  let buffer: Buffer;
  let fileName = "dokumen";
  let mimeType = "";
  let blobPathnameToDelete: string | null = null;

  const cleanupBlob = async () => {
    if (!blobPathnameToDelete) return;
    const target = blobPathnameToDelete;
    blobPathnameToDelete = null;
    try {
      await del(target);
    } catch (cleanupErr) {
      console.error("Failed to delete temporary blob:", target, cleanupErr);
    }
  };

  if (contentType.includes("application/json")) {
    if (!isBlobUploadEnabled()) {
      return Response.json(
        { error: "Konversi lewat penyimpanan sementara belum aktif." },
        { status: 400 }
      );
    }

    let body: {
      blobPathname?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
    };
    try {
      body = (await request.json()) as {
        blobPathname?: unknown;
        fileName?: unknown;
        mimeType?: unknown;
      };
    } catch {
      return Response.json(
        { error: "Format permintaan JSON tidak valid." },
        { status: 400 }
      );
    }

    if (
      typeof body.blobPathname !== "string" ||
      !body.blobPathname.startsWith(ALLOWED_BLOB_PREFIX) ||
      body.blobPathname.includes("..")
    ) {
      return Response.json(
        { error: "Referensi berkas unggahan sementara tidak valid." },
        { status: 400 }
      );
    }

    blobPathnameToDelete = body.blobPathname;
    fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : body.blobPathname.slice(ALLOWED_BLOB_PREFIX.length);
    mimeType = typeof body.mimeType === "string" ? body.mimeType : "";

    try {
      const blobResult = await get(body.blobPathname, {
        access: "private",
        useCache: false,
      });

      if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
        await cleanupBlob();
        return Response.json(
          { error: "Berkas sementara tidak ditemukan. Silakan unggah ulang." },
          { status: 404 }
        );
      }

      if (!mimeType && blobResult.blob.contentType) {
        mimeType = blobResult.blob.contentType;
      }

      buffer = await readStreamToBuffer(blobResult.stream, maxBytes);
      if (buffer.length === 0) {
        await cleanupBlob();
        return Response.json(
          { error: "Berkas yang diunggah kosong." },
          { status: 400 }
        );
      }
    } catch (error) {
      await cleanupBlob();
      console.error("Error reading uploaded blob:", error);
      const message =
        error instanceof Error
          ? error.message
          : "Gagal membaca berkas dari penyimpanan sementara.";
      const status = message.includes("batas maksimum") ? 413 : 500;
      return Response.json({ error: message }, { status });
    }
  } else {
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
        {
          error:
            "Gagal membaca berkas yang diunggah. Pastikan format multipart/form-data valid.",
        },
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

    if (fileEntry.size > maxBytes) {
      return Response.json(
        {
          error: `Ukuran berkas melebihi batas maksimum ${getUploadMaxMbLabel()}.`,
        },
        { status: 413 }
      );
    }

    fileName = fileEntry.name || "dokumen";
    mimeType = fileEntry.type || "";
    buffer = Buffer.from(await fileEntry.arrayBuffer());
  }

  const needsAi = requiresAiForDocument(fileName, mimeType);
  const extraHeaders: Record<string, string> = {};
  let consumedUserCode: string | null = null;

  if (needsAi) {
    let quotaCheck;
    try {
      quotaCheck = await consumeUserQuota(
        request.headers.get("cookie"),
        clientKey,
        "convert_ai"
      );
    } catch (error) {
      await cleanupBlob();
      console.error("Quota database error:", error);
      return Response.json(
        { error: "Gagal memeriksa kuota pengguna di server. Coba lagi sebentar." },
        { status: 500 }
      );
    }

    extraHeaders["X-RateLimit-Limit"] = String(quotaCheck.status.totalQuota);
    extraHeaders["X-RateLimit-Remaining"] = String(
      quotaCheck.status.remainingQuota
    );
    if (quotaCheck.setCookieHeader) {
      extraHeaders["Set-Cookie"] = quotaCheck.setCookieHeader;
    }

    if (!quotaCheck.allowed) {
      await cleanupBlob();
      metric("document.converted", 1, { outcome: "quota_exceeded" });
      return Response.json(
        {
          error: quotaCheck.reason,
          code: "QUOTA_EXCEEDED",
          quota: quotaCheck.status,
        },
        { status: 402, headers: extraHeaders }
      );
    }

    consumedUserCode = quotaCheck.status.userCode;

    if (!aiLimiter.tryAcquireConcurrency(consumedUserCode)) {
      await refundUserQuota(consumedUserCode, "refund_concurrent_limit");
      await cleanupBlob();
      return Response.json(
        {
          error:
            "Masih ada proses AI yang sedang berjalan dari perangkat Anda. Tunggu proses sebelumnya selesai.",
        },
        { status: 429, headers: extraHeaders }
      );
    }
  }

  return createSseResponse(
    async (sendEvent) => {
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
        if (consumedUserCode) {
          await refundUserQuota(consumedUserCode, "refund_convert_error");
        }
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
        await cleanupBlob();
      }
    },
    extraHeaders,
    () => {
      if (consumedUserCode) {
        aiLimiter.releaseConcurrency(consumedUserCode);
      }
    }
  );
}
