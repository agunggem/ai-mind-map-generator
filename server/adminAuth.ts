import crypto from "node:crypto";
import { parseCookieValue } from "./quotaStore.js";

export const ADMIN_COOKIE_NAME = "mm_admin_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function getAdminSecret(): string | null {
  const secret = process.env.ADMIN_SECRET?.trim();
  return secret && secret.length > 0 ? secret : null;
}

export function isAdminConfigured(): boolean {
  return Boolean(getAdminSecret());
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    // Compare against itself to keep timing roughly constant
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminPassword(candidate: string): boolean {
  const secret = getAdminSecret();
  if (!secret || typeof candidate !== "string") return false;
  return timingSafeEquals(candidate.trim(), secret);
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
}

export function createAdminSessionToken(): string {
  const secret = getAdminSecret();
  if (!secret) {
    throw new Error("ADMIN_SECRET belum dikonfigurasi di environment variables.");
  }
  const payload = JSON.stringify({
    role: "admin",
    exp: Date.now() + SESSION_TTL_MS,
  });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifyAdminSessionToken(token: string | null | undefined): boolean {
  const secret = getAdminSecret();
  if (!secret || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64, secret);
  if (!timingSafeEquals(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as { role?: string; exp?: number };
    return (
      parsed.role === "admin" &&
      typeof parsed.exp === "number" &&
      parsed.exp > Date.now()
    );
  } catch {
    return false;
  }
}

export function extractAdminTokenFromHeaders(
  headers: Headers | Record<string, string | string[] | undefined>
): string | null {
  const read = (key: string): string | null => {
    if (headers instanceof Headers) {
      return headers.get(key);
    }
    const val = headers[key] ?? headers[key.toLowerCase()];
    if (Array.isArray(val)) return val[0] ?? null;
    return val ?? null;
  };

  const auth = read("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }

  const cookieHeader = read("cookie");
  return parseCookieValue(cookieHeader, ADMIN_COOKIE_NAME);
}

export function isRequestAdminAuthorized(
  headers: Headers | Record<string, string | string[] | undefined>
): boolean {
  const token = extractAdminTokenFromHeaders(headers);
  return verifyAdminSessionToken(token);
}

export function buildAdminCookieHeader(token: string): string {
  const isSecure =
    Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearAdminCookieHeader(): string {
  const isSecure =
    Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
