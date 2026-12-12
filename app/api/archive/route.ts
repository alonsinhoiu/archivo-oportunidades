import { z } from "zod";
import { currentOwner, sameOrigin } from "../../../lib/auth";
import { CADENCE_MAX, CADENCE_MIN, decisions } from "../../../lib/domain";
import { sources } from "../../../lib/discovery";
import { changePublication, createInvite, importLink, makeDraft, revokeInvite, runDiscovery, summarizeEntry, updateCadence, updateEntry, updateProfile } from "../../../lib/engine";
import { inboundSettings } from "../../../lib/inbound";
import { getStore } from "../../../lib/storage";

export const runtime = "nodejs";
export const maxDuration = 60;

const uuid = z.uuid();
const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("import"), url: z.string().max(2000) }),
  z.object({ type: z.literal("search") }),
  z.object({ type: z.literal("update"), id: uuid, decision: z.enum(decisions).optional(), note: z.string().max(3000).optional(), draft: z.string().max(3000).optional() }),
  z.object({ type: z.literal("publish"), id: uuid, publish: z.boolean() }),
  z.object({ type: z.literal("draft"), id: uuid, language: z.enum(["es", "pt"]) }),
  z.object({ type: z.literal("summarize"), id: uuid }),
  z.object({ type: z.literal("invite"), email: z.string().trim().email().max(320) }),
  z.object({ type: z.literal("revoke"), id: uuid }),
  z.object({ type: z.literal("profile"), name: z.string().trim().min(1).max(100), residence: z.enum(["", "CL", "BR", "OTHER"]), languages: z.array(z.string().trim().min(1).max(40)).max(8), fields: z.string().max(4000) }),
  z.object({ type: z.literal("cadence"), fast: z.number().int().min(CADENCE_MIN).max(CADENCE_MAX).optional(), standard: z.number().int().min(CADENCE_MIN).max(CADENCE_MAX).optional() }),
]);

const headers = { "Cache-Control": "private, no-store" };
const respond = (body: unknown, status = 200) => Response.json(body, { status, headers });

export async function GET() {
  const owner = await currentOwner();
  if (!owner) return respond({ error: "Inicia sesión para abrir tu bandeja." }, 401);
  try {
    const fullState = await getStore().get(owner);
    const { invites, ...state } = fullState;
    delete state.alertReceipts;
    const inbound = inboundSettings();
    return respond({
      state: { ...state, invites: invites.map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt })) },
      asOf: Date.now(),
      alertInbox: inbound?.owner === owner ? inbound.inbox : null,
      sources: sources.map(({ id, label, minutes, scope, available }) => ({ id, label, minutes, scope, available: available?.() ?? true })),
    });
  } catch { return respond({ error: "No se pudo abrir la bandeja." }, 503); }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return respond({ error: "Solicitud fuera de Archivo." }, 403);
  const owner = await currentOwner();
  if (!owner) return respond({ error: "Inicia sesión para modificar tu bandeja." }, 401);
  let input: z.infer<typeof schema>;
  try { input = schema.parse(await request.json()); } catch { return respond({ error: "Revisa los datos de esta acción." }, 400); }
  const store = getStore();
  try {
    switch (input.type) {
      case "import": {
        const entry = await importLink(store, owner, input.url);
        return respond({ entryId: entry.id, message: entry.needsReview || entry.verification === "pending" ? "Enlace guardado · por verificar." : "Oportunidad guardada con su fuente." });
      }
      case "search": return respond(await runDiscovery(store, owner, { force: true, budgetMs: 22_000 }));
      case "update": await updateEntry(store, owner, input.id, input); return respond({ message: "Cambios guardados." });
      case "publish": await changePublication(store, owner, input.id, input.publish); return respond({ message: input.publish ? "Vacante liberada para tus colegas." : "Vacante retirada." });
      case "draft": return respond(await makeDraft(store, owner, input.id, input.language));
      case "summarize": return respond(await summarizeEntry(store, owner, input.id));
      case "invite": return respond(await createInvite(store, owner, input.email));
      case "revoke": await revokeInvite(store, owner, input.id); return respond({ message: "Acceso revocado." });
      case "profile": await updateProfile(store, owner, { name: input.name, residence: input.residence, languages: input.languages, fields: input.fields }); return respond({ message: "Perfil guardado." });
      case "cadence": {
        try {
          await updateCadence(store, owner, { fast: input.fast, standard: input.standard });
        } catch (error) {
          return respond({ error: error instanceof Error ? error.message : "Revisa los minutos ingresados." }, 400);
        }
        return respond({ message: "Horario guardado." });
      }
    }
  } catch (error) {
    const safe = error instanceof Error && /^(La oportunidad|Pega un enlace|Usa una dirección|Solo se pueden|Selecciona una vacante|Otra operación)/.test(error.message);
    return respond({ error: safe ? (error as Error).message : "No pudimos completar esta acción. Inténtalo de nuevo." }, safe ? 400 : 503);
  }
}
