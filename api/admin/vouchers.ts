import { isRequestAdminAuthorized } from "../../server/adminAuth.js";
import { adminCreateVouchers } from "../../server/quotaStore.js";

export async function POST(request: Request): Promise<Response> {
  if (!isRequestAdminAuthorized(request.headers)) {
    return Response.json(
      { error: "Unauthorized. Silakan login admin terlebih dahulu." },
      { status: 401 }
    );
  }

  let body: {
    quotaAmount?: unknown;
    count?: unknown;
    note?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400 }
    );
  }

  const quotaAmount = Number(body.quotaAmount);
  const count = body.count !== undefined ? Number(body.count) : 1;
  const note = typeof body.note === "string" ? body.note : undefined;

  if (!Number.isFinite(quotaAmount) || quotaAmount < 1 || quotaAmount > 10_000) {
    return Response.json(
      { error: "Jumlah kuota voucher harus antara 1 hingga 10.000." },
      { status: 400 }
    );
  }

  if (!Number.isFinite(count) || count < 1 || count > 20) {
    return Response.json(
      { error: "Jumlah voucher yang dibuat sekaligus harus antara 1 hingga 20." },
      { status: 400 }
    );
  }

  try {
    const vouchers = await adminCreateVouchers({
      quotaAmount,
      count,
      note,
    });
    return Response.json({ ok: true, vouchers });
  } catch (error) {
    console.error("Admin create vouchers error:", error);
    return Response.json(
      { error: "Gagal membuat kode voucher." },
      { status: 500 }
    );
  }
}
