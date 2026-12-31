import {
  buildRateLimitHeaders,
  getClientKeyFromHeaders,
  getSharedRateLimiters,
} from "../server/rateLimiter.js";

export async function GET(request: Request): Promise<Response> {
  const { aiLimiter } = getSharedRateLimiters();
  const clientKey = getClientKeyFromHeaders(request.headers);
  const snapshot = aiLimiter.getQuota(clientKey);

  return Response.json(snapshot, {
    headers: {
      ...buildRateLimitHeaders(snapshot),
      "Cache-Control": "no-store",
    },
  });
}
