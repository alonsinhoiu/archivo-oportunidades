"use client";

import { useState } from "react";
import { formatDate, type SharedEntry } from "../../../lib/domain";

export default function SharedList({ entries }: { entries: SharedEntry[] }) {
  const [country, setCountry] = useState("");
  const [mode, setMode] = useState("");
  const matches = entries.filter(entry => (!country || (entry.location ?? "").toLowerCase().includes(country))
    && (!mode || (entry.modality ?? "").toLowerCase().includes(mode)));
  return <>
    {!!entries.length && <div className="filters">
      <select aria-label="País" value={country} onChange={e => setCountry(e.target.value)}>
        <option value="">Todos los países</option><option value="chile">Chile</option><option value="brasil">Brasil</option>
      </select>
      <select aria-label="Modalidad" value={mode} onChange={e => setMode(e.target.value)}>
        <option value="">Todas las modalidades</option><option value="presencial">Presencial</option><option value="remoto">Remoto</option>
      </select>
    </div>}
    {matches.length ? <div className="guest-list">
      {matches.map(entry => <article key={entry.id} className="guest-card">
        <div><h2>{entry.title}</h2><p className="muted">{[entry.organization, entry.location, entry.modality].filter(Boolean).join(" · ")}</p>
        {entry.summary && <p>{entry.summary}</p>}
        {!!entry.requirements.length && <ul>{entry.requirements.map((item, index) => <li key={index}>{item}</li>)}</ul>}</div>
        <div className="guest-action"><span className="tag">{entry.closesAt ? formatDate(entry.closesAt) : "Cierre por confirmar"}</span>
        <a className="button primary" href={entry.actionUrl} target="_blank" rel="noopener noreferrer">Abrir aviso original</a></div>
      </article>)}</div> : <p className="empty">{entries.length ? "No hay vacantes con estos filtros." : "Por ahora no hay vacantes compartidas."}</p>}
  </>;
}
