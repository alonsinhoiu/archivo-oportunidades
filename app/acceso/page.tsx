import { redirect } from "next/navigation";
import { currentOwner } from "../../lib/auth";
import Login from "./login";

export const dynamic = "force-dynamic";

export default async function Access() {
  if (await currentOwner()) redirect("/");
  const endpoint = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  return <main className="auth-page">
    <div className="auth-brand"><strong>Archivo</strong><h1>Oportunidades</h1></div>
    <div className="auth-body"><h2>Ingresar a Archivo</h2>
    {endpoint && key ? <Login endpoint={endpoint} publishableKey={key} /> : <p>Abre Archivo desde el servidor local o configura el backend de Amplify.</p>}</div>
  </main>;
}
