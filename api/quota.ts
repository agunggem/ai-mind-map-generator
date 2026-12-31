import { resolveUserIdentity } from "../server/quotaStore.js";
import { getClientKeyFromHeaders } from "../server/rateLimiter.js";

export async function GET(request: Request): Promise<Response> {
  try {
    const clientIp = getClientKeyFromHeaders(request.headers);
    const identity = await resolveUserIdentity(
      request.headers.get("cookie"),
      clientIp
    );

    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      "X-RateLimit-Limit": String(identity.status.totalQuota),
      "X-RateLimit-Remaining": String(identity.status.remainingQuota),
    };
    if (identity.setCookieHeader) {
      headers["Set-Cookie"] = identity.setCookieHeader;
    }

    return Response.json(identity.status, { headers });
  } catch (error) {
    console.error("Error fetching user quota:", error);
    return Response.json(
      { error: "Gagal memuat status kuota pengguna." },
      { status: 500 }
    );
  }
}
