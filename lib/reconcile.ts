import { randomUUID } from "node:crypto";
import { canShare, publicUrl, statusOf, urlIdentity, type Entry, type Observation, type State } from "./domain";

export function blankObservation(url: string): Observation {
  return {
    canonicalUrl: publicUrl(url), kind: "unknown", category: "unknown", title: "Oportunidad por verificar",
    organization: null, location: null, modality: null, language: null, summary: null, requirements: [],
    eligibilityNotes: null, excludedResidences: [], requiredResidences: [], verification: "pending",
    publishedAt: null, closesAt: null, deadlineText: null, actionUrl: null, externalId: null,
    salary: null, contact: null, contactName: null, evidence: [], followups: [],
  };
}

function norm(value: string | null) {
  return value ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";
}
function keys(o: Observation) {
  return new Set([o.canonicalUrl, ...o.evidence.filter(e => e.role !== "context").map(e => e.url)].map(urlIdentity));
}
function match(current: Entry, incoming: Observation) {
  if (current.kind !== "unknown" && incoming.kind !== "unknown" && current.kind !== incoming.kind) return false;
  if (current.externalId && incoming.externalId) {
    if (current.externalId === incoming.externalId) return true;
    if (current.externalId.split(":")[0] === incoming.externalId.split(":")[0]) return false;
  }
  const existing = keys(current);
  if (Array.from(keys(incoming)).some(url => existing.has(url))) return true;
  if (current.kind === "job" && incoming.kind === "job") {
    const orgA = norm(current.organization);
    const orgB = norm(incoming.organization);
    const titleA = norm(current.title);
    const titleB = norm(incoming.title);
    const locA = norm(current.location);
    const locB = norm(incoming.location);
    if (orgA && orgA === orgB && titleA && titleA === titleB && locA && locA === locB) return true;
  }
  return false;
}

export function activity(state: State, entry: Pick<Entry, "title" | "id">, label: string, at: string, detail?: string | null) {
  state.history.unshift({ id: randomUUID(), title: entry.title, entryId: entry.id, label, detail: detail ?? null, at });
  state.history = state.history.slice(0, 1000);
}

export function reconcile(state: State, observation: Observation, at: string) {
  const found = state.entries.find(entry => match(entry, observation));
  if (!found) {
    const entry: Entry = {
      ...observation, id: randomUUID(), detectedAt: at, checkedAt: at, decision: "review", draft: "", note: "", sharedAt: null,
    };
    state.entries.unshift(entry);
    activity(state, entry, "Detectada", at);
    return { entry, added: true, updated: false };
  }
  const evidence = new Map(found.evidence.map(source => [urlIdentity(source.url), source]));
  for (const source of observation.evidence) {
    const key = urlIdentity(source.url);
    const previous = evidence.get(key);
    if (previous?.role === "official" && source.role !== "official") continue;
    evidence.set(key, source);
  }
  const wasShareable = canShare(found, new Date(at));
  const wasOpen = statusOf(found, new Date(at)) === "open";
  const before = [found.verification, found.closesAt, found.title, found.canonicalUrl].join("|");
  if (observation.verification !== "pending" || found.verification === "pending") {
    const copy = Object.fromEntries(Object.entries(observation).filter(([, value]) => value !== null));
    Object.assign(found, copy);
  }
  if (observation.verification !== "pending") found.needsReview = false;
  if (observation.needsReview) found.needsReview = true;
  found.evidence = [...evidence.values()];
  found.checkedAt = at;
  if (found.sharedAt && (!wasShareable || !canShare(found, new Date(at)))) {
    found.sharedAt = null;
    activity(state, found, "Retirada al actualizar vigencia o requisitos de publicación", at);
  }
  const updated = before !== [found.verification, found.closesAt, found.title, found.canonicalUrl].join("|");
  if (updated) activity(state, found, "Verificación actualizada", at);
  if (wasOpen && statusOf(found, new Date(at)) === "closed") {
    const confirmed = observation.evidence.some(item => item.role === "official" && item.checkedAt === at);
    activity(state, found, "Cerrada", at, confirmed ? "La fuente oficial confirmó el cierre." : "Se cumplió la fecha de cierre.");
  }
  return { entry: found, added: false, updated };
}
