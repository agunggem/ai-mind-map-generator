import { metric } from "@vercel/functions";
import { redeemVoucherForUser } from "../server/quotaStore.js";
import { getClientKeyFromHeaders } from "../server/rateLimiter.js";

export async function POST(request: Request): Promise<Response> {
  let body: { code?: unknown } | undefined;
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return Response.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400 }
    );
  }

  if (typeof body?.code !== "string" || !body.code.trim()) {
    return Response.json(
      { error: "Masukkan kode voucher terlebih dahulu." },
      { status: 400 }
    );
  }

  try {
    const clientIp = getClientKeyFromHeaders(request.headers);
    const result = await redeemVoucherForUser(
      request.headers.get("cookie"),
      clientIp,
      body.code
    );

    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
    };
    if (result.setCookieHeader) {
      headers["Set-Cookie"] = result.setCookieHeader;
    }

    if (!result.ok) {
      metric("voucher.redeemed", 1, { outcome: "invalid" });
      return Response.json(
        { error: result.message, quota: result.status },
        { status: 400, headers }
      );
    }

    metric("voucher.redeemed", 1, { outcome: "success" });
    return Response.json(
      {
        ok: true,
        message: result.message,
        addedQuota: result.addedQuota,
        quota: result.status,
      },
      { status: 200, headers }
    );
  } catch (error) {
    console.error("Error redeeming voucher:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat memverifikasi kode voucher." },
      { status: 500 }
    );
  }
}
