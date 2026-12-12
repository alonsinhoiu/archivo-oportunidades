"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDate, type SharedEntry } from "../../../lib/domain";

type CountryFilter = "" | "chile" | "brasil";
type ModeFilter = "" | "presencial" | "remoto";

export default function SharedList({ entries, token }: { entries: SharedEntry[]; token: string }) {
  const [country, setCountry] = useState<CountryFilter>("");
  const [mode, setMode] = useState<ModeFilter>("");
  const matches = entries.filter(entry =>
    (!country || (entry.location ?? "").toLowerCase().includes(country)) &&
    (!mode || (entry.modality ?? "").toLowerCase().includes(mode)));
  const pill = (active: boolean) => active ? "selected-filter" : undefined;
  return <>
    {!!entries.length && <div className="filters" aria-label="Filtros">
      <button type="button" className={pill(!country && !mode)} aria-pressed={!country && !mode} onClick={() => { setCountry(""); setMode(""); }}>Todas</button>
      <button type="button" className={pill(country === "chile")} aria-pressed={country === "chile"} onClick={() => setCountry(country === "chile" ? "" : "chile")}>Chile</button>
      <button type="button" className={pill(country === "brasil")} aria-pressed={country === "brasil"} onClick={() => setCountry(country === "brasil" ? "" : "brasil")}>Brasil</button>
      <button type="button" className={pill(mode === "presencial")} aria-pressed={mode === "presencial"} onClick={() => setMode(mode === "presencial" ? "" : "presencial")}>Presencial</button>
      <button type="button" className={pill(mode === "remoto")} aria-pressed={mode === "remoto"} onClick={() => setMode(mode === "remoto" ? "" : "remoto")}>Remoto</button>
    </div>}
    {matches.length ? <div className="table-wrap"><table>
      <thead><tr><th>Vacante</th><th>Ubicación</th><th>Modalidad</th><th>Cierre</th></tr></thead>
      <tbody>{matches.map(entry => <tr key={entry.id}>
        <td><Link className="row-link" href={`/compartidas/${token}/${entry.id}`}>{entry.title}</Link><small>{entry.organization}</small></td>
        <td>{entry.location ?? "Por confirmar"}</td>
        <td>{entry.modality ?? "Por confirmar"}</td>
        <td>{entry.deadlineText ?? (entry.closesAt ? formatDate(entry.closesAt) : "Por confirmar")}</td>
      </tr>)}</tbody>
    </table></div> : <p className="empty">{entries.length ? "No hay vacantes con estos filtros." : "Por ahora no hay vacantes compartidas."}</p>}
  </>;
}
