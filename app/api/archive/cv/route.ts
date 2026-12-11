import { extractText, getDocumentProxy } from "unpdf";
import { currentOwner, sameOrigin } from "../../../../lib/auth";

export const runtime = "nodejs";
export const maxDuration = 25;
const noStore = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: "Solicitud fuera de Archivo." }, 403);
  if (!await currentOwner()) return answer({ error: "Inicia sesión para revisar el currículum." }, 401);
  // The request contains bytes only. Keep the cap before buffering the body.
  const size = Number(request.headers.get("content-length"));
  if (!Number.isFinite(size) || size <= 0 || size > 4_000_000) return answer({ error: "Usa un archivo de hasta 4 MB." }, 413);
  try {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > 4_000_000) return answer({ error: "Usa un archivo de hasta 4 MB." }, 413);
    const type = request.headers.get("content-type");
    let text: string;
    if (type === "application/pdf" && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") {
      const document = await getDocumentProxy(bytes, { maxImageSize: 4_000_000 });
      try {
        if (document.numPages > 20) return answer({ error: "Usa un currículum de hasta 20 páginas." }, 422);
        text = (await extractText(document, { mergePages: true })).text;
      } finally { await document.loadingTask.destroy(); }
    } else if (type === "text/plain") {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } else return answer({ error: "Elige un PDF con texto o un archivo de texto UTF-8." }, 415);
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
    if (!text) return answer({ error: "No encontré texto. Si el PDF es una imagen, usa una versión con texto." }, 422);
    return answer({ text: text.slice(0, 4_000), truncated: text.length > 4_000 });
  } catch { return answer({ error: "No se pudo leer el archivo. Prueba con otro PDF o un texto." }, 422); }
}
