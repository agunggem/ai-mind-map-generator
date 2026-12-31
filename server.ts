import dotenv from "dotenv";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import {
  getDirectUploadMaxBytes,
  getUploadMaxBytes,
  getUploadMaxMbLabel,
  isBlobUploadEnabled,
} from "./server/config.js";
import { convertDocumentBuffer } from "./server/documentConverter.js";
import {
  formatGeminiErrorMessage,
  getGeminiClient,
  withRetry,
} from "./server/geminiClient.js";
import {
  generateMindMap,
  validateDocumentText,
} from "./server/mindmapService.js";
import {
  buildRateLimitHeaders,
  getClientKey,
  getSharedRateLimiters,
  requiresAiForDocument,
  type QuotaSnapshot,
} from "./server/rateLimiter.js";
import { startExpressSseStream } from "./server/sse.js";

dotenv.config({ path: ".env.local" });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION =
  process.env.NODE_ENV === "production" || process.argv.includes("--prod");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: getUploadMaxBytes(),
    files: 1,
  },
});

function applyRateLimitHeaders(res: Response, snapshot: QuotaSnapshot) {
  for (const [key, value] of Object.entries(buildRateLimitHeaders(snapshot))) {
    res.setHeader(key, value);
  }
}

async function createApp() {
  const app = express();
  const { aiLimiter, globalAiLimiter, uploadLimiter } = getSharedRateLimiters();

  app.set("trust proxy", 1);

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      status: "ok",
      runtime: "node",
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      maxUploadBytes: getUploadMaxBytes(),
      directUploadMaxBytes: getDirectUploadMaxBytes(),
      blobUploadEnabled: isBlobUploadEnabled(),
    });
  });

  app.get("/api/quota", (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    const snapshot = aiLimiter.getQuota(clientKey);
    applyRateLimitHeaders(res, snapshot);
    res.setHeader("Cache-Control", "no-store");
    res.json(snapshot);
  });

  app.post("/api/convert-document", (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    const uploadCheck = uploadLimiter.consume(clientKey);
    if (!uploadCheck.allowed) {
      res.setHeader("Retry-After", String(uploadCheck.retryAfterSec));
      res.status(429).json({
        error: uploadCheck.reason,
        retryAfterSec: uploadCheck.retryAfterSec,
      });
      return;
    }

    upload.single("file")(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (
          typeof uploadErr === "object" &&
          uploadErr !== null &&
          "code" in uploadErr &&
          (uploadErr as { code?: string }).code === "LIMIT_FILE_SIZE"
        ) {
          res.status(413).json({
            error: `Ukuran berkas melebihi batas maksimum ${getUploadMaxMbLabel()}.`,
          });
          return;
        }
        const msg =
          uploadErr instanceof Error
            ? uploadErr.message
            : "Gagal membaca berkas yang diunggah.";
        res.status(400).json({ error: msg });
        return;
      }

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({
          error:
            "Pilih atau seret berkas dokumen terlebih dahulu untuk dikonversi.",
        });
        return;
      }

      const needsAi = requiresAiForDocument(file.originalname, file.mimetype);
      if (needsAi) {
        if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
          res.status(429).json({
            error:
              "Masih ada proses AI yang sedang berjalan dari perangkat Anda. Tunggu proses sebelumnya selesai.",
            quota: aiLimiter.getQuota(clientKey),
          });
          return;
        }

        if (globalAiLimiter.getQuota("global").remainingDay === 0) {
          aiLimiter.releaseConcurrency(clientKey);
          res.status(429).json({
            error:
              "Kuota harian bersama aplikasi ini sedang penuh. Silakan coba lagi nanti.",
            quota: aiLimiter.getQuota(clientKey),
          });
          return;
        }

        const aiCheck = aiLimiter.consume(clientKey);
        applyRateLimitHeaders(res, aiCheck.snapshot);
        if (!aiCheck.allowed) {
          aiLimiter.releaseConcurrency(clientKey);
          res.setHeader("Retry-After", String(aiCheck.retryAfterSec));
          res.status(429).json({
            error: aiCheck.reason,
            retryAfterSec: aiCheck.retryAfterSec,
            quota: aiCheck.snapshot,
          });
          return;
        }

        globalAiLimiter.consume("global");
      }

      const sse = startExpressSseStream(res);

      try {
        const result = await withRetry(() =>
          convertDocumentBuffer(
            file.buffer,
            file.originalname,
            file.mimetype,
            getGeminiClient
          )
        );
        sse.sendEvent("result", result);
      } catch (error) {
        console.error("Error converting document:", error);
        sse.sendEvent("error", {
          error: formatGeminiErrorMessage(error, "convert"),
        });
      } finally {
        if (needsAi) {
          aiLimiter.releaseConcurrency(clientKey);
        }
        sse.end();
      }
    });
  });

  app.post("/api/mindmap", async (req: Request, res: Response) => {
    const body = req.body as { documentText?: unknown } | undefined;
    const validation = validateDocumentText(body?.documentText);
    if ("error" in validation) {
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    const clientKey = getClientKey(req);
    if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
      res.status(429).json({
        error:
          "Masih ada proses pembuatan mind map yang sedang berjalan dari perangkat Anda. Tunggu sebentar hingga selesai.",
        quota: aiLimiter.getQuota(clientKey),
      });
      return;
    }

    if (globalAiLimiter.getQuota("global").remainingDay === 0) {
      aiLimiter.releaseConcurrency(clientKey);
      res.status(429).json({
        error:
          "Kuota harian bersama aplikasi ini sedang penuh. Silakan coba lagi nanti.",
        quota: aiLimiter.getQuota(clientKey),
      });
      return;
    }

    const aiCheck = aiLimiter.consume(clientKey);
    applyRateLimitHeaders(res, aiCheck.snapshot);

    if (!aiCheck.allowed) {
      aiLimiter.releaseConcurrency(clientKey);
      res.setHeader("Retry-After", String(aiCheck.retryAfterSec));
      res.status(429).json({
        error: aiCheck.reason,
        retryAfterSec: aiCheck.retryAfterSec,
        quota: aiCheck.snapshot,
      });
      return;
    }

    globalAiLimiter.consume("global");

    const sse = startExpressSseStream(res);

    try {
      const { mindMap } = await generateMindMap(validation.text);
      sse.sendEvent("result", mindMap);
    } catch (error) {
      console.error("Error generating mind map:", error);
      sse.sendEvent("error", {
        error: formatGeminiErrorMessage(error, "mindmap"),
      });
    } finally {
      aiLimiter.releaseConcurrency(clientKey);
      sse.end();
    }
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET") {
        next();
        return;
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `Server listening on http://localhost:${PORT} (${IS_PRODUCTION ? "production" : "development"})`
    );
  });
}

createApp().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
