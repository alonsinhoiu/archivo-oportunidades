import { notFound } from "next/navigation";
import { getStore } from "../../../lib/storage";
import SharedList from "./shared-list";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function Shared({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getStore().guest(token);
  if (!data) notFound();
  return <>
    <header className="guest-header"><strong>Archivo</strong><span>Psicología</span><span>Lista de solo lectura</span></header>
    <main className="guest-content">
      <h1>Vacantes de Psicología</h1>
      <p className="muted">Explora las convocatorias compartidas y abre la fuente para postular.</p>
      <SharedList entries={data.entries} token={token} />
    </main>
  </>;
}
