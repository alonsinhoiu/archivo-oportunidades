"use client";

import { useEffect, useState, type FormEvent } from "react";
import { canShare, categoryLabels, decisions, decisionLabels, eligibilityOf, formatDate, psychologyAreaLabels, psychologyAreaOf, statusLabels, statusOf, type Activity, type Decision, type Entry, type EntryBrief, type Profile } from "../lib/domain";

export type Act = (params: Record<string, unknown>, options?: { closeModal?: boolean }) => Promise<Record<string, unknown> | null>;

export function EntryDetail({ entry, profile, now, busy, act, close, onBrief, history }: { entry: Entry; profile: Profile; now: Date; busy: boolean; act: Act; close: () => void; onBrief?: (id: string, brief: EntryBrief) => void; history?: Activity[] }) {
  const [language, setLanguage] = useState<"es" | "pt">(entry.language === "Portugués" || /Brasil/.test(entry.location ?? "") ? "pt" : "es");
  const [draft, setDraft] = useState(entry.draft);
  const [decision, setDecision] = useState<Decision>(entry.decision);
  const [note, setNote] = useState(entry.note);
  const [confirm, setConfirm] = useState(false);
  const [brief, setBrief] = useState<EntryBrief | null>(entry.aiBrief ?? null);
  const [summarizing, setSummarizing] = useState(!entry.aiBrief);
  useEffect(() => {
    if (entry.aiBrief) return;
    const controller = new AbortController();
    let active = true;
    fetch("/api/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "summarize", id: entry.id }),
      signal: controller.signal,
    })
      .then(async res => (res.ok ? await res.json() as { aiBrief?: EntryBrief | null } : null))
      .then(data => {
        if (!active || !data?.aiBrief) return;
        setBrief(data.aiBrief);
        onBrief?.(entry.id, data.aiBrief);
      })
      .catch(() => {})
      .finally(() => { if (active) setSummarizing(false); });
    return () => { active = false; controller.abort(); };
  }, [entry.id, entry.aiBrief, onBrief]);
  const status = statusOf(entry, now);
  const eligibility = eligibilityOf(entry, profile.residence);
  const psychArea = psychologyAreaOf(entry);
  const website = entry.actionUrl ?? entry.canonicalUrl;
  const official = entry.evidence.filter(item => item.role === "official");
  const unofficial = entry.evidence.filter(item => item.role !== "official");
  const lastCheck = official.length
    ? official.map(item => item.checkedAt).sort().reverse()[0]
    : entry.checkedAt;
  const trail = (history ?? []).filter(item => item.entryId === entry.id).slice(0, 8);
  const mail = entry.contact ? "mailto:" + entry.contact + "?subject=" + encodeURIComponent(
    (language === "pt" ? "Interesse na vaga de " : "Interés en la vacante de ") + entry.title,
  ) + "&body=" + encodeURIComponent(draft) : "";
  async function buildDraft() {
    const result = await act({ type: "draft", id: entry.id, language });
    if (typeof result?.draft === "string") setDraft(result.draft);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    await act({ type: "update", id: entry.id, decision, note, draft });
  }
  return <aside className="detail" aria-label="Ficha privada">
    <div className="detail-top"><button type="button" onClick={close}>Cerrar ficha</button></div>
    <h2>{entry.title}</h2>
    <p className="detail-company">{entry.organization}</p>
    <p className="muted">{[entry.location, entry.modality, entry.language].filter(Boolean).join(" · ") || "Ubicación e idioma por confirmar"}</p>
    <div className="pills"><span className={"tag " + status}>{statusLabels[status]}</span><span className="tag">{categoryLabels[entry.category]}</span>{psychArea && <span className="tag area">{psychologyAreaLabels[psychArea]}</span>}</div>
    {entry.needsReview && <p className="notice warning">Hay datos pendientes de verificar. El enlace queda guardado.</p>}
    {entry.eligibilityNotes && <p className={"notice " + (eligibility === "incompatible" ? "warning" : "")}>{entry.eligibilityNotes}</p>}
    {brief ? <div className="ai-brief">
      <div className="ai-brief-head"><h3>Resumen del aviso</h3><span className="tag signal">IA</span></div>
      <p>{brief.overview}</p>
      {!!brief.responsibilities.length && <><h4>Qué harás</h4><ul>{brief.responsibilities.map((item, i) => <li key={i}>{item}</li>)}</ul></>}
      {!!brief.conditions.length && <><h4>Condiciones clave</h4><ul>{brief.conditions.map((item, i) => <li key={i}>{item}</li>)}</ul></>}
      {!!brief.requirements.length && <><h4>Requisitos</h4><ul>{brief.requirements.map((item, i) => <li key={i}>{item}</li>)}</ul></>}
      {brief.application && <><h4>Postulación</h4><p>{brief.application}</p></>}
      {entry.summary && <details className="raw-summary"><summary>Ver extracto original del aviso</summary><p>{entry.summary}</p></details>}
    </div> : <>
      {summarizing && <p className="muted ai-loading">Preparando resumen con IA…</p>}
      {entry.summary && <p>{entry.summary}</p>}
    </>}
    <section>
      <h3>Fuente y fechas</h3>
      <dl className="dates">
        <dt>Detectada</dt><dd>{formatDate(entry.detectedAt)}</dd>
        {entry.publishedAt && <><dt>Publicado</dt><dd>{entry.publishedAt.length === 10 ? entry.publishedAt : formatDate(entry.publishedAt)}</dd></>}
        {entry.salary && <><dt>Sueldo</dt><dd>{entry.salary}</dd></>}
        <dt>Cierre</dt><dd>{entry.deadlineText ?? formatDate(entry.closesAt)}</dd>
      </dl>
      <div className="actions">
        <a className="button" href={website} target="_blank" rel="noreferrer">Abrir aviso</a>
        {entry.needsReview || status === "pending" ? <button disabled={busy} onClick={() => act({ type: "import", url: entry.canonicalUrl })}>Verificar enlace</button> : null}
      </div>
    </section>
    {!!entry.requirements.length && <section><h3>Requisitos del aviso</h3><ul>{entry.requirements.map((item, i) => <li key={i}>{item}</li>)}</ul></section>}
    <section className="panel"><h3>Auditoría</h3>
      {official.length ? <>
        <h4>Fuente oficial</h4>
        <ul className="sources-list">{official.map(e => <li key={e.url}><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a></li>)}</ul>
        <p className="muted">Última comprobación · {formatDate(lastCheck)}</p>
      </> : <p className="muted">Sin fuente oficial confirmada. Los datos están pendientes de verificar.</p>}
      {!!unofficial.length && !!official.length && <div className="notice warning" role="status">
        <strong>Discrepancia por revisar</strong>
        <p>Hay {unofficial.length === 1 ? "una fuente no oficial" : `${unofficial.length} fuentes no oficiales`} además de la oficial. Revisa que coincidan antes de actuar.</p>
      </div>}
      {!!unofficial.length && <>
        <h4>{official.length ? "Otras fuentes" : "Enlaces añadidos"}</h4>
        <ul className="sources-list">{unofficial.map(e => <li key={e.url}><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> <span className="muted">· {e.role === "context" ? "Contexto" : "Enlace añadido"}</span></li>)}</ul>
      </>}
      {!!trail.length && <>
        <h4>Historial de verificación</h4>
        <ul className="ledger">{trail.map(item => <li key={item.id}><div>{item.label}</div><time dateTime={item.at}>{formatDate(item.at)}</time></li>)}</ul>
      </>}
    </section>
    {!!entry.followups.length && <section><h3>Pistas de seguimiento</h3><ul>{entry.followups.map(link => <li key={link}><a href={link} target="_blank" rel="noreferrer">{new URL(link).hostname}</a></li>)}</ul></section>}
    <form className="stack detail-form" onSubmit={save}>
      <section><h3>Estado y notas privadas</h3>
      <label>Estado<select value={decision} onChange={e => setDecision(e.target.value as Decision)}>{decisions.map(item => <option key={item} value={item}>{decisionLabels[item]}</option>)}</select></label>
      <label>Nota privada<textarea rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={3000} /></label></section>
      {(entry.kind === "job" || entry.kind === "signal") && <section><h3>{entry.kind === "signal" ? "Contacto con la startup" : "Correo de postulación"}</h3>
        {entry.contact ? <p>{entry.contactName ? entry.contactName + " · " : ""}{entry.contact}</p> : <p className="muted">{entry.kind === "signal" ? "Correo público de la startup sin verificar." : "Correo de postulación sin verificar."}</p>}
        <div className="actions">
          <label>Idioma del borrador<select value={language} onChange={e => setLanguage(e.target.value as "es" | "pt")}><option value="es">Español</option><option value="pt">Portugués</option></select></label>
          <button type="button" onClick={buildDraft} disabled={busy}>Preparar borrador</button>
        </div>
        <label>Borrador privado<textarea rows={5} value={draft} onChange={e => setDraft(e.target.value)} maxLength={3000} /></label>
        {mail && draft && <a className="button" href={mail}>Abrir mi correo</a>}
      </section>}
      <button className="primary" disabled={busy}>Guardar cambios</button>
    </form>
    {(entry.sharedAt || canShare(entry, now)) && <section>
      <h3>Compartir con colegas de Psicología</h3>
      {entry.sharedAt ? <button disabled={busy} onClick={() => act({ type: "publish", id: entry.id, publish: false })}>Retirar vacante</button> : <>
        <button disabled={busy} onClick={() => setConfirm(value => !value)}>Liberar vacante</button>
        {confirm && <div className="notice stack">
          <p>Se compartirá el cargo, la organización, sus requisitos y el enlace original. Tu contacto de postulación, notas y borrador quedan en la bandeja privada.</p>
          <button className="primary" disabled={busy} onClick={async () => {
            if (await act({ type: "publish", id: entry.id, publish: true })) setConfirm(false);
          }}>Confirmar publicación</button>
        </div>}
      </>}
    </section>}
  </aside>;
}
