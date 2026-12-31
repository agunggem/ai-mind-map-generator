import { isRequestAdminAuthorized } from "../../server/adminAuth.js";
import { adminGetOverview } from "../../server/quotaStore.js";

export async function GET(request: Request): Promise<Response> {
  if (!isRequestAdminAuthorized(request.headers)) {
    return Response.json(
      { error: "Unauthorized. Silakan login admin terlebih dahulu." },
      { status: 401 }
    );
  }

  try {
    const url = new URL(request.url);
    const search = url.searchParams.get("q") || undefined;
    const overview = await adminGetOverview(search);
    return Response.json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Admin overview error:", error);
    return Response.json(
      { error: "Gagal memuat data dashboard admin." },
      { status: 500 }
    );
  }
}
