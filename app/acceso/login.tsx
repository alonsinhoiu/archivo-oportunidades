"use client";

import { createClient } from "@aws-amplifygen3/backend-client-js";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function Login({ endpoint, publishableKey }: { endpoint: string; publishableKey: string }) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setNotice("");
    try {
      const client = createClient(endpoint, publishableKey, { auth: { sessionStore: "cookie" } });
      const { error } = await client.auth.signIn.email({ email: String(values.get("email")), password: String(values.get("password")) });
      if (error) { setNotice("Revisa el correo y la contraseña de tu cuenta."); return; }
      router.replace("/");
    } catch { setNotice("No pudimos conectar con el servicio de acceso."); }
    finally { setBusy(false); }
  }
  return <form className="stack" onSubmit={submit}>
    <label>Correo electrónico<input name="email" type="email" autoComplete="username" required /></label>
    <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
    <button className="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
    {notice && <p role="alert">{notice}</p>}
  </form>;
}
