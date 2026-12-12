"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { canShare, categories, categoryLabels, cityOf, closeLabel, closingSoon, decisionLabels, eligibilityOf, formatDate, historyFilterLabels, historyMatches, isRecent, psychologyAreaLabels, psychologyAreaOf, sourceGroupLabels, statusLabels, statusOf, summarizeMetrics, summarizePlan, type Category, type Entry, type EntryBrief, type HistoryFilter, type PlanStepState, type Profile, type PsychologyArea, type SourceGroup, type State } from "../lib/domain";
import { EntryDetail, type Act } from "./entry-detail";

type Payload = {
  asOf: number;
  alertInbox: string | null;
  state: Omit<State, "invites"> & { invites: Omit<State["invites"][number], "hash">[] };
  sources: { id: string; label: string; minutes: number; scope: "fast" | "standard" | "broad"; available: boolean }[];
};

function cadenceLabel(minutes: number) {
  return minutes < 60 ? `Cada ${minutes} min` : `Cada ${minutes / 60} h`;
}
type View = "inbox" | "startups" | "agenda" | "history" | "metrics" | "plan" | "shared" | "sources" | "profile";
const viewLabels: Record<View, string> = {
  inbox: "Oportunidades", startups: "Startups", agenda: "Agenda", history: "Historial",
  metrics: "Métricas", plan: "Plan del agente", shared: "Lista compartida", sources: "Fuentes y alertas", profile: "Perfil privado",
};

