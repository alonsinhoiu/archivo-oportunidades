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
  salary?: string | null;
  contact: string | null;
  contactName: string | null;
  kind: "job" | "event" | "signal" | "unknown";
  evidence: Evidence[];
  followups: string[];
  needsReview?: boolean;
};
export type EntryBrief = {
  overview: string;
  responsibilities: string[];
  conditions: string[];
  requirements: string[];
  application: string | null;
  generatedAt: string;
  model: string;
};
export type Entry = Observation & {
  id: string;
  detectedAt: string;
  checkedAt: string;
  decision: Decision;
  note: string;
  draft: string;
  sharedAt: string | null;
  aiBrief?: EntryBrief | null;
};
export type Activity = { id: string; entryId: string; title: string; label: string; detail?: string | null; at: string };
export type SourceState = { lastAt: string | null; nextAt: string | null; status: "ready" | "ok" | "error"; message?: string; failures: number };
export type SourceResult = { id: string; status: "ok" | "error"; found: number; message?: string; added?: number; updated?: number };
export type Run = { id: string; startedAt: string; endedAt: string; sources: SourceResult[]; added: number; updated: number };
export type Invite = { id: string; hash: string; email: string; createdAt: string; expiresAt: string };

export function normalizeInviteEmail(input: string) {
  const email = input.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 320) {
    throw new Error("Escribe un correo válido para asociar la invitación.");
  }
  return email;
}
export type Profile = { name: string; residence: string; languages: string[]; fields: string };
export type Cadence = { fast?: number; standard?: number };
export const CADENCE_MIN = 5;
export const CADENCE_MAX = 1440;
export function normalizeCadence(input: { fast?: number; standard?: number }): Cadence {
  const clean: Cadence = {};
  for (const key of ["fast", "standard"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < CADENCE_MIN || value > CADENCE_MAX) {
      throw new Error(`La frecuencia debe ser un número entero entre ${CADENCE_MIN} y ${CADENCE_MAX} minutos.`);
    }
    clean[key] = value;
  }
  if (clean.fast === undefined && clean.standard === undefined) {
    throw new Error("Indica al menos una frecuencia en minutos.");
  }
  return clean;
}
export type State = {
  entries: Entry[];
  history: Activity[];
  sources: Record<string, SourceState>;
  runs: Run[];
  invites: Invite[];
  profile: Profile;
  cadence?: Cadence;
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
export const STALE_EVIDENCE_MS = 86_400_000;

export type HistoryFilter = "all" | "applied" | "dismissed" | "shared" | "revoked" | "closed";
export const historyFilterLabels: Record<HistoryFilter, string> = {
  all: "Toda la actividad", applied: "Postuladas", dismissed: "Descartadas",
  shared: "Liberadas", revoked: "Retiradas", closed: "Cerradas",
};
export function historyMatches(label: string, filter: HistoryFilter) {
  switch (filter) {
    case "all": return true;
    case "applied": return label === "Postulada";
    case "dismissed": return label.startsWith("Descartad");
    case "shared": return label.startsWith("Liberada");
    case "revoked": return label.startsWith("Retirad");
    case "closed": return label === "Cerrada";
  }
}

export function statusOf(entry: Observation, now = new Date()) {
  if (entry.kind === "signal") return "signal";
  if (entry.verification === "confirmed" && entry.closesAt && Date.parse(entry.closesAt) <= +now) return "closed";
  if (entry.verification === "announced") return "announced";
  if (entry.verification === "confirmed") {
    const check = entry.evidence.find(source => source.role === "official");
    const age = check ? +now - Date.parse(check.checkedAt) : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(age) || age >= STALE_EVIDENCE_MS) return "pending";
    return "open";
  }
  return "pending";
}

export function isRecent(publishedAt: string | null, now: number) {
  if (!publishedAt) return false;
  const published = Date.parse(publishedAt);
  return Number.isFinite(published) && published <= now && now - published < STALE_EVIDENCE_MS;
}

export const CLOSING_SOON_DAYS = 7;

export function daysUntilClose(entry: Pick<Observation, "closesAt">, now: number | Date) {
  if (!entry.closesAt) return null;
  const close = Date.parse(entry.closesAt);
  if (!Number.isFinite(close)) return null;
  return Math.ceil((close - +new Date(now)) / 86_400_000);
}

