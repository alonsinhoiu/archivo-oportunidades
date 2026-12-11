"use client";

import { useState, type FormEvent } from "react";
import { canShare, categoryLabels, decisions, decisionLabels, eligibilityOf, formatDate, statusLabels, statusOf, type Decision, type Entry, type Profile } from "../lib/domain";

export type Act = (params: Record<string, unknown>, options?: { closeModal?: boolean }) => Promise<Record<string, unknown> | null>;

export function EntryDetail({ entry, profile, now, busy, act, close }: { entry: Entry; profile: Profile; now: Date; busy: boolean; act: Act; close: () => void }) {
  const [language, setLanguage] = useState<"es" | "pt">(entry.language === "Portugués" || /Brasil/.test(entry.location ?? "") ? "pt" : "es");
  const [draft, setDraft] = useState(entry.draft);
  const [decision, setDecision] = useState<Decision>(entry.decision);
  const [note, setNote] = useState(entry.note);
  const [confirm, setConfirm] = useState(false);
  const status = statusOf(entry, now);
  const eligibility = eligibilityOf(entry, profile.residence);
  const website = entry.actionUrl ?? entry.canonicalUrl;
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
    <div className="pills"><span className={"tag " + status}>{statusLabels[status]}</span><span className="tag">{categoryLabels[entry.category]}</span></div>
    {entry.needsReview && <p className="notice warning">Hay datos pendientes de verificar. El enlace queda guardado.</p>}
    {entry.eligibilityNotes && <p className={"notice " + (eligibility === "incompatible" ? "warning" : "")}>{entry.eligibilityNotes}</p>}
    {entry.summary && <p>{entry.summary}</p>}
    <section>
      <h3>Fuente y fechas</h3>
      <dl className="dates">
        <dt>Detectada</dt><dd>{formatDate(entry.detectedAt)}</dd>
        {entry.publishedAt && <><dt>Publicado</dt><dd>{entry.publishedAt.length === 10 ? entry.publishedAt : formatDate(entry.publishedAt)}</dd></>}
        {entry.salary && <><dt>Sueldo</dt><dd>{entry.salary}</dd></>}
        <dt>Cierre</dt><dd>{entry.deadlineText ?? formatDate(entry.closesAt)}</dd>
      </dl>
      <ul className="sources-list">{entry.evidence.map(e => <li key={e.url}><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> <span className="muted">· {e.role === "official" ? "Oficial" : e.role === "context" ? "Contexto" : "Enlace añadido"}</span></li>)}</ul>
      <div className="actions">
        <a className="button" href={website} target="_blank" rel="noreferrer">Abrir aviso</a>
        {entry.needsReview || status === "pending" ? <button disabled={busy} onClick={() => act({ type: "import", url: entry.canonicalUrl })}>Verificar enlace</button> : null}
      </div>
    </section>
    {!!entry.requirements.length && <section><h3>Requisitos del aviso</h3><ul>{entry.requirements.map((item, i) => <li key={i}>{item}</li>)}</ul></section>}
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
