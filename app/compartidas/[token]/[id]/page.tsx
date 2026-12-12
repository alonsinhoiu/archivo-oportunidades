import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDate } from "../../../../lib/domain";
import { getStore } from "../../../../lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SharedEntryPage({ params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const data = await getStore().guest(token);
  const entry = data?.entries.find(item => item.id === id);
  if (!entry) notFound();
  return <>
    <header className="guest-header"><strong>Archivo</strong><span>Psicología</span><span>Lista de solo lectura</span></header>
    <main className="guest-content">
      <h1>{entry.title}</h1>
      <p className="muted">{[entry.organization, entry.location, entry.modality].filter(Boolean).join(" · ")}</p>
      <section className="guest-card">
        <div>
          <h2>Requisitos y modalidad</h2>
          {entry.summary ? <p>{entry.summary}</p> : null}
          {!!entry.requirements.length && <ul>{entry.requirements.map((item, index) => <li key={index}>{item}</li>)}</ul>}
          <p><span className="tag pending">{entry.deadlineText ?? (entry.closesAt ? formatDate(entry.closesAt) : "Cierre por confirmar")}</span></p>
          <div className="guest-action">
            <a className="button primary" href={entry.actionUrl} target="_blank" rel="noopener noreferrer">Abrir aviso original</a>
            <Link className="button" href={`/compartidas/${token}`}>Volver a la lista</Link>
          </div>
        </div>
      </section>
    </main>
  </>;
}