export function closingSoon(entry: Observation, now: Date, days = CLOSING_SOON_DAYS) {
  if (statusOf(entry, now) !== "open") return false;
  const left = daysUntilClose(entry, now);
  return left !== null && left <= days;
}

export function closeLabel(entry: Pick<Observation, "closesAt">, now: number | Date) {
  const left = daysUntilClose(entry, now);
  if (left === null) return null;
  if (left <= 0) return "Cierra hoy";
  if (left === 1) return "Cierra mañana";
  return `Cierra en ${left} días`;
}

export type SourceGroup = "empleadores" | "linkedin" | "rondas" | "hackatones";
export const sourceGroupLabels: Record<SourceGroup, string> = {
  empleadores: "Páginas de empleadores",
  linkedin: "Alertas de LinkedIn",
  rondas: "Rondas de inversión",
  hackatones: "Calendarios de hackatones",
};
const sourceGroupById: Record<string, SourceGroup> = {
  municipal: "empleadores", chiletrabajos: "empleadores", getonbrd: "empleadores",
  "vagas-br": "empleadores", hospitality: "empleadores", "jobs-web": "empleadores",
  pending: "linkedin",
  "startups-rss": "rondas", "signals-web": "rondas",
  hackathons: "hackatones", sus: "hackatones",
};
export function groupOfSource(id: string): SourceGroup | null {
  return sourceGroupById[id] ?? null;
}
const groupByExternalPrefix: Array<[string, SourceGroup]> = [
  ["getonbrd:", "empleadores"], ["accor:", "empleadores"], ["chiletrabajos:", "empleadores"],
  ["vagas:", "empleadores"], ["municipio:", "empleadores"], ["erebango:", "empleadores"],
  ["devpost:", "hackatones"], ["mlh:", "hackatones"], ["govbr:", "hackatones"],
  ["rss:", "rondas"],
];
export function groupOfEntry(entry: Pick<Observation, "externalId" | "canonicalUrl" | "category">): SourceGroup | null {
  if (entry.externalId) {
    for (const [prefix, group] of groupByExternalPrefix) {
      if (entry.externalId.startsWith(prefix)) return group;
    }
  }
  try {
    const host = new URL(entry.canonicalUrl).hostname;
    if (/(^|\.)linkedin\.com$/.test(host)) return "linkedin";
    if (host.endsWith("devpost.com")) return "hackatones";
  } catch { /* Sin URL válida no se atribuye grupo. */ }
  if (entry.category === "startup") return "rondas";
  if (entry.category === "hackathon") return "hackatones";
  return null;
}

export type PlanScope = "fast" | "standard" | "broad";
export type PlanStepState = { key: string; title: string; detail: string; status: "done" | "running" | "pending" | "retry" };
export function summarizePlan(runs: Run[], scopeOf: (id: string) => PlanScope | null): PlanStepState[] {
  const last = runs[0];
  const phases: Array<{ key: PlanScope; title: string; idle: string }> = [
    { key: "fast", title: "Consultar fuentes iniciales", idle: "Detección rápida de listados y avisos." },
    { key: "standard", title: "Seleccionar una pista", idle: "Verificación de fichas y requisitos." },
    { key: "broad", title: "Ampliar la búsqueda", idle: "Seguimiento de organizadores y próximos eventos." },
  ];
  const steps: PlanStepState[] = phases.map(phase => {
    const ids = (last?.sources ?? []).filter(report => scopeOf(report.id) === phase.key).map(report => report.id);
    if (!last || !ids.length) return { key: phase.key, title: phase.title, detail: "Sin ejecuciones en esta fase todavía.", status: "pending" as const };
    const failed = last.sources.filter(report => ids.includes(report.id) && report.status === "error");
    if (failed.length) return { key: phase.key, title: phase.title, detail: `Con reintento pendiente: ${failed.map(item => item.id).join(", ")}.`, status: "retry" as const };
    return { key: phase.key, title: phase.title, detail: `${ids.length} ${ids.length === 1 ? "fuente consultada" : "fuentes consultadas"}.`, status: "done" as const };
  });
  steps.push(last
    ? { key: "register", title: "Verificar y registrar", detail: `${last.added} ${last.added === 1 ? "nueva" : "nuevas"} · ${last.updated} ${last.updated === 1 ? "actualizada" : "actualizadas"}.`, status: "done" as const }
    : { key: "register", title: "Verificar y registrar", detail: "Guarda el enlace y la evidencia en la bandeja.", status: "pending" as const });
  return steps;
}

