import { inboundSettings, ingestAlert, readLimited, verifyInbound } from "../../../lib/inbound";
import { getStore } from "../../../lib/storage";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function POST(request: Request) {
  const config = inboundSettings();
  if (!config) return new Response(null, { status: 404 });
  let data: ReturnType<typeof verifyInbound>;
  try { data = verifyInbound(await readLimited(request.body, 65_000), request.headers, config.secret); }
  catch { return new Response(null, { status: 400 }); }
  if (!data.success) return new Response(null, { status: 204 });
  try {
    const added = await ingestAlert(getStore(), config, data.data);
    return Response.json({ added });
  } catch { return new Response(null, { status: 503 }); }
}
