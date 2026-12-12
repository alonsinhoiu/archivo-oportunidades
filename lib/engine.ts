import { randomBytes, randomUUID } from "node:crypto";
import { canShare, categoryLabels, decisionLabels, normalizeCadence, normalizeInviteEmail, publicUrl, urlIdentity, type Cadence, type Decision, type Entry, type Profile, type Run } from "./domain";
import { inspectUrl, runSources, sources, type Source } from "./discovery";
import { visibleText } from "./html";
import { draftWithMeta, metaKey, summarizeEntryWithMeta } from "./meta";
import { getPublicPage } from "./public-fetch";
import { activity, blankObservation, reconcile } from "./reconcile";
import { guestHash, type ArchiveStore } from "./storage";

function requireEntry(entries: Entry[], id: string) {
  const entry = entries.find(item => item.id === id);
  if (!entry) throw new Error("La oportunidad no existe en tu bandeja.");
  return entry;
}

export async function importLink(store: ArchiveStore, owner: string, input: string, now = new Date(), inspect = inspectUrl) {
  const url = publicUrl(input);
  const at = now.toISOString();
  const original = { url, title: "Enlace añadido", role: "original" as const, checkedAt: at };
  const pending = await store.update(owner, state => {
    const existing = state.entries.find(entry => [entry.canonicalUrl, ...entry.evidence.filter(e => e.role !== "context").map(e => e.url)].some(source => urlIdentity(source) === urlIdentity(url)));
    return existing ?? reconcile(state, { ...blankObservation(url), evidence: [original], needsReview: true }, at).entry;
  });
  const observations = await inspect(url, at).catch(() => []);
  return store.update(owner, state => {
    if (!observations.length) {
      const entry = requireEntry(state.entries, pending.id);
      entry.needsReview = true;
      return entry;
    }
    const saved = observations.map(observation =>
      reconcile(state, { ...observation, evidence: [...observation.evidence, original] }, at).entry);
    return saved[0];
  });
}

export async function runDiscovery(
  store: ArchiveStore, owner: string,
  { force = false, scope, budgetMs, now = new Date(), configured = sources, collect = runSources }:
  { force?: boolean; scope?: Source["scope"]; budgetMs?: number; now?: Date; configured?: Source[]; collect?: typeof runSources } = {},
): Promise<{ run: Run | null; message: string }> {
  const at = now.toISOString();
  const id = randomUUID();
  const selection = await store.update(owner, state => {
    if (state.running && Date.parse(state.running.expiresAt) > +now) return null;
    const selected = configured.filter(source => (!scope || source.scope === scope)
      && (source.available?.() ?? true)
      && (force || !state.sources[source.id]?.nextAt || Date.parse(state.sources[source.id].nextAt!) <= +now));
    if (!selected.length) return null;
    state.running = { id, expiresAt: new Date(+now + 180_000).toISOString() };
    return { selected, state };
  });
  if (!selection) return { run: null, message: "Ya hay una búsqueda en curso o todavía no toca revisar estas fuentes." };
  const phaseOrder: Array<Source["scope"] | "retry"> = ["fast", "standard", "broad", "retry"];
  const phases = new Map<(typeof phaseOrder)[number], Source[]>();
  for (const item of selection.selected) {
    const retry = (selection.state.sources[item.id]?.failures ?? 0) > 0;
    const key = retry ? "retry" : item.scope;
    phases.set(key, [...(phases.get(key) ?? []), item]);
  }
  let results: Awaited<ReturnType<typeof runSources>>;
  try {
    const partial: Awaited<ReturnType<typeof runSources>> = [];
    for (const key of phaseOrder) {
      const group = phases.get(key);
      if (!group?.length) continue;
      partial.push(...await collect(group, selection.state, at, undefined, budgetMs));
    }
    results = partial;
  } catch (error) {
    await store.update(owner, state => { if (state.running?.id === id) state.running = null; });
    throw error;
  }
  return store.update(owner, state => {
    if (state.running?.id !== id) return { run: null, message: "Esta revisión fue reemplazada por otra más reciente." };
    const endedAt = new Date(Math.max(Date.now(), +now)).toISOString();
    let added = 0;
    let updated = 0;
    for (const { report, findings } of results) {
      const previous = state.sources[report.id];
      const source = selection.selected.find(s => s.id === report.id);
      if (!source) continue;
      const base = (source.scope === "fast" || source.scope === "standard")
        ? state.cadence?.[source.scope] ?? source.minutes
        : source.minutes;
      const failures = report.status === "error" ? (previous?.failures ?? 0) + 1 : 0;
      const interval = failures ? Math.min(1440, Math.max(base, 15 * 2 ** Math.min(failures, 6))) : base;
      state.sources[report.id] = {
        status: report.status, lastAt: report.status === "ok" ? endedAt : previous?.lastAt ?? null,
        nextAt: new Date(Date.parse(endedAt) + interval * 60_000).toISOString(), message: report.message, failures,
      };
      let sourceAdded = 0;
      let sourceUpdated = 0;
      for (const observation of findings) {
        const result = reconcile(state, observation, endedAt);
        added += Number(result.added);
        updated += Number(result.updated);
        sourceAdded += Number(result.added);
        sourceUpdated += Number(result.updated);
      }
      report.added = sourceAdded;
      report.updated = sourceUpdated;
    }
    const run = { id, startedAt: at, endedAt, sources: results.map(r => r.report), added, updated };
    state.runs = [run, ...state.runs].slice(0, 80);
    state.running = null;
    return { run, message: added + (added === 1 ? " resultado nuevo." : " resultados nuevos.") };
  });
}