export type GroupMetrics = {
  group: SourceGroup; corridas: number; errores: number;
  aportes: number; duplicadosEvitados: number; falsosAbiertos: number;
  latenciaMs: number | null;
};
export type MetricsRun = { at: string; fuentes: string[]; nuevas: number; actualizadas: number };
export type MetricsSummary = {
  groups: GroupMetrics[]; cierresProximos: number; cerradasMes: number; corridas: MetricsRun[];
};
export function summarizeMetrics(state: Pick<State, "entries" | "runs">, now: Date, days = 7): MetricsSummary {
  const cutoff = +now - days * 86_400_000;
  const groups: GroupMetrics[] = (Object.keys(sourceGroupLabels) as SourceGroup[]).map(group => ({
    group, corridas: 0, errores: 0, aportes: 0, duplicadosEvitados: 0, falsosAbiertos: 0, latenciaMs: null,
  }));
  const byGroup = new Map(groups.map(item => [item.group, item]));
  const latencies: Record<SourceGroup, number[]> = { empleadores: [], linkedin: [], rondas: [], hackatones: [] };
  for (const run of state.runs) {
    if (Date.parse(run.startedAt) < cutoff) continue;
    const seen = new Set<SourceGroup>();
    for (const report of run.sources) {
      const group = groupOfSource(report.id);
      if (!group) continue;
      seen.add(group);
      const metric = byGroup.get(group)!;
      metric.aportes += report.added ?? 0;
      metric.duplicadosEvitados += report.updated ?? 0;
      if (report.status === "error") metric.errores += 1;
    }
    for (const group of seen) byGroup.get(group)!.corridas += 1;
  }
  for (const entry of state.entries) {
    const group = groupOfEntry(entry);
    if (!group || Date.parse(entry.detectedAt) < cutoff) continue;
    if (entry.decision === "dismissed") byGroup.get(group)!.falsosAbiertos += 1;
    if (entry.publishedAt) {
      const latency = Date.parse(entry.detectedAt) - Date.parse(entry.publishedAt);
      if (Number.isFinite(latency) && latency >= 0) latencies[group].push(latency);
    }
  }
  for (const metric of groups) {
    const sorted = latencies[metric.group].sort((a, b) => a - b);
    metric.latenciaMs = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  }
  const month = now.getUTCFullYear() + "-" + now.getUTCMonth();
  const asMonth = (value: string | null) => {
    const parsed = value ? Date.parse(value) : NaN;
    if (!Number.isFinite(parsed)) return null;
    const date = new Date(parsed);
    return date.getUTCFullYear() + "-" + date.getUTCMonth();
  };
  return {
    groups,
    cierresProximos: state.entries.filter(entry => closingSoon(entry, now)).length,
    cerradasMes: state.entries.filter(entry => statusOf(entry, now) === "closed" && asMonth(entry.closesAt) === month).length,
    corridas: state.runs.slice(0, 10).map(run => ({
      at: run.startedAt,
      fuentes: [...new Set(run.sources.map(report => groupOfSource(report.id)).filter((group): group is SourceGroup => group !== null).map(group => sourceGroupLabels[group]))],
      nuevas: run.added,
      actualizadas: run.updated,
    })),
  };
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

export const defaultFxRates = { BRL: 5.71, CLP: 1024 } as const;

export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
  rates: { BRL: number; CLP: number } = defaultFxRates,
): string | null {
  const cur = (currency ?? "").trim().toUpperCase();
  const validMin = min !== null && Number.isFinite(min) && min > 0 ? min : null;
  const validMax = max !== null && Number.isFinite(max) && max > 0 ? max : null;
  if (validMin === null && validMax === null) return null;
  const low = validMin ?? validMax!;
  const high = validMax !== null && validMax > low ? validMax : null;
  const round = (n: number) => Math.round(n).toLocaleString("en-US");
  if (cur === "USD") {
    return high ? `US$${round(low)}–$${round(high)}/mes` : `US$${round(low)}/mes`;
  }
  if (cur === "BRL") {
    const rate = rates.BRL > 0 ? rates.BRL : defaultFxRates.BRL;
    const usdLow = Math.round(low / rate);
    const usdHigh = high ? Math.round(high / rate) : null;
    const brl = (n: number) => Math.round(n).toLocaleString("es-CL");
    const brlStr = high ? `R$${brl(low)}–${brl(high)}` : `R$${brl(low)}`;
    const usdStr = usdHigh ? `~US$${round(usdLow)}–$${round(usdHigh)}` : `~US$${round(usdLow)}`;
    return `${brlStr} (${usdStr}/mes)`;
  }
  if (cur === "CLP") {
    const rate = rates.CLP > 0 ? rates.CLP : defaultFxRates.CLP;
    const usdLow = Math.round(low / rate);
    const usdHigh = high ? Math.round(high / rate) : null;
    const clp = (n: number) => Math.round(n).toLocaleString("es-CL");
    const clpStr = high ? `$${clp(low)}–$${clp(high)} CLP` : `$${clp(low)} CLP`;
    const usdStr = usdHigh ? `~US$${round(usdLow)}–$${round(usdHigh)}` : `~US$${round(usdLow)}`;
    return `${clpStr} (${usdStr}/mes)`;
  }
  if (!cur) return null;
  return high ? `${cur} ${round(low)}–${round(high)}` : `${cur} ${round(low)}`;
}

