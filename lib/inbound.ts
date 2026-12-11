import { Webhook } from "svix";
import { z } from "zod";
import { publicUrl, urlIdentity } from "./domain";
import { linksOnPage } from "./sources";
import { blankObservation, reconcile } from "./reconcile";
import type { ArchiveStore } from "./storage";

export function inboundSettings() {
  const { RESEND_API_KEY: apiKey, RESEND_WEBHOOK_SECRET: secret, ARCHIVE_INBOUND_ADDRESS: inbox,
    ARCHIVE_INBOUND_ALLOWED_FROM: sender, ARCHIVE_SCHEDULER_OWNER_ID: owner } = process.env;
  return apiKey && secret && inbox && sender && owner ? { apiKey, secret, inbox: inbox.toLowerCase(), sender: sender.toLowerCase(), owner } : null;
}

const address = (value: string) => (value.match(/<([^<>]+)>$/)?.[1] ?? value).trim().toLowerCase();
const eventSchema = z.object({
  type: z.literal("email.received"), data: z.object({ email_id: z.uuid(), from: z.string(), to: z.array(z.string()) }),
});
const messageSchema = z.object({
  from: z.string(), to: z.array(z.string()), received_for: z.array(z.string()).optional(),
  text: z.string().nullable().optional(), html: z.string().nullable().optional(),
  authentication: z.object({ dmarc: z.string() }).nullable().optional(),
});

export function verifyInbound(body: string, headers: Headers, secret: string) {
  new Webhook(secret).verify(body, {
    "svix-id": headers.get("svix-id") ?? "",
    "svix-timestamp": headers.get("svix-timestamp") ?? "",
    "svix-signature": headers.get("svix-signature") ?? "",
  });
  return eventSchema.safeParse(JSON.parse(body));
}

export function linkedInJobs(html: string, plain: string) {
  const isJob = (url: URL) => /(^|\.)linkedin\.com$/i.test(url.hostname) && /^\/(?:comm\/)?jobs\/view\/(?:.*-)?\d+\/?$/.test(url.pathname);
  const links = linksOnPage(html, "https://www.linkedin.com/", isJob, 20);
  for (const value of plain.match(/https?:\/\/[^\s<>"\]]+/g)?.slice(0, 80) ?? []) {
    try {
      const candidate = publicUrl(value.replace(/[),.;]+$/, ""));
      if (isJob(new URL(candidate))) links.push(candidate);
    } catch { /* Ignore malformed URLs from forwarded emails. */ }
  }
  return [...new Map(links.map(url => [urlIdentity(url), url])).values()].slice(0, 15);
}

export async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number) {
  const reader = body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let output = "", bytes = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) return output + decoder.decode();
      bytes += item.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error("Mensaje demasiado grande.");
      }
      output += decoder.decode(item.value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

export async function ingestAlert(
  store: ArchiveStore, config: NonNullable<ReturnType<typeof inboundSettings>>,
  event: z.infer<typeof eventSchema>, serviceFetch = fetch,
) {
  const { data } = event;
  if (address(data.from) !== config.sender) return 0;
  if ((await store.get(config.owner)).alertReceipts?.includes(data.email_id)) return 0;
  const response = await serviceFetch("https://api.resend.com/emails/receiving/" + data.email_id + "?html_format=cid", {
    headers: { Authorization: "Bearer " + config.apiKey }, signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("No se pudo recuperar la alerta.");
  const message = messageSchema.parse(JSON.parse(await readLimited(response.body, 1_000_000)));
  if (message.authentication?.dmarc !== "pass" || address(message.from) !== config.sender
    || ![...data.to, ...message.to, ...(message.received_for ?? [])].map(address).includes(config.inbox)) return 0;
  const links = linkedInJobs(message.html ?? "", message.text ?? "");
  const at = new Date().toISOString();
  return store.update(config.owner, state => {
    state.alertReceipts ??= [];
    if (state.alertReceipts.includes(data.email_id)) return 0;
    state.alertReceipts = [...state.alertReceipts.slice(-299), data.email_id];
    let added = 0;
    for (const url of links) {
      const found = reconcile(state, {
        ...blankObservation(url), needsReview: true,
        evidence: [{ url, role: "original", title: "Alerta de LinkedIn reenviada", checkedAt: at }],
      }, at);
      added += Number(found.added);
    }
    return added;
  });
}
