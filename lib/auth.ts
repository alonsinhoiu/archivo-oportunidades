import { cookies, headers } from "next/headers";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { localMode } from "./storage";

export function isLoopback(host: string) {
  return /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  try { return Boolean(origin && host && new URL(origin).host === host); } catch { return false; }
}
export async function currentOwner() {
  const backendUrl = process.env.AMPLIFY_BACKEND_URL;
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!backendUrl && localMode()) {
    const requestHeaders = await headers();
    return isLoopback(requestHeaders.get("host") ?? "") ? "local-owner" : null;
  }
  if (!backendUrl || !publishableKey) return null;
  const auth = createServerAuth({ baseUrl: backendUrl.replace(/\/$/, "") + "/auth", publishableKey, cookies: await cookies() });
  const { data, error } = await auth.getUser();
  return error ? null : data.user?.id ?? null;
}
