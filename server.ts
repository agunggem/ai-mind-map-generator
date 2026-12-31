import dotenv from "dotenv";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import {
  buildAdminCookieHeader,
  buildClearAdminCookieHeader,
  createAdminSessionToken,
  isAdminConfigured,
  isRequestAdminAuthorized,
  verifyAdminPassword,
} from "./server/adminAuth.js";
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
  adminCreateVouchers,
  adminGetOverview,
  adminTopUpUser,
  consumeUserQuota,
  isPostgresConfigured,
  redeemVoucherForUser,
  refundUserQuota,
  resolveUserIdentity,
} from "./server/quotaStore.js";
import {
  getClientKey,
  getSharedRateLimiters,
  requiresAiForDocument,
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

async function createApp() {
  const app = express();
  const { aiLimiter, uploadLimiter } = getSharedRateLimiters();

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
      databaseConfigured: isPostgresConfigured(),
      maxUploadBytes: getUploadMaxBytes(),
      directUploadMaxBytes: getDirectUploadMaxBytes(),
      blobUploadEnabled: isBlobUploadEnabled(),
    });
  });

  app.get("/api/quota", async (req: Request, res: Response) => {
    try {
      const clientKey = getClientKey(req);
      const identity = await resolveUserIdentity(req.headers.cookie, clientKey);
      if (identity.setCookieHeader) {
        res.setHeader("Set-Cookie", identity.setCookieHeader);
      }
      res.setHeader("X-RateLimit-Limit", String(identity.status.totalQuota));
      res.setHeader("X-RateLimit-Remaining", String(identity.status.remainingQuota));
      res.setHeader("Cache-Control", "no-store");
      res.json(identity.status);
    } catch (error) {
      console.error("Error fetching user quota:", error);
      res.status(500).json({ error: "Gagal memuat status kuota pengguna." });
    }
  });

  app.post("/api/redeem", async (req: Request, res: Response) => {
    const body = req.body as { code?: unknown } | undefined;
    if (typeof body?.code !== "string" || !body.code.trim()) {
      res.status(400).json({ error: "Masukkan kode voucher terlebih dahulu." });
      return;
    }

    try {
      const clientKey = getClientKey(req);
      const result = await redeemVoucherForUser(
        req.headers.cookie,
        clientKey,
        body.code
      );
      if (result.setCookieHeader) {
        res.setHeader("Set-Cookie", result.setCookieHeader);
      }
      if (!result.ok) {
        res.status(400).json({ error: result.message, quota: result.status });
        return;
      }
      res.json({
        ok: true,
        message: result.message,
        addedQuota: result.addedQuota,
        quota: result.status,
      });
    } catch (error) {
      console.error("Error redeeming voucher:", error);
      res.status(500).json({ error: "Gagal memverifikasi kode voucher." });
    }
  });

  app.post("/api/admin/login", (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(503).json({
        error: "ADMIN_SECRET belum dikonfigurasi pada environment variables.",
      });
      return;
    }
    const body = req.body as { password?: unknown } | undefined;
    if (typeof body?.password !== "string" || !verifyAdminPassword(body.password)) {
      res.status(401).json({ error: "Password admin salah." });
      return;
    }
    const token = createAdminSessionToken();
    res.setHeader("Set-Cookie", buildAdminCookieHeader(token));
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, token });
  });

  app.delete("/api/admin/login", (_req: Request, res: Response) => {
    res.setHeader("Set-Cookie", buildClearAdminCookieHeader());
    res.json({ ok: true });
  });

  app.get("/api/admin/overview", async (req: Request, res: Response) => {
    if (!isRequestAdminAuthorized(req.headers)) {
      res.status(401).json({ error: "Unauthorized." });
      return;
    }
    try {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const overview = await adminGetOverview(q);
      res.setHeader("Cache-Control", "no-store");
      res.json(overview);
    } catch (error) {
      console.error("Admin overview error:", error);
      res.status(500).json({ error: "Gagal memuat data dashboard admin." });
    }
  });

  app.post("/api/admin/topup", async (req: Request, res: Response) => {
    if (!isRequestAdminAuthorized(req.headers)) {
      res.status(401).json({ error: "Unauthorized." });
      return;
    }
    const body = req.body as {
      userCode?: unknown;
      amount?: unknown;
      note?: unknown;
      setBlocked?: unknown;
    };
    try {
      const user = await adminTopUpUser({
        userCode: String(body?.userCode || ""),
        amount: Number(body?.amount ?? 0),
        note: typeof body?.note === "string" ? body.note : undefined,
        setBlocked:
          typeof body?.setBlocked === "boolean" ? body.setBlocked : undefined,
      });
      res.json({ ok: true, user });
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error
            ? error.message
            : "Gagal memperbarui kuota pengguna.",
      });
    }
  });

  app.post("/api/admin/vouchers", async (req: Request, res: Response) => {
    if (!isRequestAdminAuthorized(req.headers)) {
      res.status(401).json({ error: "Unauthorized." });
      return;
    }
    const body = req.body as {
      quotaAmount?: unknown;
      count?: unknown;
      note?: unknown;
    };
    try {
      const vouchers = await adminCreateVouchers({
        quotaAmount: Number(body?.quotaAmount ?? 0),
        count: body?.count !== undefined ? Number(body.count) : 1,
        note: typeof body?.note === "string" ? body.note : undefined,
      });
      res.json({ ok: true, vouchers });
    } catch (error) {
      res.status(400).json({
        error:
          error instanceof Error ? error.message : "Gagal membuat voucher.",
      });
    }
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
      let consumedUserCode: string | null = null;

      if (needsAi) {
        if (!aiLimiter.tryAcquireConcurrency(clientKey)) {
          res.status(429).json({
            error:
              "Masih ada proses AI yang sedang berjalan dari perangkat Anda. Tunggu proses sebelumnya selesai.",
          });
          return;
        }

        const quotaCheck = await consumeUserQuota(
          req.headers.cookie,
          clientKey,
          "convert_ai"
        );
        if (quotaCheck.setCookieHeader) {
          res.setHeader("Set-Cookie", quotaCheck.setCookieHeader);
        }
        if (!quotaCheck.allowed) {
          aiLimiter.releaseConcurrency(clientKey);
          res.status(402).json({
            error: quotaCheck.reason,
            code: "QUOTA_EXCEEDED",
            quota: quotaCheck.status,
          });
          return;
        }
        consumedUserCode = quotaCheck.status.userCode;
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
        if (consumedUserCode) {
          await refundUserQuota(consumedUserCode, "refund_convert_error");
        }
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
      });
      return;
    }

    const quotaCheck = await consumeUserQuota(
      req.headers.cookie,
      clientKey,
      "mindmap"
    );
    if (quotaCheck.setCookieHeader) {
      res.setHeader("Set-Cookie", quotaCheck.setCookieHeader);
    }

    if (!quotaCheck.allowed) {
      aiLimiter.releaseConcurrency(clientKey);
      res.status(402).json({
        error: quotaCheck.reason,
        code: "QUOTA_EXCEEDED",
        quota: quotaCheck.status,
      });
      return;
    }

    const userCode = quotaCheck.status.userCode;
    const sse = startExpressSseStream(res);

    try {
      const { mindMap } = await generateMindMap(validation.text);
      sse.sendEvent("result", mindMap);
    } catch (error) {
      console.error("Error generating mind map:", error);
      await refundUserQuota(userCode, "refund_mindmap_error");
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
