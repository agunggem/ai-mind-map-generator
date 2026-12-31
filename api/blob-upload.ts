import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getUploadMaxBytes, isBlobUploadEnabled } from "../server/config.js";
import {
  getClientKeyFromHeaders,
  getSharedRateLimiters,
} from "../server/rateLimiter.js";

const ALLOWED_PREFIX = "tmp-uploads/";

export async function POST(request: Request): Promise<Response> {
  if (!isBlobUploadEnabled()) {
    return Response.json(
      { error: "Penyimpanan sementara unggahan besar belum dikonfigurasi." },
      { status: 503 }
    );
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return Response.json(
      { error: "Format permintaan upload token tidak valid." },
      { status: 400 }
    );
  }

  if (body?.type === "blob.generate-client-token") {
    const { uploadLimiter } = getSharedRateLimiters();
    const clientKey = getClientKeyFromHeaders(request.headers);
    const uploadCheck = uploadLimiter.consume(clientKey);
    if (!uploadCheck.allowed) {
      return Response.json(
        {
          error: uploadCheck.reason,
          retryAfterSec: uploadCheck.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(uploadCheck.retryAfterSec) },
        }
      );
    }
  }

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(ALLOWED_PREFIX)) {
          throw new Error("Path unggahan sementara tidak diizinkan.");
        }

        return {
          addRandomSuffix: true,
          maximumSizeInBytes: getUploadMaxBytes(),
          validUntil: Date.now() + 5 * 60 * 1000, // 5 minutes
        };
      },
      onUploadCompleted: async () => {
        // Conversion and cleanup are handled synchronously by /api/convert-document
      },
    });

    return Response.json(jsonResponse);
  } catch (error) {
    console.error("Error generating Blob upload token:", error);
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal menyiapkan unggahan berkas besar.",
      },
      { status: 400 }
    );
  }
}