function formatLatency(ms: number | null) {
  if (ms === null) return "Sin datos";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const groupOrder: SourceGroup[] = ["empleadores", "linkedin", "rondas", "hackatones"];

const planStepLabels: Record<PlanStepState["status"], string> = { done: "Completado", running: "En curso", pending: "Pendiente", retry: "Reintento pendiente" };
const planStepTags: Record<PlanStepState["status"], string> = { done: "tag open", running: "tag pending", pending: "tag", retry: "tag pending" };

function AgentPlan({ steps, running, briefs }: { steps: PlanStepState[]; running: boolean; briefs: { title: string; model: string; at: string }[] }) {
  return <div className="sources-layout">
    <div className="panel"><h2>Plan de investigación</h2>
      {running && <p className="notice" role="status">Búsqueda en curso. Este plan se actualiza al terminar la corrida.</p>}
      <ul className="ledger">{steps.map((step, index) => <li key={step.title}><div><strong>{index + 1}. {step.title}</strong><small>{step.detail}</small></div><span className={planStepTags[step.status]}>{planStepLabels[step.status]}</span></li>)}</ul>
    </div>
    <div className="stack">
      <div className="panel"><h2>Presupuesto por pista</h2>
        <p className="muted">Límite de 3 expansiones por pista. Al llegar al límite, el agente registra la evidencia disponible.</p>
      </div>
      <div className="panel"><h2>Caché de resúmenes</h2>
        {briefs.length ? <ul className="ledger">{briefs.slice(0, 5).map(item => <li key={item.title + item.at}><div><strong>{item.title}</strong><small>Modelo: {item.model} · {formatDate(item.at)}</small></div><span className="tag open">Reutilizado</span></li>)}</ul>
          : <p className="muted">Aún no hay resúmenes guardados. Se generan al abrir una ficha.</p>}
      </div>
    </div>
  </div>;
}

function MetricsPanel({ metrics }: { metrics: ReturnType<typeof summarizeMetrics> }) {
  return <div className="stack">
    <div className="metric-cards">
      <div className="metric-card"><strong>{metrics.cierresProximos}</strong><span>Cierres próximos · 7 días</span></div>
      <div className="metric-card"><strong>{metrics.cerradasMes}</strong><span>Cerradas este mes</span></div>
    </div>
    <div className="metric-groups">
      {groupOrder.map(group => {
        const item = metrics.groups.find(metric => metric.group === group)!;
        return <section key={group} className="panel metric-group">
          <h2>{sourceGroupLabels[group]}</h2>
          <dl>
            <div><dt>Aportes únicos</dt><dd>{item.aportes}</dd></div>
            <div><dt>Falsos abiertos</dt><dd>{item.falsosAbiertos}</dd></div>
            <div><dt>Duplicados evitados</dt><dd>{item.duplicadosEvitados}</dd></div>
            <div><dt>Latencia de detección</dt><dd>{formatLatency(item.latenciaMs)}</dd></div>
          </dl>
        </section>;
      })}
    </div>
    <div className="panel">
      <div className="runs-head"><h2>Últimas 10 corridas</h2><span className="muted">Hora de Santiago</span></div>
      {metrics.corridas.length ? <div className="table-wrap"><table>
        <thead><tr><th>Fecha y hora</th><th>Fuentes consultadas</th><th>Nuevas</th><th>Actualizadas</th></tr></thead>
        <tbody>{metrics.corridas.map(run => <tr key={run.at}>
          <td>{formatDate(run.at)}</td><td>{run.fuentes.join(" y ") || "—"}</td><td>{run.nuevas}</td><td>{run.actualizadas}</td>
        </tr>)}</tbody>
      </table></div> : <p className="empty">Aún no hay corridas en los últimos 7 días.</p>}
    </div>
  </div>;
}
const tabs = [{ key: "all", label: "Todas" }, ...(["review", "saved", "applied", "dismissed"] as const).map(key => ({ key, label: decisionLabels[key] }))];

function ProfileForm({ profile, busy, act }: { profile: Profile; busy: boolean; act: Act }) {
  const [values, setValues] = useState({ ...profile, languagesText: profile.languages.join(", ") });
  const [reading, setReading] = useState(false);
  const [cvNotice, setCvNotice] = useState("");
  async function extractCv(file: File) {
    setCvNotice("");
    if (file.size > 4_000_000) { setCvNotice("Elige un archivo de hasta 4 MB."); return; }
    setReading(true);
    try {
      const result = await fetch("/api/archive/cv", {
        method: "POST", headers: { "Content-Type": file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "text/plain" }, body: file,
      });
      const parsed = await result.json();
      if (!result.ok || typeof parsed.text !== "string") throw new Error(parsed.error ?? "No se pudo leer el currículum.");
      setValues(current => ({ ...current, fields: parsed.text }));
      setCvNotice(parsed.truncated ? "Revisa el texto extraído y conserva solo la experiencia relevante. Se muestran los primeros 4.000 caracteres." : "Texto leído. Revisa qué usar antes de guardar.");
    } catch (error) { setCvNotice(error instanceof Error ? error.message : "No se pudo leer el currículum."); }
    finally { setReading(false); }
  }
  const initial = (event: FormEvent) => {
    event.preventDefault();
    void act({ type: "profile", name: values.name, residence: values.residence, languages: values.languagesText.split(",").map(s => s.trim()).filter(Boolean), fields: values.fields });
  };
  return <form onSubmit={initial} className="panel stack">
    <label>Nombre<input required maxLength={100} value={values.name} onChange={e => setValues({ ...values, name: e.target.value })} /></label>
    <label>País de residencia<select value={values.residence} onChange={e => setValues({ ...values, residence: e.target.value })}>
      <option value="">Por confirmar</option><option value="CL">Chile</option><option value="BR">Brasil</option><option value="OTHER">Otro</option></select></label>
    <label>Idiomas<input value={values.languagesText} onChange={e => setValues({ ...values, languagesText: e.target.value })} /></label>
    <label>Leer currículum (PDF o texto)<input type="file" accept=".pdf,.txt,.md" disabled={reading || busy} onChange={event => {
      const file = event.target.files?.[0];
      if (file) void extractCv(file);
      event.target.value = "";
    }} /></label>
    {reading && <p role="status">Leyendo el archivo…</p>}
    {cvNotice && <p role="status" className="muted">{cvNotice}</p>}
    <label>Experiencia que quieres incluir en borradores<textarea rows={5} maxLength={4000} value={values.fields} onChange={e => setValues({ ...values, fields: e.target.value })} /></label>
    <button className="primary" disabled={busy || reading}>Guardar perfil</button>
  </form>;
}

function ImportDialog({ onClose, act, busy, error }: { onClose: () => void; act: Act; busy: boolean; error: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} aria-labelledby="import-title">
    <form className="stack" onSubmit={event => { event.preventDefault(); void act({ type: "import", url }, { closeModal: true }); }}>
      <h2 id="import-title">Añadir enlace</h2>
      <p className="muted">Importa una vacante, un hackatón o una señal. Si la fuente no está disponible, el enlace queda pendiente de verificar.</p>
      <label>Enlace<input type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://" required maxLength={2000} disabled={busy} /></label>
      {error && <p role="alert" className="notice warning">{error}</p>}
      <div className="actions"><button type="button" onClick={onClose} disabled={busy}>Cancelar</button><button className="primary" disabled={busy}>{busy ? "Verificando…" : "Importar enlace"}</button></div>
    </form>
  </dialog>;
}

function sourceLabel(entry: Entry) {
  const id = entry.externalId ?? "";
  if (id.startsWith("getonbrd:")) return "Get on Board";
  if (id.startsWith("chiletrabajos:")) return "ChileTrabajos";
  if (id.startsWith("devpost:")) return "Devpost";
  if (id.startsWith("accor:")) return "Accor";
  if (id.startsWith("vagas:")) return "Vagas.com.br";
  if (id.startsWith("mlh:")) return "MLH";
  if (id.startsWith("rss:latamlist.com:")) return "LatamList";
  if (id.startsWith("rss:startups.com.br:")) return "Startups.com.br";
  if (id.startsWith("govbr:hackathon-sus")) return "Hackathon SUS";
  return null;
}

function AgendaTable({ entries, selected, select, now }: { entries: Entry[]; selected: string; select: (entry: string) => void; now: Date }) {
  return <div className="table-wrap"><table>
    <thead><tr><th>Oportunidad</th><th>Fecha de cierre</th><th>Tipo</th><th>Cuenta regresiva</th></tr></thead>
    <tbody>{entries.map(entry => {
      const left = entry.closesAt ? Math.ceil((Date.parse(entry.closesAt) - +now) / 86_400_000) : null;
      return <tr key={entry.id} className={entry.id === selected ? "selected-row" : ""}>
        <td><button className="row-link" onClick={() => select(entry.id)}>{entry.title}</button><small>{entry.organization}</small></td>
        <td>{entry.deadlineText ?? (entry.closesAt ? formatDate(entry.closesAt) : "Por confirmar")}</td>
        <td>{entry.kind === "event" ? "Inscripción" : "Postulación"}</td>
        <td>{left === null ? <span className="muted">—</span> : <span className={"tag " + (left <= 7 ? "pending" : "signal")}>{closeLabel(entry, now) ?? ""}</span>}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}

function EntryTable({ entries, selected, select, residence, now }: { entries: Entry[]; selected: string; select: (entry: string) => void; residence: string; now: Date }) {
  if (!entries.length) return <div className="empty">No hay oportunidades con estos filtros. Ajusta la búsqueda o añade un enlace.</div>;
  return <div className="table-wrap"><table>
    <thead><tr><th>Oportunidad</th><th>Ubicación</th><th>Cierre</th><th>Estado</th></tr></thead>
    <tbody>{entries.map(entry => {
      const status = statusOf(entry, now);
      const src = sourceLabel(entry);
      const showSrc = src && !(entry.organization ?? "").toLowerCase().includes(src.toLowerCase());
      return <tr key={entry.id} className={entry.id === selected ? "selected-row" : ""}>
        <td><button className="row-link" onClick={() => select(entry.id)}>{entry.title}</button><small>{[entry.organization, categoryLabels[entry.category], showSrc ? src : null, entry.kind === "signal" ? entry.contact : null].filter(Boolean).join(" · ")}</small>{(() => {
          const psychArea = psychologyAreaOf(entry);
          return (psychArea || entry.salary) && <div className="row-tags">
            {psychArea && <span className="area-tag">{psychologyAreaLabels[psychArea]}</span>}
            {entry.salary && <span className="salary-tag">{entry.salary}</span>}
          </div>;
        })()}</td>
        <td>{entry.location ?? "Por confirmar"}{entry.modality && <small>{entry.modality}</small>}</td>
        <td>{entry.deadlineText ?? (entry.closesAt ? formatDate(entry.closesAt) : "Por confirmar")}</td>
        <td><span className={"tag " + status}>{statusLabels[status]}</span>
          {eligibilityOf(entry, residence) === "incompatible" && <small className="excluded">Residencia incompatible</small>}
          {entry.decision !== "review" && <small>{decisionLabels[entry.decision]}</small>}</td>
      </tr>;
    })}</tbody>
  </table></div>;
}

const sortNewest = (a: Entry, b: Entry) => (b.publishedAt ?? b.detectedAt).localeCompare(a.publishedAt ?? a.detectedAt);

export default function Workspace() {
  const router = useRouter();
  const [payload, setPayload] = useState<Payload | null>(null);
  const [view, setView] = useState<View>("inbox");
  const [category, setCategory] = useState<Category | "all">("all");
  const [selected, setSelected] = useState("");
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState<"" | PsychologyArea | "unclassified">("");
  const [language, setLanguage] = useState("");
  const [mode, setMode] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "open" | "pending" | "announced" | "closed">("");
  const [sortBy, setSortBy] = useState<"newest" | "closing" | "org">("newest");
  const [hideIncompatible, setHideIncompatible] = useState(false);
  const [recent, setRecent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [invite, setInvite] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [cadenceFast, setCadenceFast] = useState("");
  const [cadenceStandard, setCadenceStandard] = useState("");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/archive", { cache: "no-store" });
    if (response.status === 401) { router.replace("/acceso"); return; }
    if (!response.ok) throw new Error("La bandeja no está disponible por el momento.");
    setPayload(await response.json());
  }, [router]);
  useEffect(() => {
    const firstLoad = window.setTimeout(() => { void refresh().catch(() => setError("No se pudo abrir la bandeja. Recarga para reintentar.")); }, 0);
    const repeat = () => { if (document.visibilityState === "visible") void refresh().catch(() => {}); };
    const timer = window.setInterval(repeat, 60_000);
    window.addEventListener("focus", repeat);
    return () => { window.clearTimeout(firstLoad); window.clearInterval(timer); window.removeEventListener("focus", repeat); };
  }, [refresh]);

  const act: Act = async (params, options) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
      const raw = await response.text();
      let result: Record<string, unknown>;
      try { result = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch {
        if (response.status === 504) throw new Error("La búsqueda tardó más de lo permitido en el navegador. El worker automático la completará en segundo plano.");
        throw new Error("Respuesta inesperada del servidor (" + response.status + "). Inténtalo de nuevo.");
      }
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "No se pudo guardar.");
      await refresh();
      if (typeof result.entryId === "string") {
        setView("inbox");
        setCategory("all");
        setSelected(result.entryId);
      }
      if (typeof result.token === "string") setInvite(window.location.origin + "/compartidas/" + result.token);
      if (options?.closeModal) setImporting(false);
      if (typeof result.message === "string") setNotice(result.message);
      if (params.type === "draft" && typeof result.provider === "string") setNotice(result.provider === "Meta" ? "Borrador guardado." : "Borrador guardado desde una plantilla editable.");
      return result;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Hubo un problema. Inténtalo de nuevo.");
      return null;
    } finally { setBusy(false); }
  };

  const closeDetail = useCallback(() => setSelected(""), []);
  async function saveCadence(event: FormEvent) {
    event.preventDefault();
    const params: { fast?: number; standard?: number } = {};
    if (cadenceFast.trim()) params.fast = Number(cadenceFast);
    if (cadenceStandard.trim()) params.standard = Number(cadenceStandard);
    if (await act({ type: "cadence", ...params })) {
      setCadenceFast("");
      setCadenceStandard("");
    }
  }

  const handleBrief = useCallback((id: string, brief: EntryBrief) => {
    setPayload(prev => prev ? {
      ...prev,
      state: { ...prev.state, entries: prev.state.entries.map(item => item.id === id ? { ...item, aiBrief: brief } : item) },
    } : prev);
  }, []);

  function clearFilters() {
    setHistoryFilter("all");
    setQuery("");
    setCountry("");
    setCity("");
    setArea("");
    setLanguage("");
    setMode("");
    setStatusFilter("");
    setSortBy("newest");
    setHideIncompatible(false);
    setRecent(false);
  }

  function navigate(next: View, filter: Category | "all" = "all") {
    setView(next);
    setCategory(filter);
    setSelected("");
    setTab("all");
    clearFilters();
    setMobileMenu(false);
  }

  const state = payload?.state;
  const entries = state?.entries ?? [];
  const chosen = entries.find(entry => entry.id === selected);
  const title = view === "inbox" && category !== "all" ? categoryLabels[category] : viewLabels[view];
  const now = payload?.asOf ?? 0;
  const nowDate = new Date(now);
  const residence = state?.profile.residence ?? "";
  const baseEntries = entries.filter(entry => {
    if (view === "startups") return entry.category === "startup";
    if (view === "inbox" && category === "all") return entry.category !== "startup";
    if (view === "inbox" && category !== "all") return entry.category === category;
    return false;
  });
  const cityCounts = new Map<string, number>();
  for (const entry of baseEntries) {
    if (country && !(entry.location ?? "").toLowerCase().includes(country)) continue;
    const itemCity = cityOf(entry.location);
    if (itemCity) cityCounts.set(itemCity, (cityCounts.get(itemCity) ?? 0) + 1);
  }
  const cityOptions = [...cityCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
    .map(([name]) => name);
  const areaCounts = new Map<PsychologyArea | "unclassified", number>();
  for (const entry of baseEntries) {
    if (entry.category !== "psychology") continue;
    const key = psychologyAreaOf(entry) ?? "unclassified";
    areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
  }
  const areaOptions = [...areaCounts.entries()]
    .sort((a, b) => {
      if (a[0] === "unclassified") return 1;
      if (b[0] === "unclassified") return -1;
      return b[1] - a[1] || psychologyAreaLabels[a[0]].localeCompare(psychologyAreaLabels[b[0]], "es");
    })
    .map(([key]) => key);
  const hasActiveFilters = Boolean(query.trim() || country || city || area || language || mode || statusFilter || hideIncompatible || recent || sortBy !== "newest");
  const results = baseEntries.filter(entry => {
    if (tab === "all" && entry.decision === "dismissed") return false;
    if (tab !== "all" && tab !== entry.decision) return false;
    if (country && !(entry.location ?? "").toLowerCase().includes(country)) return false;
    if (city && cityOf(entry.location) !== city) return false;
    if (area && (area === "unclassified" ? entry.category !== "psychology" || psychologyAreaOf(entry) !== null : psychologyAreaOf(entry) !== area)) return false;
    if (language && !(entry.language ?? "").toLowerCase().includes(language)) return false;
    if (mode && !(entry.modality ?? "").toLowerCase().includes(mode)) return false;
    if (statusFilter && statusOf(entry, nowDate) !== statusFilter) return false;
    if (hideIncompatible && eligibilityOf(entry, residence) === "incompatible") return false;
    if (recent && !isRecent(entry.publishedAt, now)) return false;
    return [entry.title, entry.organization, entry.location].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a, b) => {
    if (sortBy === "org") return (a.organization ?? a.title).localeCompare(b.organization ?? b.title, "es");
    if (sortBy === "closing") {
      const aFuture = a.closesAt && Date.parse(a.closesAt) > now ? Date.parse(a.closesAt) : Number.POSITIVE_INFINITY;
      const bFuture = b.closesAt && Date.parse(b.closesAt) > now ? Date.parse(b.closesAt) : Number.POSITIVE_INFINITY;
      if (aFuture !== bFuture) return aFuture - bFuture;
    }
    return sortNewest(a, b);
  });
  const activeAgenda = entries.filter(entry => entry.closesAt && statusOf(entry, nowDate) === "open"
    && eligibilityOf(entry, residence) !== "incompatible")
    .sort((a, b) => a.closesAt!.localeCompare(b.closesAt!));
  const urgentAgenda = activeAgenda.filter(entry => closingSoon(entry, nowDate));
  const laterAgenda = activeAgenda.filter(entry => !closingSoon(entry, nowDate));
  const navCounts: Partial<Record<View, number>> = {
    inbox: entries.filter(entry => entry.category !== "startup" && entry.decision !== "dismissed").length,
    startups: entries.filter(entry => entry.category === "startup" && entry.decision !== "dismissed").length,
    agenda: activeAgenda.length,
  };
  const descriptions: Record<View, string> = {
    inbox: "Revisa ofertas y convocatorias, guarda las que te interesen y vuelve a ellas cuando quieras.",
    startups: "Señales procedentes de premios, financiamiento y convocatorias que vale la pena seguir.",
    agenda: "Cierres confirmados de vacantes y hackatones.",
    metrics: "Rendimiento de las fuentes en los últimos 7 días.",
    plan: "Cómo investiga el agente y qué presupuesto usa por pista.",
    history: "Registro de oportunidades detectadas, actualizadas y compartidas.",
    shared: "Solo las vacantes de Psicología que decidas liberar.",
    sources: "Últimas verificaciones y frecuencia de búsqueda por fuente.",
    profile: "Preferencias y experiencia para preparar tus mensajes.",
  };
  return <div className="workspace">
    <a className="skip" href="#contenido">Saltar al contenido</a>
    <aside className={"sidebar" + (mobileMenu ? " visible-mobile" : "")}>
      <div className="brand"><strong>Archivo</strong><small>Espacio privado</small></div>
      <nav aria-label="Secciones">
        {(["inbox", "startups", "agenda", "history", "metrics", "plan"] as const).map(item => <button key={item} className={view === item && category === "all" ? "active" : ""} onClick={() => navigate(item)}><span>{viewLabels[item]}</span>{state && navCounts[item as View] !== undefined && <span className="nav-count" aria-hidden="true">{navCounts[item as View]}</span>}</button>)}
        <div className="nav-group"><span>Búsquedas guardadas</span>{categories.filter(item => item !== "unknown" && item !== "startup").map(item => {
          const count = entries.filter(entry => entry.category === item && entry.decision !== "dismissed").length;
          return <button key={item} className={category === item ? "active" : ""} onClick={() => navigate("inbox", item)}><span>{categoryLabels[item]}</span>{state && <span className="nav-count" aria-hidden="true">{count}</span>}</button>;
        })}</div>
        <div className="nav-group">{(["shared", "sources"] as const).map(item =>
          <button key={item} className={view === item ? "active" : ""} onClick={() => navigate(item)}>{viewLabels[item]}</button>)}</div>
      </nav>
      <button className="profile-nav" onClick={() => navigate("profile")}>{state?.profile.name ?? "Alonso"} · Perfil</button>
    </aside>
    <div className="surface">
      <header className="toolbar">
        <div className="toolbar-context"><button className="mobile-menu" aria-expanded={mobileMenu} onClick={() => setMobileMenu(value => !value)}>Menú</button><span>{title}</span></div>
        <div className="actions">
          <button disabled={busy} onClick={() => act({ type: "search" })}>{busy ? "Procesando…" : "Buscar ahora"}</button>
          <button className="primary" disabled={busy} onClick={() => { setError(""); setImporting(true); }}>Añadir enlace</button>
        </div>
      </header>
      <main id="contenido" className={"workspace-content" + (chosen ? " with-detail" : "")}>
        <div className="main-column">
          <h1>{title}</h1><p className="intro muted">{descriptions[view]}</p>
          {(notice || error) && <div className={"notice global-notice " + (error ? "warning" : "")} role={error ? "alert" : "status"}>{error || notice}</div>}
          {!state && !error && <p role="status" className="empty">Abriendo tu bandeja…</p>}
          {state && (view === "inbox" || view === "startups") && <>
            <div className="tabs" aria-label="Estado de revisión">{tabs.map(t => {
              const count = t.key === "all"
                ? baseEntries.filter(entry => entry.decision !== "dismissed").length
                : baseEntries.filter(entry => entry.decision === t.key).length;
              return <button key={t.key} aria-pressed={tab === t.key} className={tab === t.key ? "active-tab" : ""} onClick={() => setTab(t.key)}><span>{t.label}</span><span className="tab-count" aria-hidden="true">{count}</span></button>;
            })}</div>
            <div className="filters">
              <input aria-label="Buscar un cargo, empresa o ciudad" placeholder="Buscar un cargo, empresa o ciudad" value={query} onChange={e => setQuery(e.target.value)} />
              <select aria-label="País" value={country} onChange={e => { setCountry(e.target.value); setCity(""); }}><option value="">País</option><option value="chile">Chile</option><option value="brasil">Brasil</option></select>
              <select aria-label="Ciudad" value={city} onChange={e => setCity(e.target.value)}><option value="">Ciudad</option>{cityOptions.map(item => <option key={item} value={item}>{item}</option>)}</select>
              {areaOptions.length > 0 && <select aria-label="Área de psicología" value={area} onChange={e => setArea(e.target.value as typeof area)}><option value="">Área</option>{areaOptions.map(item => <option key={item} value={item}>{item === "unclassified" ? "Sin área específica" : psychologyAreaLabels[item]}</option>)}</select>}
              <select aria-label="Idioma" value={language} onChange={e => setLanguage(e.target.value)}><option value="">Idioma</option><option value="español">Español</option><option value="portugués">Portugués</option></select>
              <select aria-label="Modalidad" value={mode} onChange={e => setMode(e.target.value)}><option value="">Modalidad</option><option value="presencial">Presencial</option><option value="remoto">Remoto</option><option value="híbrido">Híbrida</option></select>
              <select aria-label="Vigencia" value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}><option value="">Vigencia</option><option value="open">Abiertas</option><option value="pending">Por verificar</option><option value="announced">Edición anunciada</option><option value="closed">Cerradas</option></select>
              <select aria-label="Ordenar por" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}><option value="newest">Más recientes</option><option value="closing">Cierra pronto</option><option value="org">Organización A–Z</option></select>
              <button className={recent ? "selected-filter" : ""} aria-pressed={recent} onClick={() => setRecent(!recent)}>Últimas 24 h</button>
              <button className={hideIncompatible ? "selected-filter" : ""} aria-pressed={hideIncompatible} onClick={() => setHideIncompatible(!hideIncompatible)}>Ocultar incompatibles</button>
              {hasActiveFilters && <button type="button" onClick={clearFilters}>Limpiar filtros</button>}
            </div>
            <div className="results-bar muted">Mostrando {results.length} {results.length === 1 ? "oportunidad" : "oportunidades"}</div>
            {!entries.length ? <div className="panel"><h2>Todavía no hay oportunidades</h2>
              <p className="muted">Ejecuta una búsqueda para encontrar oportunidades o guarda un aviso desde su enlace.</p>
              <div className="actions"><button className="primary" disabled={busy} onClick={() => void act({ type: "search" })}>Buscar ahora</button><button disabled={busy} onClick={() => { setError(""); setImporting(true); }}>Añadir enlace</button></div>
            </div> : <EntryTable entries={results} selected={selected} select={setSelected} residence={residence} now={nowDate} />}
          </>}
          {state && view === "agenda" && <>
            {!!urgentAgenda.length && <><h2 className="section-title">Cierran en los próximos 7 días</h2>
              <AgendaTable entries={urgentAgenda} selected={selected} select={setSelected} now={new Date(now)} /></>}
            {!!laterAgenda.length && <><h2 className="section-title">Otros cierres confirmados</h2>
              <AgendaTable entries={laterAgenda} selected={selected} select={setSelected} now={new Date(now)} /></>}
            {!activeAgenda.length && <div className="panel"><h2>Sin cierres confirmados por ahora</h2>
              <p className="muted">Busca nuevas oportunidades o añade un aviso con fecha de cierre.</p>
              <div className="actions"><button className="primary" disabled={busy} onClick={() => void act({ type: "search" })}>Buscar ahora</button><button disabled={busy} onClick={() => { setError(""); setImporting(true); }}>Añadir enlace</button></div>
            </div>}
          </>}
          {state && view === "history" && <>
            <div className="tabs" aria-label="Filtrar actividad">{(Object.keys(historyFilterLabels) as HistoryFilter[]).map(item => <button key={item} aria-pressed={historyFilter === item} className={historyFilter === item ? "active-tab" : ""} onClick={() => setHistoryFilter(item)}>{historyFilterLabels[item]}</button>)}</div>
            {(() => {
              const rows = state.history.filter(event => historyMatches(event.label, historyFilter));
              if (!rows.length) return <p className="empty">{state.history.length ? "Sin actividad con este filtro." : "Todavía no hay actividad."}</p>;
              return <div className="table-wrap"><table>
                <thead><tr><th>Oportunidad</th><th>Fecha</th><th>Actividad</th><th>Observación</th></tr></thead>
                <tbody>{rows.map(event => <tr key={event.id}>
                  <td><button className="row-link" onClick={() => setSelected(event.entryId)}>{event.title}</button></td>
                  <td>{formatDate(event.at)}</td>
                  <td>{event.label}</td>
                  <td>{event.detail ?? <span className="muted">—</span>}</td>
                </tr>)}</tbody>
              </table></div>;
            })()}
          </>}
          {state && view === "metrics" && <MetricsPanel metrics={summarizeMetrics(state, nowDate)} />}
          {state && view === "plan" && <AgentPlan running={Boolean(state.running)} briefs={entries.filter(entry => entry.aiBrief).sort((a, b) => (b.aiBrief?.generatedAt ?? "").localeCompare(a.aiBrief?.generatedAt ?? "")).slice(0, 5).map(entry => ({ title: entry.title, model: entry.aiBrief?.model ?? "—", at: entry.aiBrief?.generatedAt ?? "" }))} steps={summarizePlan(state.runs, id => {
            const scope = (payload?.sources ?? []).find(source => source.id === id)?.scope;
            return scope === "fast" || scope === "standard" || scope === "broad" ? scope : null;
          })} />}
          {state && view === "shared" && <>
            <div className="panel stack"><h2>Invitar a un colega</h2>
              <p className="muted">La invitación da acceso de lectura a la lista compartida de Psicología.</p>
              <form className="stack" onSubmit={event => {
                event.preventDefault();
                if (!inviteEmail.trim()) { setError("Escribe el correo de la persona invitada."); return; }
                void (async () => {
                  const result = await act({ type: "invite", email: inviteEmail.trim() });
                  if (result) setInviteEmail("");
                })();
              }}>
                <label>Correo de la persona<input type="email" required maxLength={320} value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="correo@ejemplo.cl" disabled={busy} /></label>
                <div className="notice"><strong>Permiso de lectura</strong><p>Puede filtrar la lista y abrir los enlaces originales.</p></div>
                {state.invites.filter(item => Date.parse(item.expiresAt) > now).length >= 10 && <div className="notice warning" role="status"><strong>10 de 10 invitaciones activas</strong><p>Solo se pueden mantener 10 invitaciones activas. Revoca una antes de crear otra.</p></div>}
                <div className="actions"><button type="button" onClick={() => document.getElementById("invites-admin")?.scrollIntoView({ behavior: "smooth" })}>Administrar invitaciones</button><button className="primary" type="submit" disabled={busy || state.invites.filter(item => Date.parse(item.expiresAt) > now).length >= 10}>Crear invitación</button></div>
              </form>
              {invite && <div className="actions"><input aria-label="Enlace de invitación" readOnly value={invite} onFocus={event => event.target.select()} /><button onClick={async () => {
                try { await navigator.clipboard.writeText(invite); setNotice("Enlace copiado."); } catch { setNotice("Selecciona el enlace para copiarlo."); }
              }}>Copiar enlace</button></div>}
              <ul className="ledger" id="invites-admin">{state.invites.filter(item => Date.parse(item.expiresAt) > now).map(item => <li key={item.id}><div>{item.email ?? "Invitación"} <small>Vence {formatDate(item.expiresAt)}</small></div><button disabled={busy} onClick={() => { setInvite(""); void act({ type: "revoke", id: item.id }); }}>Revocar</button></li>)}</ul>
            </div>
            <h2 className="section-title">Vacantes liberadas</h2>
            <EntryTable entries={entries.filter(entry => entry.sharedAt && canShare(entry, new Date(now)))} selected={selected} select={setSelected} residence={state.profile.residence} now={new Date(now)} />
          </>}
          {state && view === "sources" && <>
            <div className="sources-layout">
              <div className="panel"><h2>Fuentes de búsqueda</h2><ul className="ledger">{payload.sources.map(source => {
                const last = state.sources[source.id];
                const effective = (source.scope === "fast" || source.scope === "standard") ? state.cadence?.[source.scope] ?? source.minutes : source.minutes;
                return <li key={source.id}><div><strong>{source.label}</strong><small>{cadenceLabel(effective)} · {last?.lastAt ? "Última comprobación: " + formatDate(last.lastAt) : "Sin ejecución confirmada"}</small></div>
                  <span className={"tag " + (last?.status === "error" ? "pending" : "open")}>{!source.available ? "Por conectar" : last?.status === "error" ? "Reintento pendiente" : "Disponible"}</span></li>;
              })}</ul>
                {payload.sources.some(source => state.sources[source.id]?.status === "error") && <div className="notice warning" role="status">
                  <strong>Límite de solicitudes o fuente sin respuesta</strong>
                  {payload.sources.filter(source => state.sources[source.id]?.status === "error").map(source => {
                    const last = state.sources[source.id];
                    return <p key={source.id}>{source.label}: {last?.message ?? "El proveedor limitó las consultas o no respondió."}{last?.nextAt ? ` Próximo intento: ${formatDate(last.nextAt)}.` : ""} Si vuelve a fallar, la espera sube.</p>;
                  })}
                </div>}
              </div>
              <div className="panel"><h2>Horario de búsqueda</h2>
                <p className="muted">Horario de Santiago · ejemplo de configuración</p>
                <form className="stack" onSubmit={saveCadence}>
                  <label>Vacantes rápidas (min)<input type="number" min={5} max={1440} value={cadenceFast} onChange={e => setCadenceFast(e.target.value)} placeholder="Cada 30 min" /></label>
                  <label>Resto de vacantes (min)<input type="number" min={5} max={1440} value={cadenceStandard} onChange={e => setCadenceStandard(e.target.value)} placeholder="Cada 60 min" /></label>
                  <p className="muted">Descubrimiento de startups y eventos: cada 12 horas, con revisión extra al detectar una pista.</p>
                  <button className="primary" disabled={busy}>Guardar frecuencia</button>
                </form>
              </div>
            </div>
            <div className="panel"><h2>Alertas de LinkedIn</h2>
              <p className="muted">{payload.alertInbox ? "Reenvía las alertas a " + payload.alertInbox + ". Solo se guardarán los enlaces de empleo." : "Buzón por conectar. También puedes pegar un enlace de LinkedIn en la bandeja."}</p>
              <div className="actions"><button type="button" onClick={() => setImporting(true)} disabled={busy}>Configurar alertas de LinkedIn</button></div>
            </div>
            <div className="panel"><h2>Últimas ejecuciones</h2><ul className="ledger">{state.runs.slice(0, 10).map(run => <li key={run.id}><div>{formatDate(run.startedAt)}<small>{run.sources.map(s => s.status === "error" ? s.id + " sin respuesta" : s.found + " en " + s.id).join(" · ")}</small></div><span>{run.added} nuevas</span></li>)}</ul>{!state.runs.length && <p className="muted">Aún no se ha ejecutado una búsqueda.</p>}</div>
          </>}
          {state && view === "profile" && <ProfileForm profile={state.profile} busy={busy} act={act} />}
        </div>
        {chosen && state && <EntryDetail key={chosen.id} entry={chosen} profile={state.profile} now={new Date(now)} busy={busy} act={act} close={closeDetail} onBrief={handleBrief} history={state.history} />}
      </main>
    </div>
    {importing && <ImportDialog onClose={() => setImporting(false)} act={act} busy={busy} error={error} />}
  </div>;
}
