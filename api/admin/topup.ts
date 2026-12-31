import { isRequestAdminAuthorized } from "../../server/adminAuth.js";
import { adminTopUpUser } from "../../server/quotaStore.js";

export async function POST(request: Request): Promise<Response> {
  if (!isRequestAdminAuthorized(request.headers)) {
    return Response.json(
      { error: "Unauthorized. Silakan login admin terlebih dahulu." },
      { status: 401 }
    );
  }

  let body: {
    userCode?: unknown;
    amount?: unknown;
    note?: unknown;
    setBlocked?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400 }
    );
  }

  const userCode = typeof body.userCode === "string" ? body.userCode : "";
  const amount = typeof body.amount === "number" ? body.amount : Number(body.amount ?? 0);
  const note = typeof body.note === "string" ? body.note : undefined;
  const setBlocked =
    typeof body.setBlocked === "boolean" ? body.setBlocked : undefined;

  if (!userCode.trim()) {
    return Response.json(
      { error: "ID Pengguna (contoh: USR-XXXXXX) wajib diisi." },
      { status: 400 }
    );
  }

  if (!Number.isFinite(amount)) {
    return Response.json(
      { error: "Jumlah kuota harus berupa angka yang valid." },
      { status: 400 }
    );
  }

  try {
    const user = await adminTopUpUser({
      userCode,
      amount,
      note,
      setBlocked,
    });
    return Response.json({ ok: true, user });
  } catch (error) {
    console.error("Admin top-up error:", error);
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal memperbarui kuota pengguna.",
      },
      { status: 400 }
    );
  }
}