export function updateEntry(store: ArchiveStore, owner: string, id: string, input: { decision?: Decision; note?: string; draft?: string }, now = new Date()) {
  return store.update(owner, state => {
    const entry = requireEntry(state.entries, id);
    if (input.decision && entry.decision !== input.decision) {
      entry.decision = input.decision;
      activity(state, entry, decisionLabels[input.decision], now.toISOString());
      if (entry.decision === "dismissed" && entry.sharedAt) {
        entry.sharedAt = null;
        activity(state, entry, "Retirada al descartar la vacante", now.toISOString());
      }
    }
    if (input.note !== undefined) entry.note = input.note;
    if (input.draft !== undefined) entry.draft = input.draft;
    return entry;
  });
}

export function changePublication(store: ArchiveStore, owner: string, id: string, publish: boolean, now = new Date()) {
  return store.update(owner, state => {
    const entry = requireEntry(state.entries, id);
    if (publish && !canShare(entry, now)) {
      throw new Error("Solo se pueden liberar avisos abiertos de Psicología con fuente oficial y enlace de postulación.");
    }
    if (Boolean(entry.sharedAt) !== publish) {
      entry.sharedAt = publish ? now.toISOString() : null;
      activity(state, entry, publish ? "Liberada para colegas" : "Retirada de la lista", now.toISOString(), publish ? "Acceso de lectura durante 30 días." : null);
    }
    return entry;
  });
}

export const MAX_ACTIVE_INVITES = 10;

export async function createInvite(store: ArchiveStore, owner: string, email: string, now = new Date()) {
  const clean = normalizeInviteEmail(email);
  const token = randomBytes(32).toString("base64url");
  return store.update(owner, state => {
    const active = state.invites.filter(i => Date.parse(i.expiresAt) > +now);
    if (active.length >= MAX_ACTIVE_INVITES) {
      throw new Error("Solo se pueden mantener 10 invitaciones activas. Revoca una antes de crear otra.");
    }
    const invite = { id: randomUUID(), hash: guestHash(token), email: clean, createdAt: now.toISOString(), expiresAt: new Date(+now + 30 * 86_400_000).toISOString() };
    state.invites = [...active, invite];
    return { token, id: invite.id, expiresAt: invite.expiresAt };
  });
}