export function cityOf(location: string | null): string | null {
  if (!location) return null;
  const first = location.split(",")[0]?.trim() ?? "";
  if (!first) return null;
  const lower = first.toLowerCase();
  if (/^(brasil|brazil|chile|en l[ií]nea|remoto|remote|por confirmar|online|h[ií]brido|latam|global|anywhere)$/.test(lower)) return null;
  if (first === first.toUpperCase() && /[A-ZÁÉÍÓÚÑÃÕÇ]/.test(first)) {
    const minor = new Set(["de", "da", "do", "das", "dos", "del", "la", "el", "los", "las", "e", "em", "en"]);
    return first
      .toLowerCase()
      .split(/\s+/)
      .map((w, i) => (i > 0 && minor.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ");
  }
  return first;
}

export const psychologyAreas = [
  "clinica",
  "comunitaria",
  "organizacional",
  "educacional",
  "forense",
  "deportiva",
] as const;
export type PsychologyArea = (typeof psychologyAreas)[number];

export const psychologyAreaLabels: Record<PsychologyArea, string> = {
  clinica: "Clínica",
  comunitaria: "Comunitaria / Social",
  organizacional: "Organizacional",
  educacional: "Educacional",
  forense: "Jurídica / Forense",
  deportiva: "Deportiva",
};

export function psychologyAreaOf(
  entry: Pick<Observation, "category" | "title" | "summary" | "organization" | "requirements">,
): PsychologyArea | null {
  if (entry.category !== "psychology") return null;
  const text = [entry.title, entry.organization ?? "", entry.summary ?? "", ...(entry.requirements ?? [])]
    .join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/\bdeportiv|\bdel deporte\b|alto rendimiento|club deportivo/.test(text)) return "deportiva";
  if (/\bforense|\bjuridic|peritaje|\bperito\b|gendarmeria|penitenciari/.test(text)) return "forense";
  if (/\beducacional|convivencia escolar|\bcolegio\b|\bliceo\b|\bescuela\b|jardin infantil|establecimiento educacional|psicopedagog/.test(text)) return "educacional";
  if (/\borganizacional|psicolaboral|\blaboral\b|reclutamiento|seleccion de personal|recursos humanos|\brrhh\b|gestion de personas|excelencia de personas|desarrollo de talento|clima laboral|headhunt|\brelator/.test(text)) return "organizacional";
  if (/\bcomunitari|\bprm\b|\bppf\b|\baft[- /]?pf\b|\bfae\b|\bpri\b|\bpee\b|\bpie\b|serpaj|vulneracion|servicio de proteccion|dupla psicosocial|\bpsicosocial\b|\bresidencia\b|\bsenda\b|territorial|acompanante terapeutico/.test(text)) return "comunitaria";
  if (/\bclinic|psicoterap|neuropsicolog|salud mental|infanto[- ]?juvenil|\binfantil\b|\badultos?\b|estimulacion|\bcesfam\b|\bcosam\b|esf\/ubs|\bhospital\b|atencion online|rehabilitacion|discapacidad|adiccion/.test(text)) return "clinica";
  return null;
}
