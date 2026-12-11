export const categories = ["psychology", "seasonal", "ai", "hackathon", "startup", "unknown"] as const;
export type Category = typeof categories[number];
export const categoryLabels: Record<Category, string> = {
  psychology: "Psicología",
  seasonal: "Temporada en Brasil",
  ai: "Desarrollo de IA",
  hackathon: "Hackatones",
  startup: "Startups",
  unknown: "Por clasificar",
};
export const decisions = ["review", "saved", "applied", "dismissed"] as const;
export type Decision = typeof decisions[number];
export const decisionLabels: Record<Decision, string> = {
  review: "Por revisar", saved: "Guardada", applied: "Postulada", dismissed: "Descartada",
};
export type Verification = "pending" | "confirmed" | "announced" | "signal";
export type Eligibility = "compatible" | "incompatible" | "unknown";
export type Evidence = {
  url: string;
  title: string;
  role: "official" | "context" | "original";
  checkedAt: string;
};
export type Observation = {
  category: Category;
  title: string;
  organization: string | null;
  location: string | null;
  modality: string | null;
  language: string | null;
  summary: string | null;
  requirements: string[];
  eligibilityNotes: string | null;
  excludedResidences: string[];
  requiredResidences: string[];
  verification: Verification;
  publishedAt: string | null;
  closesAt: string | null;
  deadlineText: string | null;
  canonicalUrl: string;
  actionUrl: string | null;
  externalId: string | null;
  contact: string | null;
  contactName: string | null;
  kind: "job" | "event" | "signal" | "unknown";
  evidence: Evidence[];
  followups: string[];
  needsReview?: boolean;
};
export type Entry = Observation & {
  id: string;
  detectedAt: string;
  checkedAt: string;
  decision: Decision;
  note: string;
  draft: string;
  sharedAt: string | null;
};
export type Activity = { id: string; entryId: string; title: string; label: string; at: string };
export type SourceState = { lastAt: string | null; nextAt: string | null; status: "ready" | "ok" | "error"; message?: string; failures: number };
export type SourceResult = { id: string; status: "ok" | "error"; found: number; message?: string };
export type Run = { id: string; startedAt: string; endedAt: string; sources: SourceResult[]; added: number; updated: number };
export type Invite = { id: string; hash: string; createdAt: string; expiresAt: string };
export type Profile = { name: string; residence: string; languages: string[]; fields: string };
export type State = {
  entries: Entry[];
  history: Activity[];
  sources: Record<string, SourceState>;
  runs: Run[];
  invites: Invite[];
  profile: Profile;
  running: { id: string; expiresAt: string } | null;
  alertReceipts?: string[];
};
export type SharedEntry = {
  id: string; title: string; organization: string | null; location: string | null; modality: string | null;
  summary: string | null; requirements: string[]; closesAt: string | null; deadlineText: string | null;
  actionUrl: string; sharedAt: string;
};
export const emptyState = (): State => ({
  entries: [], history: [], sources: {}, runs: [], invites: [], running: null,
  profile: { name: "Alonso", residence: "", languages: ["Español", "Portugués"], fields: "" },
});

export function publicUrl(input: string) {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error("Pega un enlace completo de la oportunidad."); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port || !/\.[a-z]{2,}$/i.test(url.hostname)) {
    throw new Error("Usa una dirección pública http o https sin credenciales.");
  }
  url.hash = "";
  for (const key of Array.from(url.searchParams.keys())) {
    if (/^(utm_|fbclid$|gclid$|trackingId$|trk$|refId$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}

export function urlIdentity(input: string) {
  const url = new URL(publicUrl(input));
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const job = url.pathname.match(/^\/(?:comm\/)?jobs\/view\/(?:.*-)?(\d+)$/);
    if (job) return "linkedin.com/jobs/view/" + job[1];
  }
  return url.hostname.replace(/^www\./, "") + url.pathname + url.search;
}
export function statusOf(entry: Observation, now = new Date()) {
  if (entry.kind === "signal") return "signal";
  if (entry.verification === "confirmed" && entry.closesAt && Date.parse(entry.closesAt) <= +now) return "closed";
  if (entry.verification === "announced") return "announced";
  if (entry.verification === "confirmed") {
    if ((entry.externalId?.startsWith("getonbrd:") || entry.externalId?.startsWith("accor:") || entry.externalId?.startsWith("chiletrabajos:"))) {
      const check = entry.evidence.find(source => source.role === "official");
      if (!check || +now - Date.parse(check.checkedAt) >= 86_400_000) return "pending";
    }
    return "open";
  }
  return "pending";
}
export const statusLabels = { signal: "Señal en seguimiento", closed: "Cerrada", announced: "Edición anunciada", open: "Abierta", pending: "Por verificar" };
export function eligibilityOf(entry: Observation, residence: string): Eligibility {
  if (!residence) return "unknown";
  if (entry.excludedResidences.includes(residence)) return "incompatible";
  if (entry.requiredResidences.length) return entry.requiredResidences.includes(residence) ? "compatible" : "incompatible";
  return "unknown";
}

export function canShare(entry: Entry, now = new Date()) {
  return entry.category === "psychology" && entry.kind === "job" && statusOf(entry, now) === "open"
    && entry.evidence.some(e => e.role === "official") && Boolean(entry.actionUrl) && entry.decision !== "dismissed";
}

function redact(value: string | null, contactName?: string | null) {
  return (contactName ? value?.split(contactName).join("[contacto en el aviso original]") : value)?.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[correo en el aviso original]")
    .replace(/(?:wa\.me|api\.whatsapp\.com)\S*/gi, "[contacto en el aviso original]") ?? null;
}
export function shareProjection(entry: Entry, now = new Date()): SharedEntry | null {
  if (!entry.sharedAt || !entry.actionUrl || !canShare(entry, now)) return null;
  return {
    id: entry.id, title: redact(entry.title, entry.contactName)!, organization: redact(entry.organization), location: redact(entry.location),
    modality: redact(entry.modality), summary: redact(entry.summary, entry.contactName), requirements: entry.requirements.map(value => redact(value, entry.contactName)!),
    closesAt: entry.closesAt, deadlineText: entry.deadlineText, actionUrl: entry.actionUrl, sharedAt: entry.sharedAt,
  };
}

export function formatDate(value: string | null, timezone = "America/Santiago") {
  if (!value) return "Por confirmar";
  return new Intl.DateTimeFormat("es-CL", {
    dateStyle: "medium", timeStyle: "short", timeZone: timezone,
  }).format(new Date(value)).replace(",", " ·");
}