export function revokeInvite(store: ArchiveStore, owner: string, id: string) {
  return store.update(owner, state => { state.invites = state.invites.filter(i => i.id !== id); });
}

export function updateProfile(store: ArchiveStore, owner: string, profile: Profile) {
  return store.update(owner, state => { state.profile = profile; return profile; });
}

export async function updateCadence(store: ArchiveStore, owner: string, input: { fast?: number; standard?: number }, now = new Date()) {
  const clean = normalizeCadence(input);
  return store.update(owner, state => {
    state.cadence = { ...state.cadence, ...clean };
    for (const key of Object.keys(state.cadence) as Array<keyof Cadence>) {
      if (state.cadence[key] === undefined) delete state.cadence[key];
    }
    activity(state, { title: "Frecuencia de búsqueda", id: "" }, "Horario actualizado", now.toISOString());
    return state.cadence;
  });
}

export async function makeDraft(store: ArchiveStore, owner: string, id: string, language: "es" | "pt") {
  const state = await store.get(owner);
  const entry = requireEntry(state.entries, id);
  if (entry.kind !== "job" && entry.kind !== "signal") {
    throw new Error("Selecciona una vacante o startup para preparar un correo.");
  }
  const fallback = entry.kind === "signal"
    ? (language === "pt"
      ? "Olá, equipe da " + (entry.organization ?? "startup") + ". Sou " + state.profile.name + " e acompanhei o destaque recente sobre vocês (" + entry.title + ").\nTenho interesse em conversar sobre possíveis oportunidades de colaboração e posso enviar meu currículo.\nObrigado,\n" + state.profile.name
      : "Hola, equipo de " + (entry.organization ?? "la startup") + ". Soy " + state.profile.name + " y vi la noticia reciente sobre ustedes (" + entry.title + ").\nMe interesa conversar sobre posibles oportunidades de colaboración y puedo enviar mi currículum.\nGracias,\n" + state.profile.name)
    : (language === "pt"
      ? "Olá, " + (entry.contactName?.split(" ")[0] ?? "tudo bem") + ". Sou " + state.profile.name + " e vi a vaga de " + entry.title + ".\nTenho interesse em conhecer melhor o processo e posso encaminhar meu currículo.\nObrigado,\n" + state.profile.name
      : "Hola, " + (entry.contactName?.split(" ")[0] ?? "¿cómo están?") + ". Soy " + state.profile.name + " y vi la vacante de " + entry.title + ".\nMe interesa conocer mejor el proceso y puedo enviar mi currículum.\nGracias,\n" + state.profile.name);
  const content = await draftWithMeta(state.profile, entry, language).catch(() => null);
  await updateEntry(store, owner, id, { draft: content ?? fallback });
  return { draft: content ?? fallback, provider: content ? "Meta" : "Plantilla editable", category: categoryLabels[entry.category] };
}

export async function summarizeEntry(
  store: ArchiveStore,
  owner: string,
  id: string,
  options: { now?: Date; fetchPage?: typeof getPublicPage } = {},
) {
  const state = await store.get(owner);
  const entry = requireEntry(state.entries, id);
  if (entry.aiBrief) return { aiBrief: entry.aiBrief, cached: true };
  if (!metaKey()) return { aiBrief: null, cached: false };
  const targetUrl = entry.actionUrl ?? entry.canonicalUrl;
  let pageText: string | null = null;
  try {
    const page = await (options.fetchPage ?? getPublicPage)(targetUrl);
    pageText = visibleText(page.text);
  } catch { /* Fall back cleanly to saved metadata and excerpt. */ }
  const at = (options.now ?? new Date()).toISOString();
  const brief = await summarizeEntryWithMeta(entry, pageText, at).catch(() => null);
  if (!brief) return { aiBrief: null, cached: false };
  await store.update(owner, current => {
    const item = current.entries.find(candidate => candidate.id === id);
    if (item && !item.aiBrief) item.aiBrief = brief;
  });
  return { aiBrief: brief, cached: false };
}
