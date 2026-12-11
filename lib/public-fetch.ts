import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";
import { publicUrl } from "./domain";

export function globallyRoutable(address: string) {
  try { return ipaddr.process(address).range() === "unicast"; } catch { return false; }
}

export class NonPublicTargetError extends Error {}

const LIMIT = 2_000_000;
export async function getPublicPage(input: string, redirects = 0): Promise<{ url: string; text: string }> {
  const target = new URL(publicUrl(input));
  // Canonical keys ignore trailing slashes, but the HTTP request must preserve a publisher's redirect target.
  if (new URL(input.trim()).pathname.endsWith("/") && !target.pathname.endsWith("/")) target.pathname += "/";
  if (redirects > 4) throw new Error("Demasiadas redirecciones.");
  // LinkedIn enters through user-provided links/alerts; the app does not automate access to its site.
  if (/(^|\.)linkedin\.com$/.test(target.hostname)) throw new Error("Verificación directa de LinkedIn no disponible.");
  const answers = await lookup(target.hostname, { all: true });
  if (!answers.length || answers.some(a => !globallyRoutable(a.address))) throw new NonPublicTargetError("Destino no público.");
  const transport = target.protocol === "https:" ? https : http;
  const { first } = { first: answers.find(a => a.family === 4) ?? answers[0] };
  const response = await new Promise<{ status: number; location?: string; text: string }>((resolve, reject) => {
    const req = transport.request(target, {
      lookup: (_, options, callback) => {
        if (options.all) callback(null, [first]);
        else callback(null, first.address, first.family);
      },
      headers: { "User-Agent": "Archivo-Oportunidades/0.1 (public job and event notices)", Accept: "text/html, application/json;q=0.9, text/plain;q=0.8" },
      signal: AbortSignal.timeout(12_000),
    }, res => {
      const status = res.statusCode ?? 500;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume();
        resolve({ status, location: res.headers.location, text: "" });
        return;
      }
      if (status !== 200 || !/html|json|text\/plain|xml/i.test(res.headers["content-type"] ?? "")) {
        res.resume();
        reject(new Error("Fuente no disponible para verificación directa (" + status + ")."));
        return;
      }
      let bytes = 0;
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > LIMIT) res.destroy(new Error("La página supera el límite de lectura."));
        else chunks.push(chunk);
      });
      res.on("end", () => resolve({ status, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });
  if (response.location) return getPublicPage(new URL(response.location, target).href, redirects + 1);
  return { url: target.toString(), text: response.text };
}
