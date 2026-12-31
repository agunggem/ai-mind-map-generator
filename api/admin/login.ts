import {
  buildAdminCookieHeader,
  buildClearAdminCookieHeader,
  createAdminSessionToken,
  isAdminConfigured,
  verifyAdminPassword,
} from "../../server/adminAuth.js";

export async function POST(request: Request): Promise<Response> {
  if (!isAdminConfigured()) {
    return Response.json(
      { error: "ADMIN_SECRET belum dikonfigurasi pada environment variables server." },
      { status: 503 }
    );
  }

  let body: { password?: unknown } | undefined;
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return Response.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400 }
    );
  }

  if (typeof body?.password !== "string" || !verifyAdminPassword(body.password)) {
    return Response.json(
      { error: "Password admin salah." },
      { status: 401 }
    );
  }

  const token = createAdminSessionToken();
  return Response.json(
    { ok: true, token },
    {
      status: 200,
      headers: {
        "Set-Cookie": buildAdminCookieHeader(token),
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function DELETE(): Promise<Response> {
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Set-Cookie": buildClearAdminCookieHeader(),
        "Cache-Control": "no-store",
      },
    }
  );
}
