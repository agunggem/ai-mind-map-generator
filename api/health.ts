import {
  getDirectUploadMaxBytes,
  getUploadMaxBytes,
  isBlobUploadEnabled,
  IS_VERCEL,
} from "../server/config.js";

export async function GET(): Promise<Response> {
  return Response.json(
    {
      status: "ok",
      runtime: IS_VERCEL ? "vercel" : "node",
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      maxUploadBytes: getUploadMaxBytes(),
      directUploadMaxBytes: getDirectUploadMaxBytes(),
      blobUploadEnabled: isBlobUploadEnabled(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
