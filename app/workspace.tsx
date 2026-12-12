"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { canShare, categories, categoryLabels, cityOf, closeLabel, closingSoon, decisionLabels, eligibilityOf, formatDate, isRecent, psychologyAreaLabels, psychologyAreaOf, statusLabels, statusOf, type Category, type Entry, type EntryBrief, type Profile, type PsychologyArea, type State } from "../lib/domain";
import { EntryDetail, type Act } from "./entry-detail";

type Payload = {
  asOf: number;
  alertInbox: string | null;
  state: Omit<State, "invites"> & { invites: Omit<State["invites"][number], "hash">[] };
  sources: { id: string; label: string; minutes: number; available: boolean }[];
};
type View = "inbox" | "startups" | "agenda" | "history" | "shared" | "sources" | "profile";
const viewLabels: Record<View, string> = {
  inbox: "Oportunidades", startups: "Startups", agenda: "Agenda", history: "Historial",
  shared: "Lista compartida", sources: "Fuentes y alertas", profile: "Perfil privado",
};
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

function EntryTable({ entries, selected, select, residence, now, countdown = false }: { entries: Entry[]; selected: string; select: (entry: string) => void; residence: string; now: Date; countdown?: boolean }) {
  if (!entries.length) return <div className="empty">No hay oportunidades con estos filtros. Ajusta la búsqueda o añade un enlace.</div>;
  return <div className="table-wrap"><table>
    <thead><tr><th>Oportunidad</th><th>Ubicación</th><th>Idioma</th><th>Estado</th></tr></thead>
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
        <td>{entry.language ?? "Por confirmar"}</td>
        <td><span className={"tag " + status}>{statusLabels[status]}</span>
          {countdown && status === "open" && closeLabel(entry, now) && <small className="excluded">{closeLabel(entry, now)}</small>}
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
  const [mobileMenu, setMobileMenu] = useState(false);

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
  const handleBrief = useCallback((id: string, brief: EntryBrief) => {
    setPayload(prev => prev ? {
      ...prev,
      state: { ...prev.state, entries: prev.state.entries.map(item => item.id === id ? { ...item, aiBrief: brief } : item) },
    } : prev);
  }, []);

  function clearFilters() {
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
        {(["inbox", "startups", "agenda", "history"] as const).map(item => <button key={item} className={view === item && category === "all" ? "active" : ""} onClick={() => navigate(item)}><span>{viewLabels[item]}</span>{state && navCounts[item] !== undefined && <span className="nav-count" aria-hidden="true">{navCounts[item]}</span>}</button>)}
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
            <EntryTable entries={results} selected={selected} select={setSelected} residence={residence} now={nowDate} />
          </>}
          {state && view === "agenda" && <>
            {!!urgentAgenda.length && <><h2 className="section-title">Cierran en los próximos 7 días</h2>
              <EntryTable entries={urgentAgenda} selected={selected} select={setSelected} residence={state.profile.residence} now={new Date(now)} countdown /></>}
            {!!laterAgenda.length && <><h2 className="section-title">Otros cierres confirmados</h2>
              <EntryTable entries={laterAgenda} selected={selected} select={setSelected} residence={state.profile.residence} now={new Date(now)} countdown /></>}
            {!activeAgenda.length && <p className="empty">Sin cierres confirmados por ahora.</p>}
          </>}
          {state && view === "history" && <div className="panel"><ul className="ledger">{state.history.map(event => <li key={event.id}><div><button className="row-link" onClick={() => setSelected(event.entryId)}>{event.title}</button><small>{event.label}</small></div><time dateTime={event.at}>{formatDate(event.at)}</time></li>)}</ul>{!state.history.length && <p className="muted">Todavía no hay actividad.</p>}</div>}
          {state && view === "shared" && <>
            <div className="panel stack"><h2>Acceso de colegas</h2>
              <p className="muted">Cada enlace da acceso de lectura durante 30 días. Puedes revocarlo aquí.</p>
              <button className="primary" onClick={() => act({ type: "invite" })} disabled={busy}>Crear enlace de invitación</button>
              {invite && <div className="actions"><input aria-label="Enlace de invitación" readOnly value={invite} onFocus={event => event.target.select()} /><button onClick={async () => {
                try { await navigator.clipboard.writeText(invite); setNotice("Enlace copiado."); } catch { setNotice("Selecciona el enlace para copiarlo."); }
              }}>Copiar enlace</button></div>}
              <ul className="ledger">{state.invites.filter(item => Date.parse(item.expiresAt) > now).map(item => <li key={item.id}><div>Invitación <small>Vence {formatDate(item.expiresAt)}</small></div><button disabled={busy} onClick={() => { setInvite(""); void act({ type: "revoke", id: item.id }); }}>Revocar</button></li>)}</ul>
            </div>
            <h2 className="section-title">Vacantes liberadas</h2>
            <EntryTable entries={entries.filter(entry => entry.sharedAt && canShare(entry, new Date(now)))} selected={selected} select={setSelected} residence={state.profile.residence} now={new Date(now)} />
          </>}
          {state && view === "sources" && <>
            <div className="panel"><h2>Fuentes de búsqueda</h2><ul className="ledger">{payload.sources.map(source => {
              const last = state.sources[source.id];
              return <li key={source.id}><div><strong>{source.label}</strong><small>Cada {source.minutes < 60 ? source.minutes + " min" : source.minutes / 60 + " h"} · {last?.lastAt ? "Última verificación " + formatDate(last.lastAt) : "Sin ejecución confirmada"}</small></div>
                <span className={"tag " + (last?.status === "error" ? "pending" : "open")}>{!source.available ? "Por conectar" : last?.status === "error" ? "Reintento pendiente" : "Disponible"}</span></li>;
            })}</ul></div>
            <div className="panel"><h2>Alertas de LinkedIn</h2>
              <p className="muted">{payload.alertInbox ? "Reenvía las alertas a " + payload.alertInbox + ". Solo se guardarán los enlaces de empleo." : "Buzón por conectar. También puedes pegar un enlace de LinkedIn en la bandeja."}</p>
            </div>
            <div className="panel"><h2>Últimas ejecuciones</h2><ul className="ledger">{state.runs.slice(0, 10).map(run => <li key={run.id}><div>{formatDate(run.startedAt)}<small>{run.sources.map(s => s.status === "error" ? s.id + " sin respuesta" : s.found + " en " + s.id).join(" · ")}</small></div><span>{run.added} nuevas</span></li>)}</ul>{!state.runs.length && <p className="muted">Aún no se ha ejecutado una búsqueda.</p>}</div>
          </>}
          {state && view === "profile" && <ProfileForm profile={state.profile} busy={busy} act={act} />}
        </div>
        {chosen && state && <EntryDetail key={chosen.id} entry={chosen} profile={state.profile} now={new Date(now)} busy={busy} act={act} close={closeDetail} onBrief={handleBrief} />}
      </main>
    </div>
    {importing && <ImportDialog onClose={() => setImporting(false)} act={act} busy={busy} error={error} />}
  </div>;
}
