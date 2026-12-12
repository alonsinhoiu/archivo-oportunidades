import assert from "node:assert/strict";
import { test } from "node:test";
import { importLink, changePublication, createInvite, revokeInvite, runDiscovery, updateCadence, updateEntry, makeDraft, updateProfile } from "../lib/engine";
import { closeLabel, closingSoon, eligibilityOf, groupOfEntry, groupOfSource, historyMatches, isRecent, publicUrl, statusOf, summarizeMetrics, summarizePlan, urlIdentity, type Observation } from "../lib/domain";
import { globallyRoutable } from "../lib/public-fetch";
import { blankObservation, reconcile } from "../lib/reconcile";
import { accorPostingLinks, chileTrabajosLinks, parseDevpostHackathons, parseMlhEvents, parsePublicPage, parseGetOnBoard, parseStartupFeed, urls } from "../lib/sources";
import { LocalStore } from "../lib/storage";
import { sources, runSources, type Source } from "../lib/discovery";
import { at, checkedAt, chileTrabajosDetailHTML, chileTrabajosListHTML, codegeistRulesHTML, devpostApiJSON, fixturePage, job, linkedJob, mlhEventsHTML, municipalHTML, publicJob, startupFeedXML, susHTML, twilioHTML } from "./fixtures";

delete process.env.META_MODEL_API_KEY;
delete process.env.MODEL_API_KEY;

const owner = "owner";
const source = (id: string, collect: Source["collect"]): Source => ({ id, label: id, minutes: 30, scope: "fast", collect });
const addJob = (store: LocalStore) => store.update(owner, state => reconcile(state, job, checkedAt).entry);

test("desde cero: un premio produce una señal y otra edición, ninguna vacante ficticia", async () => {
  const store = new LocalStore(":memory:");
  const selected = sources.filter(item => item.id === "sus");
  await runDiscovery(store, owner, { now: at, configured: selected, collect: (list, state, date) => runSources(list, state, date, fixturePage) });
  const { entries } = await store.get(owner);
  assert.deepEqual(entries.map(item => [item.kind, statusOf(item, at)]).sort(), [["event", "announced"], ["signal", "signal"]]);
  assert.equal(entries.find(item => item.kind === "signal")?.evidence.length, 2);
  assert.equal(entries.find(item => item.kind === "event")?.actionUrl, null);
});

test("la fuente municipal conserva el plazo con su huso y el requisito de CRP", () => {
  const [entry] = parsePublicPage(urls.erebango, municipalHTML, checkedAt);
  assert.equal(entry.closesAt, "2026-12-11T14:30:00.000Z");
  assert.deepEqual(entry.requirements, ["Formación en Psicología", "CRP activo"]);
  assert.equal(statusOf(entry, at), "open");
  assert.equal(statusOf(entry, new Date(entry.closesAt)), "closed");
});

test("hackatón online: conserva la restricción de Brasil y evita presumir elegibilidad", () => {
  const [entry] = parsePublicPage(urls.twilio, twilioHTML, checkedAt);
  assert.equal(entry.closesAt, "2027-01-26T01:00:00.000Z");
  assert.equal(eligibilityOf(entry, "BR"), "incompatible");
  assert.equal(eligibilityOf(entry, "CL"), "unknown");
  assert.equal(eligibilityOf(entry, ""), "unknown");
});

test("si solo hay anuncio de Twilio no se da por confirmada la elegibilidad ni la apertura", () => {
  const [entry] = parsePublicPage(urls.twilioAnnouncement, "<main>Join the Twilio Voice AI Hackathon.</main>", checkedAt);
  assert.equal(statusOf(entry, at), "pending");
  assert.equal(entry.externalId, parsePublicPage(urls.twilio, twilioHTML, checkedAt)[0].externalId);
  assert.equal(entry.closesAt, null);
});

test("una señal y un evento de un mismo artículo no se fusionan", async () => {
  const store = new LocalStore(":memory:");
  const incoming = parsePublicPage(urls.sus, susHTML, checkedAt);
  const announced = await importLink(store, owner, urls.sus, at, async () => incoming);
  await importLink(store, owner, urls.sus, at, async () => incoming);
  assert.equal(announced.kind, "signal");
  assert.equal((await store.get(owner)).entries.length, 2);
});

test("si un enlace ya se guardó y una fuente nueva lo verifica conserva identidad, notas y borrador", async () => {
  const store = new LocalStore(":memory:");
  const pending = await importLink(store, owner, linkedJob, at, async () => []);
  assert.equal(pending.needsReview, true);
  await updateEntry(store, owner, pending.id, { note: "Solo yo", draft: "Borrador personal", decision: "saved" }, at);
  const verified = await importLink(store, owner, linkedJob + "?trk=tracking", at, async () => [job]);
  assert.equal(verified.id, pending.id);
  assert.equal(verified.note, "Solo yo");
  assert.equal(verified.draft, "Borrador personal");
  assert.equal(verified.decision, "saved");
  assert.equal(verified.needsReview, false);
  assert.equal((await store.get(owner)).entries.length, 1);
  assert.equal(verified.evidence.length, 2);
});

test("importar el mismo aviso desde la bandeja automática no crea una ficha duplicada", async () => {
  const store = new LocalStore(":memory:");
  const original = await addJob(store);
  await importLink(store, owner, publicJob + "/?utm_source=newsletter", at, async () => [job]);
  const entries = (await store.get(owner)).entries;
  assert.equal(entries[0].id, original.id);
  assert.equal(entries[0].evidence[0].role, "official");
  assert.equal(entries.length, 1);
});

test("dos requisiciones homónimas en ciudades diferentes permanecen independientes", async () => {
  const store = new LocalStore(":memory:");
  await addJob(store);
  await store.update(owner, state => reconcile(state, {
    ...job, externalId: "municipio:esf2", canonicalUrl: "https://municipio.example.org/jobs/psicologia-concepcion",
    location: "Concepción, Chile",
  }, checkedAt));
  assert.equal((await store.get(owner)).entries.length, 2);
});

test("un fallo de fuente conserva vigencia y el siguiente intento respeta el intervalo", async () => {
  const store = new LocalStore(":memory:");
  await addJob(store);
  const broken = source("broken", async () => { throw new Error("no disponible"); });
  const date = new Date("2026-12-10T19:00:00Z");
  const first = await runDiscovery(store, owner, { now: date, configured: [broken] });
  assert.equal(first.run?.sources[0].status, "error");
  const state = await store.get(owner);
  assert.equal(state.sources.broken.lastAt, null);
  assert.equal(statusOf(state.entries[0], date), "open");
  assert.ok(state.sources.broken.nextAt);
  const beforeDue = new Date(Date.parse(state.sources.broken.nextAt!) - 1);
  assert.equal((await runDiscovery(store, owner, { now: beforeDue, configured: [broken] })).run, null);
});

test("dos ejecuciones concurrentes comparten el bloqueo y no duplican oportunidades", async () => {
  const store = new LocalStore(":memory:");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const slow = source("slow", async () => { await gate; return [job]; });
  const first = runDiscovery(store, owner, { now: at, configured: [slow] });
  const next = await runDiscovery(store, owner, { now: at, configured: [slow], force: true });
  assert.equal(next.run, null);
  release();
  assert.equal((await first).run?.added, 1);
  assert.equal((await store.get(owner)).entries.length, 1);
});

test("la lista de colegas omite notas, borradores, nombre de contacto y direcciones de correo", async () => {
  const store = new LocalStore(":memory:");
  const entry = await addJob(store);
  await updateEntry(store, owner, entry.id, { draft: "Borrador secreto", note: "Nota secreta" }, at);
  const { token, id } = await createInvite(store, owner, "colega@ejemplo.cl", at);
  assert.deepEqual(await store.guest(token, at), { entries: [] });
  await changePublication(store, owner, entry.id, true, at);
  const shared = await store.guest(token, at);
  assert.equal(shared?.entries[0].title, job.title);
  assert.doesNotMatch(JSON.stringify(shared), /interno@example|Ana Prueba|secreto|secreta|contactName|draft|"note"/i);
  assert.equal((await store.get("other")).entries.length, 0);
  await revokeInvite(store, owner, id);
  assert.equal(await store.guest(token, at), null);
});

test("retirar o descartar no deja una ficha visible y guardar de nuevo no la republica", async () => {
  const store = new LocalStore(":memory:");
  const entry = await addJob(store);
  const { token } = await createInvite(store, owner, "colega@ejemplo.cl", at);
  await changePublication(store, owner, entry.id, true, at);
  await changePublication(store, owner, entry.id, false, at);
  assert.equal((await store.guest(token, at))?.entries.length, 0);
  await changePublication(store, owner, entry.id, true, at);
  await updateEntry(store, owner, entry.id, { decision: "dismissed" }, at);
  await updateEntry(store, owner, entry.id, { decision: "saved" }, at);
  assert.equal((await store.guest(token, at))?.entries.length, 0);
});

test("las invitaciones activas tienen tope y se puede crear al revocar", async () => {
  const store = new LocalStore(":memory:");
  const ids: string[] = [];
  for (let i = 0; i < 10; i++) ids.push((await createInvite(store, owner, `colega${i}@ejemplo.cl`, at)).id);
  assert.equal((await store.get(owner)).invites[0].email, "colega0@ejemplo.cl");
  await assert.rejects(() => createInvite(store, owner, "colega@ejemplo.cl", at), /Solo se pueden mantener 10/);
  await assert.rejects(() => createInvite(store, owner, "sin-arroba", at), /correo válido/);
  await revokeInvite(store, owner, ids[0]);
  await createInvite(store, owner, "colega@ejemplo.cl", at);
  assert.equal((await store.get(owner)).invites.length, 10);
});

test("no permite liberar señales, vacantes vencidas ni vacantes de otra categoría", async () => {
  const store = new LocalStore(":memory:");
  const variants = [
    { ...job, externalId: "startup", kind: "signal" as const, category: "startup" as const },
    { ...job, externalId: "ai", category: "ai" as const },
    { ...job, externalId: "old", closesAt: "2026-12-09T10:00:00Z" },
  ];
  for (const variant of variants) {
    const entry = await store.update(owner, state => reconcile(state, variant, checkedAt).entry);
    await assert.rejects(() => changePublication(store, owner, entry.id, true, at), /Solo se pueden liberar/);
  }
});

test("credenciales en URLs, puertos y direcciones locales quedan fuera de la consulta", () => {
  for (const input of ["ftp://example.org", "https://user:pass@example.org", "http://example.org:8080", "http://localhost"]) assert.throws(() => publicUrl(input));
  assert.equal(urlIdentity(linkedJob + "/?trk=test"), "linkedin.com/jobs/view/123456789");
  for (const ip of ["127.0.0.1", "169.254.169.254", "10.1.2.3", "100.64.1.2", "192.168.0.6", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(globallyRoutable(ip), false, ip);
  }
  assert.equal(globallyRoutable("142.250.1.2"), true);
});

test("Get on Board mantiene título exacto, postulación original y caduca la verificación del feed", () => {
  const [entry] = parseGetOnBoard(JSON.stringify({ data: [{
    id: "role", links: { public_url: "https://www.getonbrd.com/jobs/role" },
    attributes: { title: "AI Engineer", published_at: 1796937694, remote: true, countries: ["Remoto"], company: { data: { attributes: { name: "Example" } } } },
  }] }), checkedAt);
  assert.equal(entry.title, "AI Engineer");
  assert.equal(entry.actionUrl, "https://www.getonbrd.com/jobs/role");
  assert.equal(entry.language, null);
  assert.equal(entry.evidence[0].title, "Get on Board");
  assert.equal(statusOf(entry, at), "open");
  assert.equal(statusOf(entry, new Date(+at + 86_400_000)), "pending");
});

test("el borrador sin servicios externos es editable y no inventa datos del perfil", async () => {
  const store = new LocalStore(":memory:");
  await updateProfile(store, owner, { name: "Alonso", residence: "CL", languages: ["Español"], fields: "Experiencia privada" });
  const entry = await addJob(store);
  const { draft, provider } = await makeDraft(store, owner, entry.id, "pt");
  assert.equal(provider, "Plantilla editable");
  assert.match(draft, /Olá, Ana\. Sou Alonso/);
  assert.doesNotMatch(draft, /Experiencia privada|CRP ativo/);
  assert.equal((await store.get(owner)).entries[0].draft, draft);
});

test("una alerta bloqueada importada con solo el enlace queda pendiente y mantiene su fuente", async () => {
  const store = new LocalStore(":memory:");
  const entry = await importLink(store, owner, linkedJob, at, async () => []);
  assert.equal(statusOf(entry, at), "pending");
  assert.equal(entry.evidence[0].url, linkedJob);
  assert.equal(entry.contact, null);
  assert.notEqual(blankObservation(linkedJob).verification, "confirmed");
});

test("un JSON-LD válido extrae modalidad y detalle oficial sin suponer el idioma de trabajo", () => {
  const url = "https://ejemplo.gov.br/processos/a";
  const html = '<script type="application/ld+json">' + JSON.stringify({
    "@context": "https://schema.org", "@type": "JobPosting", title: "Psicólogo clínico",
    hiringOrganization: { name: "Hospital" }, jobLocationType: "TELECOMMUTE",
    jobLocation: { address: { addressLocality: "São Paulo", addressCountry: "Brasil" } },
    datePosted: "2026-12-09", validThrough: "2026-12-20T16:00:00-03:00", description: "<p>Atendimento clínico.</p>",
  }) + "</script>";
  const [entry] = parsePublicPage(url, html, checkedAt);
  assert.equal(entry.category, "psychology");
  assert.equal(entry.modality, "Remoto");
  assert.equal(entry.language, null);
  assert.equal(entry.summary, "Atendimento clínico.");
  assert.equal(entry.closesAt, "2026-12-20T19:00:00.000Z");
  assert.equal(entry.evidence[0].role, "official");
  assert.equal(statusOf(entry, at), "open");
});

test("hotelería de Accor diferencia jornada completa de un puesto de temporada", async () => {
  const { accorPostingLinks, parseAccorPosting } = await import("../lib/sources");
  assert.equal(accorPostingLinks('{"content":[{"id":"744000166235129"}]}').length, 1);
  const [entry] = parseAccorPosting(JSON.stringify({
    id: "744000166235129", name: "Recepcionista de Hotel", active: true,
    location: { city: "Rio de Janeiro", region: "RJ", country: "br" },
    typeOfEmployment: { id: "permanent", label: "Full-time" },
    postingUrl: "https://jobs.smartrecruiters.com/Accor/744000166235129-auxiliar",
    applyUrl: "https://jobs.smartrecruiters.com/Accor/744000166235129-auxiliar?oga=true",
  }), checkedAt);
  assert.equal(entry.category, "seasonal");
  assert.match(entry.summary ?? "", /no la presenta como trabajo de temporada/);
  assert.equal(entry.language, null);
  assert.equal(statusOf(entry, at), "open");
  assert.equal(statusOf(entry, new Date(+at + 86_400_000)), "pending");
});

test("una alerta firmada de un remitente permitido deja una sola ficha por enlace y descarta contenido ajeno", async () => {
  const { ingestAlert, linkedInJobs, verifyInbound } = await import("../lib/inbound");
  const { Webhook } = await import("svix");
  const store = new LocalStore(":memory:");
  const emailId = "56761188-7520-42d8-8898-ff6fc54ce618";
  const body = JSON.stringify({ type: "email.received", data: { email_id: emailId, from: "Alonso <owner@example.org>", to: ["job-inbox@example.org"] } });
  const secret = "whsec_" + Buffer.alloc(32, 7).toString("base64");
  const timestamp = new Date();
  const messageId = "msg_test";
  const headers = new Headers({
    "svix-id": messageId, "svix-timestamp": String(Math.floor(+timestamp / 1000)), "svix-signature": new Webhook(secret).sign(messageId, timestamp, body),
  });
  const event = verifyInbound(body, headers, secret);
  assert.ok(event.success);
  assert.throws(() => verifyInbound(body + " ", headers, secret));
  const html = '<a href="' + linkedJob + '">Oferta</a><p>Información privada fuera de Archivo.</p><a href="https://other.example/jobs">Otro</a>';
  assert.equal(linkedInJobs(html, "https://www.linkedin.com/comm/jobs/view/123456789?trk=email").length, 1);
  const config = { apiKey: "test", secret, inbox: "job-inbox@example.org", sender: "owner@example.org", owner };
  const fakeFetch: typeof fetch = async () => Response.json({
    from: config.sender, to: [config.inbox], authentication: { dmarc: "pass" }, html, text: null,
  });
  assert.equal(await ingestAlert(store, config, event.data, fakeFetch), 1);
  assert.equal(await ingestAlert(store, config, event.data, fakeFetch), 0);
  assert.doesNotMatch(JSON.stringify(await store.get(owner)), /Información privada fuera de Archivo/);
});

test("Devpost API y bases generalizadas distinguen abiertas, anunciadas y restricciones de residencia", async () => {
  const listed = parseDevpostHackathons(devpostApiJSON, checkedAt);
  assert.equal(listed.length, 2);
  assert.equal(listed[0].verification, "pending");
  assert.equal(listed[0].followups[0], "https://codegeist2026.devpost.com/rules");
  assert.equal(listed[1].verification, "announced");
  assert.equal(listed[1].actionUrl, null);

  const [rulesEntry] = parsePublicPage("https://codegeist2026.devpost.com/rules", codegeistRulesHTML, checkedAt);
  assert.equal(rulesEntry.closesAt, "2026-12-22T20:00:00.000Z");
  assert.equal(statusOf(rulesEntry, at), "open");
  assert.equal(eligibilityOf(rulesEntry, "BR"), "incompatible");
  assert.equal(eligibilityOf(rulesEntry, "CL"), "unknown");

  const store = new LocalStore(":memory:");
  const selected = sources.filter(item => item.id === "hackathons");
  const fetchDevpost = async (url: string) => {
    if (url === urls.devpostApi) return { url, text: devpostApiJSON };
    if (url === urls.twilio) return { url, text: twilioHTML };
    if (url === "https://codegeist2026.devpost.com/rules") return { url, text: codegeistRulesHTML };
    throw new Error("Sin bases publicadas todavía");
  };
  await runDiscovery(store, owner, { now: at, configured: selected, collect: (list, state, date) => runSources(list, state, date, fetchDevpost) });
  const { entries } = await store.get(owner);
  assert.equal(entries.length, 3);
  const codegeist = entries.find(e => e.externalId === "devpost:codegeist2026");
  const future = entries.find(e => e.externalId === "devpost:futurelatam");
  assert.equal(statusOf(codegeist!, at), "open");
  assert.equal(codegeist!.organization, "Atlassian · Devpost");
  assert.equal(codegeist!.evidence.length, 2);
  assert.equal(statusOf(future!, at), "announced");
  assert.equal(future!.actionUrl, null);
});

test("feeds RSS de startups registran señales trazables sin crear vacantes ni permitir publicación", async () => {
  const parsed = parseStartupFeed(startupFeedXML, urls.latamList, checkedAt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].kind, "signal");
  assert.equal(parsed[0].category, "startup");
  assert.equal(parsed[0].organization, "Suridata");
  assert.equal(parsed[0].location, "Brasil");
  assert.equal(parsed[0].publishedAt, "2026-12-07T21:29:54.000Z");
  assert.equal(parsed[0].actionUrl, null);
  assert.equal(parsed[0].evidence[0].role, "context");
  assert.doesNotMatch(parsed[0].summary ?? "", /The post/);
  assert.equal(parsed[1].organization, "trii");
  assert.equal(parsed[1].location, "Chile");

  const store = new LocalStore(":memory:");
  const selected = sources.filter(item => item.id === "startups-rss");
  const fetchFeeds = async (url: string) => ({ url, text: url === urls.latamList ? startupFeedXML : "<rss><channel></channel></rss>" });
  await runDiscovery(store, owner, { now: at, configured: selected, collect: (list, state, date) => runSources(list, state, date, fetchFeeds) });
  await runDiscovery(store, owner, { now: at, force: true, configured: selected, collect: (list, state, date) => runSources(list, state, date, fetchFeeds) });
  const { entries } = await store.get(owner);
  assert.equal(entries.length, 2);
  await assert.rejects(() => changePublication(store, owner, entries[0].id, true, at), /Solo se pueden liberar/);
});

test("Meta Model API filtra citas públicas, descarta correos inventados y exige web_search_call", async () => {
  const { draftWithMeta, extractCandidate, searchCited } = await import("../lib/meta");
  const originalFetch = globalThis.fetch;
  const modelsUsed: string[] = [];
  process.env.META_MODEL_API_KEY = "test-meta-key";
  try {
    globalThis.fetch = async (_, init) => {
      modelsUsed.push(JSON.parse(String(init?.body ?? "{}")).model);
      return Response.json({
        output: [
          { type: "web_search_call" },
          {
            type: "message",
            content: [{
              type: "output_text",
              text: "Resultados",
              annotations: [
                { type: "url_citation", url: "https://ejemplo.org/convocatoria?utm_source=meta" },
                { type: "url_citation", url: "http://localhost:3000/interno" },
                { type: "url_citation", url: "https://ejemplo.org/convocatoria" },
              ],
            }],
          },
        ],
      });
    };
    const cited = await searchCited("consulta de prueba");
    assert.deepEqual(cited, ["https://ejemplo.org/convocatoria"]);

    globalThis.fetch = async (_, init) => {
      modelsUsed.push(JSON.parse(String(init?.body ?? "{}")).model);
      return Response.json({
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: '```json\n{"title":"Psicólogo clínico","kind":"job","category":"psychology","organization":"Clínica Sur","location":"Valdivia, Chile","modality":"Presencial","language":null,"summary":"Atención ambulatoria.","requirements":["Título en Psicología"],"contact":"inventado@example.org","publishedAt":"2026-12-09","deadlineText":"20 dic 2026","excludedResidences":["BR"]}\n```',
          }],
        }],
      });
    };
    const extracted = await extractCandidate("Aviso oficial de Clínica Sur en Valdivia para Psicólogo clínico.", "https://clinicasur.example.org/vacante", checkedAt);
    assert.ok(extracted);
    assert.equal(extracted.contact, null);
    assert.equal(extracted.publishedAt, "2026-12-09");
    assert.equal(extracted.deadlineText, "20 dic 2026");
    assert.deepEqual(extracted.excludedResidences, ["BR"]);
    assert.equal(extracted.verification, "pending");
    assert.equal(extracted.evidence[0].role, "context");

    globalThis.fetch = async (_, init) => {
      modelsUsed.push(JSON.parse(String(init?.body ?? "{}")).model);
      return Response.json({
        output: [{ type: "message", content: [{ type: "output_text", text: "  Hola, me interesa la vacante.  " }] }],
      });
    };
    const draft = await draftWithMeta({ name: "Alonso", residence: "CL", languages: ["Español"], fields: "" }, job, "es");
    assert.equal(draft, "Hola, me interesa la vacante.");
    assert.deepEqual(modelsUsed, ["muse-spark-1.3-contributor", "muse-spark-1.3-contributor", "muse-spark-1.3"]);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.META_MODEL_API_KEY;
  }
});

test("ChileTrabajos extrae vacantes de Psicología en Chile con JSON-LD y caducidad de 24 h", () => {
  const links = chileTrabajosLinks(chileTrabajosListHTML, urls.chileTrabajosPsicologia);
  assert.deepEqual(links, ["https://www.chiletrabajos.cl/trabajo/psicologo-a-aft-pf-tal-tal-3945686"]);
  const [entry] = parsePublicPage(links[0], chileTrabajosDetailHTML, checkedAt);
  assert.equal(entry.category, "psychology");
  assert.equal(entry.organization, "Corporación Prodel");
  assert.equal(entry.location, "Antofagasta, Chile");
  assert.equal(entry.publishedAt, "2026-12-10");
  assert.equal(entry.externalId, "chiletrabajos:3945686");
  assert.equal(entry.evidence[0].role, "official");
  assert.equal(statusOf(entry, at), "open");
  assert.equal(statusOf(entry, new Date(+at + 86_400_000)), "pending");
});

test("deduplicación suave consolida la misma vacante entre dos portales sin fusionar sedes distintas", async () => {
  const store = new LocalStore(":memory:");
  const first = await addJob(store);
  await store.update(owner, state => reconcile(state, {
    ...job,
    externalId: "chiletrabajos:999",
    canonicalUrl: "https://www.chiletrabajos.cl/trabajo/psicologia-clinica-999",
    evidence: [{ url: "https://www.chiletrabajos.cl/trabajo/psicologia-clinica-999", title: "ChileTrabajos", role: "official", checkedAt }],
  }, checkedAt));
  const { entries } = await store.get(owner);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, first.id);
  assert.equal(entries[0].evidence.length, 2);
});

test("webSource omite URLs ya verificadas y conserva citas SPA de sitios oficiales como pendientes", async () => {
  const store = new LocalStore(":memory:");
  await addJob(store);
  const originalFetch = globalThis.fetch;
  process.env.META_MODEL_API_KEY = "test-meta-key";
  const fetchedUrls: string[] = [];
  try {
    globalThis.fetch = async () => Response.json({
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [{
            type: "output_text",
            text: "Resultados",
            annotations: [
              { type: "url_citation", url: publicJob, title: "Ya conocida" },
              { type: "url_citation", url: "https://builder.aws.com/content/amplify-your-ideas-hackathon", title: "Amplify Your Ideas Hackathon" },
            ],
          }],
        },
      ],
    });
    const selected = sources.filter(s => s.id === "signals-web");
    await runDiscovery(store, owner, {
      now: at,
      configured: selected,
      collect: (list, state, date) => runSources(list, state, date, async url => {
        fetchedUrls.push(url);
        return { url, text: "<html><body></body></html>" };
      }),
    });
    assert.deepEqual(fetchedUrls, ["https://builder.aws.com/content/amplify-your-ideas-hackathon"]);
    const { entries } = await store.get(owner);
    const amplifyHack = entries.find(e => e.canonicalUrl.includes("builder.aws.com"));
    assert.ok(amplifyHack);
    assert.equal(amplifyHack.kind, "event");
    assert.equal(amplifyHack.category, "hackathon");
    assert.equal(statusOf(amplifyHack, at), "pending");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.META_MODEL_API_KEY;
  }
});

test("cargos afines de Psicología en ChileTrabajos se clasifican como psychology y excluyen otros cargos", () => {
  const html = `<main>
    <a href="https://www.chiletrabajos.cl/trabajo/profesional-psicosocial-programa-pie-991001">Profesional Psicosocial</a>
    <a href="https://www.chiletrabajos.cl/trabajo/analista-reclutamiento-y-seleccion-991002">Reclutamiento</a>
    <a href="https://www.chiletrabajos.cl/trabajo/educador-trato-directo-3870040">Educador</a>
  </main>`;
  const links = chileTrabajosLinks(html, urls.chileTrabajosPsicologia);
  assert.deepEqual(links, [
    "https://www.chiletrabajos.cl/trabajo/profesional-psicosocial-programa-pie-991001",
    "https://www.chiletrabajos.cl/trabajo/analista-reclutamiento-y-seleccion-991002",
  ]);
  const detail = (title: string) => `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org", "@type": "JobPosting", title,
    hiringOrganization: { "@type": "Organization", name: "Fundación Sur" },
    jobLocation: { "@type": "Place", address: { addressLocality: "Santiago", addressCountry: "CL" } },
  })}</script>`;
  assert.equal(parsePublicPage(links[0], detail("Profesional Psicosocial Programa PIE"), checkedAt)[0].category, "psychology");
  assert.equal(parsePublicPage(links[1], detail("Analista de Reclutamiento y Selección"), checkedAt)[0].category, "psychology");
});

test("jobs-web preserva citas bloqueadas de empleospublicos.cl y trabajando.cl como pendientes de Psicología", async () => {
  const store = new LocalStore(":memory:");
  const originalFetch = globalThis.fetch;
  process.env.META_MODEL_API_KEY = "test-meta-key";
  try {
    globalThis.fetch = async () => Response.json({
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [{
            type: "output_text",
            text: "Resultados",
            annotations: [
              { type: "url_citation", url: "https://www.empleospublicos.cl/pub/convocatorias/conv.aspx?id=123", title: "Psicólogo Clínico CESFAM" },
              { type: "url_citation", url: "https://www.trabajando.cl/empleo/12345-profesional-psicosocial", title: "Profesional Psicosocial PRM" },
            ],
          }],
        },
      ],
    });
    const selected = sources.filter(s => s.id === "jobs-web");
    await runDiscovery(store, owner, {
      now: at,
      configured: selected,
      collect: (list, state, date) => runSources(list, state, date, async () => {
        throw new Error("Fuente no disponible para verificación directa (403).");
      }),
    });
    const { entries } = await store.get(owner);
    assert.equal(entries.length, 2);
    assert.ok(entries.every(e => e.category === "psychology" && statusOf(e, at) === "pending"));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.META_MODEL_API_KEY;
  }
});

test("budgetMs corta fuentes lentas sin bloquear las rápidas ni dejar el bloqueo tomado", async () => {
  const store = new LocalStore(":memory:");
  let release!: () => void;
  const gate = new Promise<Observation[]>(resolve => { release = () => resolve([]); });
  const fast = source("fast", async () => [job]);
  const slow = source("slow-timeout", async () => gate);
  const res = await runDiscovery(store, owner, { now: at, budgetMs: 30, configured: [fast, slow] });
  release();
  assert.equal(res.run?.added, 1);
  assert.equal(res.run?.sources.find(s => s.id === "fast")?.status, "ok");
  assert.equal(res.run?.sources.find(s => s.id === "slow-timeout")?.status, "error");
  const state = await store.get(owner);
  assert.equal(state.running, null);
  assert.equal(state.entries.length, 1);
});

test("Get on Board excluye roles senior/BI incompatibles y conserva Junior, Builder y AI Product", () => {
  const entries = parseGetOnBoard(JSON.stringify({
    data: [
      { id: "1", links: { public_url: "https://www.getonbrd.com/jobs/sr-ml" }, attributes: { title: "Senior ML Engineer", remote: true, countries: ["Chile"], company: { data: { attributes: { name: "Corp" } } } } },
      { id: "2", links: { public_url: "https://www.getonbrd.com/jobs/power-bi" }, attributes: { title: "Power BI Analyst", remote: true, countries: ["Chile"], company: { data: { attributes: { name: "Corp" } } } } },
      { id: "3", links: { public_url: "https://www.getonbrd.com/jobs/staff-data" }, attributes: { title: "Staff Data Engineer", remote: true, countries: ["Remoto"], company: { data: { attributes: { name: "Corp" } } } } },
      { id: "4", links: { public_url: "https://www.getonbrd.com/jobs/jr-builder" }, attributes: { title: "Junior AI Builder", remote: true, countries: ["Chile"], company: { data: { attributes: { name: "Startup" } } } } },
      { id: "5", links: { public_url: "https://www.getonbrd.com/jobs/ai-pm" }, attributes: { title: "AI Product Manager", remote: true, countries: ["Chile"], company: { data: { attributes: { name: "Startup" } } } } },
      { id: "6", links: { public_url: "https://www.getonbrd.com/jobs/ai-eng" }, attributes: { title: "AI Engineer", remote: true, countries: ["Chile"], company: { data: { attributes: { name: "Startup" } } } } },
    ],
  }), checkedAt);
  assert.deepEqual(entries.map(e => e.title), ["Junior AI Builder", "AI Product Manager", "AI Engineer"]);
});

test("Accor selecciona hotelería en ciudades costeras de Brasil y descarta vacantes del interior o administrativas", () => {
  const links = accorPostingLinks(JSON.stringify({
    content: [
      { id: "744000166235101", name: "Recepcionista Bilíngue", location: { city: "Santos" } },
      { id: "744000166235102", name: "Atendente de Hospedagem", location: { city: "Guarujá" } },
      { id: "744000166235103", name: "Garçom de Eventos", location: { city: "Rio de Janeiro" } },
      { id: "744000166235104", name: "Analista Contabilidade", location: { city: "Santos" } },
      { id: "744000166235105", name: "Recepcionista", location: { city: "Betim" } },
    ],
  }));
  assert.deepEqual(links, [
    "https://api.smartrecruiters.com/v1/companies/accor/postings/744000166235101",
    "https://api.smartrecruiters.com/v1/companies/accor/postings/744000166235102",
    "https://api.smartrecruiters.com/v1/companies/accor/postings/744000166235103",
  ]);
});

test("jobs-web preserva citas bloqueadas de vagas.com.br y gupy.io en playas como pendientes seasonal", async () => {
  const store = new LocalStore(":memory:");
  const originalFetch = globalThis.fetch;
  process.env.META_MODEL_API_KEY = "test-meta-key";
  try {
    globalThis.fetch = async () => Response.json({
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [{
            type: "output_text",
            text: "Resultados",
            annotations: [
              { type: "url_citation", url: "https://www.vagas.com.br/vagas/v123/recepcionista-guaruja", title: "Recepcionista Temporada Guarujá" },
              { type: "url_citation", url: "https://hotel.gupy.io/jobs/456", title: "Atendente de Hotel em Santos Verão" },
            ],
          }],
        },
      ],
    });
    const selected = sources.filter(s => s.id === "jobs-web");
    await runDiscovery(store, owner, {
      now: at,
      configured: selected,
      collect: (list, state, date) => runSources(list, state, date, async () => {
        throw new Error("Fuente no disponible para verificación directa (403).");
      }),
    });
    const { entries } = await store.get(owner);
    assert.equal(entries.length, 2);
    assert.ok(entries.every(e => e.category === "seasonal" && statusOf(e, at) === "pending"));
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.META_MODEL_API_KEY;
  }
});

test("MLH filtra eventos presenciales fuera de Chile/Brasil y mantiene pendientes los online vigentes", () => {
  const events = parseMlhEvents(mlhEventsHTML, urls.mlhEvents, checkedAt);
  assert.equal(events.length, 2);
  assert.equal(events[0].title, "Global AI Online Hack");
  assert.equal(events[0].modality, "Remoto");
  assert.equal(events[0].verification, "pending");
  assert.equal(events[0].evidence[0].role, "context");
  assert.equal(events[1].title, "Santiago Builders Hack");
  assert.equal(events[1].location, "Santiago, CL");
  assert.equal(events[1].modality, "Presencial");
});

test("worker Lambda falla explícitamente si faltan AMPLIFY_BACKEND_URL o ARCHIVE_SCHEDULER_OWNER_ID", async () => {
  const { handler } = await import("../infra/worker");
  const prevUrl = process.env.AMPLIFY_BACKEND_URL;
  const prevOwner = process.env.ARCHIVE_SCHEDULER_OWNER_ID;
  delete process.env.AMPLIFY_BACKEND_URL;
  delete process.env.ARCHIVE_SCHEDULER_OWNER_ID;
  try {
    await assert.rejects(() => handler(), /Falta configurar la rama de Amplify/);
  } finally {
    if (prevUrl !== undefined) process.env.AMPLIFY_BACKEND_URL = prevUrl;
    if (prevOwner !== undefined) process.env.ARCHIVE_SCHEDULER_OWNER_ID = prevOwner;
  }
});

test("formatSalary convierte BRL y CLP a USD aproximado y cityOf normaliza ciudades", async () => {
  const { cityOf, formatSalary } = await import("../lib/domain");
  const rates = { BRL: 5.71, CLP: 1024 };
  const brl = formatSalary(2141.52, null, "BRL", rates);
  assert.ok(brl && brl.includes("R$2.142") && brl.includes("~US$375/mes"));
  const clp = formatSalary(950_000, 1_200_000, "CLP", rates);
  assert.ok(clp && clp.includes("$950.000") && clp.includes("~US$928–$1,172/mes"));
  assert.equal(formatSalary(3500, 5000, "USD"), "US$3,500–$5,000/mes");
  assert.equal(formatSalary(null, null, "BRL"), null);
  assert.equal(formatSalary(0, 0, "USD"), null);
  assert.equal(cityOf("RIO DE JANEIRO, RIO DE JANEIRO, Brasil"), "Rio de Janeiro");
  assert.equal(cityOf("São Paulo, SP, Brasil"), "São Paulo");
  assert.equal(cityOf("Brasil"), null);
  assert.equal(cityOf("En línea"), null);
});

test("vagas.com.br extrae vacantes hoteleras con listado HTML, JSON-LD, salario BRL->USD y vigencia 24 h", async () => {
  const { parsePublicPage, parseVagasListing, vagasLinks } = await import("../lib/sources");
  const { statusOf } = await import("../lib/domain");
  const listingHtml = `<html><body><ul><li class="vaga">
    <a href="/vagas/v2844296/recepcionista-hotel-copacabana">Recepcionista de Hotel</a>
    <span class="emprVaga">Hotel Azul</span>
    <span class="data-publicacao">Há 2 dias</span>
    <div class="detalhes">Descrição: Atendimento bilíngue. Salário fixo de 2.000,00 (CLT).</div>
    <footer>Rio de Janeiro / RJ A empresa aceita candidaturas</footer>
  </li></ul></body></html>`;
  const links = vagasLinks(listingHtml, "https://www.vagas.com.br/vagas-de-hotelaria");
  assert.deepEqual(links, ["https://www.vagas.com.br/vagas/v2844296/recepcionista-hotel-copacabana"]);
  const listed = parseVagasListing(listingHtml, "https://www.vagas.com.br/vagas-de-hotelaria", checkedAt);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].organization, "Hotel Azul");
  assert.equal(listed[0].location, "Rio de Janeiro, RJ, Brasil");
  assert.ok(listed[0].salary && listed[0].salary.includes("~US$350/mes"));

  const detailUrl = "https://www.vagas.com.br/vagas/v2844296/recepcionista-hotel-copacabana";
  const detailHtml = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Recepcionista de Hotel Bilíngue",
    hiringOrganization: { "@type": "Organization", name: "Hotel Atlântico" },
    jobLocation: {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: "Rio de Janeiro", addressRegion: "Rio de Janeiro", addressCountry: "BR" },
    },
    datePosted: "2026-12-10",
    description: "Atendimento bilíngue em Copacabana. Salário: 2.141,52 + benefícios.",
  })}</script></head><body><h1>Recepcionista de Hotel</h1></body></html>`;
  const obs = parsePublicPage(detailUrl, detailHtml, checkedAt);
  assert.equal(obs.length, 1);
  assert.equal(obs[0].category, "seasonal");
  assert.equal(obs[0].verification, "confirmed");
  assert.equal(obs[0].externalId, "vagas:v2844296");
  assert.equal(obs[0].location, "Rio de Janeiro, Brasil");
  assert.ok(obs[0].salary && obs[0].salary.includes("~US$375/mes"));

  const fakeEntry = {
    id: "vagas-1",
    ...obs[0],
    detectedAt: checkedAt,
    decision: "inbox" as const,
    sharedAt: null,
    notes: "",
    draft: "",
    salary: obs[0].salary ?? null,
    requirements: [],
    excludedResidences: [],
    requiredResidences: [],
    eligibilityNotes: null,
  };
  assert.equal(statusOf(fakeEntry, new Date(Date.parse(checkedAt) + 3_600_000)), "open");
  assert.equal(statusOf(fakeEntry, new Date(Date.parse(checkedAt) + 90_000_000)), "pending");
});

test("startups-rss enriquece señal con sitio oficial, descripción y correo público real descartando noreply", async () => {
  const { extractPublicEmail, extractStartupWebsite } = await import("../lib/sources");
  const { LocalStore } = await import("../lib/storage");
  const articleHtml = `<html><body><article>
    <p>A startup <a href="https://www.suridata.com.br/">Suridata</a> captou R$ 3M.</p>
    <a href="https://www.linkedin.com/company/suridata">LinkedIn</a>
    <a href="https://latamlist.com/other">Relacionado</a>
  </article></body></html>`;
  assert.equal(extractStartupWebsite(articleHtml, "https://latamlist.com/suridata-raises-525k-in-seed-round/"), "https://www.suridata.com.br/");

  const siteHtml = `<html><head><meta name="description" content="Suridata automatiza cobranza B2B en Brasil y Latinoamérica con IA." /></head>
    <body><footer>noreply@suridata.com.br · privacy@suridata.com.br · <a href="mailto:contato@suridata.com.br">Contato</a></footer></body></html>`;
  assert.equal(extractPublicEmail(siteHtml), "contato@suridata.com.br");

  const rssXml = `<?xml version="1.0"?><rss><channel><item>
    <title>Suridata raises $525K in seed round</title>
    <link>https://latamlist.com/suridata-raises-525k-in-seed-round/</link>
    <guid>https://latamlist.com/?p=991</guid>
    <pubDate>Thu, 10 Dec 2026 12:00:00 +0000</pubDate>
    <description>Suridata raised seed funding in Brazil.</description>
  </item></channel></rss>`;

  const store = new LocalStore(":memory:");
  const state = await store.get(owner);
  const startupSource = sources.find(s => s.id === "startups-rss")!;
  const items = await startupSource.collect(checkedAt, async target => {
    if (target.includes("latamlist.com/feed")) return { url: target, text: rssXml, type: "application/xml" };
    if (target.includes("startups.com.br")) return { url: target, text: "<rss><channel></channel></rss>", type: "application/xml" };
    if (target.includes("suridata-raises")) return { url: target, text: articleHtml, type: "text/html" };
    if (target.includes("suridata.com.br")) return { url: "https://www.suridata.com.br/", text: siteHtml, type: "text/html" };
    throw new Error("404 " + target);
  }, state);
  assert.equal(items.length, 1);
  assert.equal(items[0].actionUrl, "https://www.suridata.com.br/");
  assert.equal(items[0].contact, "contato@suridata.com.br");
  assert.ok(items[0].summary?.includes("Suridata automatiza"));
  assert.ok(items[0].evidence.some(ev => ev.role === "official" && ev.url === "https://www.suridata.com.br/"));
});

test("makeDraft permite preparar borradores de contacto para señales de startups", async () => {
  const { LocalStore } = await import("../lib/storage");
  const { makeDraft, runDiscovery } = await import("../lib/engine");
  const store = new LocalStore(":memory:");
  await runDiscovery(store, owner, {
    now: new Date(checkedAt),
    configured: sources.filter(s => s.id === "startups-rss"),
    collect: async () => [{
      report: { id: "startups-rss", at: checkedAt, status: "ok", found: 1 },
      findings: [{
        canonicalUrl: "https://latamlist.com/suridata-seed",
        kind: "signal",
        category: "startup",
        title: "Suridata raises $525K",
        organization: "Suridata",
        location: "São Paulo, Brasil",
        modality: null,
        language: "Portugués",
        summary: "Plataforma B2B en Brasil.",
        requirements: [],
        eligibilityNotes: null,
        excludedResidences: [],
        requiredResidences: [],
        verification: "signal",
        publishedAt: checkedAt,
        closesAt: null,
        deadlineText: null,
        actionUrl: "https://www.suridata.com.br/",
        externalId: "rss:latamlist.com:991",
        salary: null,
        contact: "contato@suridata.com.br",
        contactName: null,
        evidence: [{ url: "https://www.suridata.com.br/", title: "Suridata · Sitio oficial", role: "official", checkedAt }],
        followups: [],
      }],
    }],
  });
  const { entries } = await store.get(owner);
  const res = await makeDraft(store, owner, entries[0].id, "pt");
  assert.equal(res.provider, "Plantilla editable");
  assert.ok(res.draft.includes("Suridata"));
});

test("ChileTrabajos extrae Sueldo bruto en CLP->USD aunque aparezca después de 800 caracteres en la descripción", async () => {
  const { parsePublicPage } = await import("../lib/sources");
  const padding = "Buscamos psicólogo/a para equipo de intervención familiar en terreno y coordinación intersectorial. ".repeat(10);
  assert.ok(padding.length > 800);
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Psicólogo/a AFT PF",
    hiringOrganization: { "@type": "Organization", name: "Fundación Norte" },
    jobLocation: {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: "Taltal", addressCountry: "CL" },
    },
    datePosted: "2026-12-10",
    description: `${padding} Sueldo bruto $1.174.163.- + $35.000 bono movilización.`,
  })}</script></head><body><h1>Psicólogo/a AFT PF</h1></body></html>`;
  const obs = parsePublicPage("https://www.chiletrabajos.cl/trabajo/psicologo-a-aft-pf-tal-tal-3945686", html, checkedAt);
  assert.equal(obs.length, 1);
  assert.equal(obs[0].salary, "$1.174.163 CLP (~US$1,147/mes)");
});

test("parsePublicPage recorta descripciones largas sin cortar palabras a la mitad", async () => {
  const { parsePublicPage } = await import("../lib/sources");
  const longText = `${"Evaluación e intervención psicosocial especializada en protección infantil y coordinación con tribunales. ".repeat(15)}Experiencia comprobable requerida.`;
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "Psicólogo/a PRM",
    hiringOrganization: { "@type": "Organization", name: "SERPAJ" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Osorno", addressCountry: "CL" } },
    datePosted: "2026-12-10",
    description: longText,
  })}</script></head></html>`;
  const obs = parsePublicPage("https://www.chiletrabajos.cl/trabajo/psicologo-a-prm-osorno-999999", html, checkedAt);
  assert.ok(obs[0].summary && obs[0].summary.length <= 1201 && obs[0].summary.endsWith("…"));
  assert.ok(!obs[0].summary.endsWith("Exper…") && !obs[0].summary.endsWith("prote…"));
});

test("summarizeEntry genera resumen estructurado con Meta, lo guarda en caché y respeta ausencia de clave", async () => {
  const { LocalStore } = await import("../lib/storage");
  const { runDiscovery, summarizeEntry } = await import("../lib/engine");
  const store = new LocalStore(":memory:");
  await runDiscovery(store, owner, {
    now: new Date(checkedAt),
    configured: sources.filter(s => s.id === "chiletrabajos"),
    collect: async () => [{
      report: { id: "chiletrabajos", at: checkedAt, status: "ok", found: 1 },
      findings: [{
        canonicalUrl: "https://www.chiletrabajos.cl/trabajo/psicologo-a-prm-osorno-1436",
        kind: "job",
        category: "psychology",
        title: "Psicólogo/a PRM Rosario Hueicha",
        organization: "SERPAJ Osorno",
        location: "Osorno, Chile",
        modality: "Presencial",
        language: "Español",
        summary: "Cargo: Psicólogo/a 40 horas.",
        requirements: [],
        eligibilityNotes: null,
        excludedResidences: [],
        requiredResidences: [],
        verification: "confirmed",
        publishedAt: checkedAt,
        closesAt: null,
        deadlineText: null,
        actionUrl: "https://www.chiletrabajos.cl/trabajo/psicologo-a-prm-osorno-1436",
        externalId: "chiletrabajos:1436",
        salary: "$1.426.348 CLP (~US$1,393/mes)",
        contact: null,
        contactName: null,
        evidence: [{ url: "https://www.chiletrabajos.cl/trabajo/psicologo-a-prm-osorno-1436", title: "ChileTrabajos", role: "official", checkedAt }],
        followups: [],
      }],
    }],
  });
  const { entries } = await store.get(owner);
  const id = entries[0].id;
  const prevKey = process.env.META_MODEL_API_KEY;
  delete process.env.META_MODEL_API_KEY;
  const noKeyRes = await summarizeEntry(store, owner, id);
  assert.equal(noKeyRes.aiBrief, null);
  assert.equal(noKeyRes.cached, false);

  const originalFetch = globalThis.fetch;
  let calls = 0;
  process.env.META_MODEL_API_KEY = "test-meta-key";
  try {
    globalThis.fetch = async () => {
      calls += 1;
      return Response.json({
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              overview: "Atención psicológica especializada para infancia y juventud en proyecto PRM de Osorno.",
              responsibilities: ["Evaluación clínica y elaboración de informes para tribunales", "Intervención reparatoria familiar"],
              conditions: ["Jornada completa de 40 horas semanales", "Sueldo bruto $1.426.348 CLP"],
              requirements: ["Título profesional de Psicólogo/a reconocido por el Estado", "Deseable postítulo en maltrato grave y abuso sexual infantil"],
              application: "Postular directamente en el enlace del aviso con CV y certificado de título.",
            }),
          }],
        }],
      });
    };
    const first = await summarizeEntry(store, owner, id, {
      now: new Date(checkedAt),
      fetchPage: async url => ({ url, text: "<html><body><main>Texto completo: 40 horas semanales, título excluyente.</main></body></html>" }),
    });
    assert.equal(first.cached, false);
    assert.ok(first.aiBrief && first.aiBrief.conditions.includes("Jornada completa de 40 horas semanales"));
    assert.equal(calls, 1);

    const second = await summarizeEntry(store, owner, id);
    assert.equal(second.cached, true);
    assert.equal(second.aiBrief?.overview, first.aiBrief?.overview);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevKey !== undefined) process.env.META_MODEL_API_KEY = prevKey;
    else delete process.env.META_MODEL_API_KEY;
  }
});

test("la verificación caduca para cualquier fuente oficial y sin fuente oficial queda pendiente", () => {
  const fresh = { ...job, externalId: "municipio:esf9" };
  assert.equal(statusOf(fresh, at), "open");
  const stale = {
    ...job, externalId: "municipio:esf9",
    evidence: [{ url: publicJob, role: "official" as const, title: "Aviso oficial", checkedAt: "2026-12-09T18:00:00.000Z" }],
  };
  assert.equal(statusOf(stale, at), "pending");
  const noOfficial = { ...job, externalId: "municipio:esf9", evidence: [] };
  assert.equal(statusOf(noOfficial, at), "pending");
});

test("Últimas 24 h acepta fecha de publicación con o sin hora", () => {
  const noon = Date.parse("2026-12-10T12:00:00.000Z");
  assert.equal(isRecent("2026-12-10T11:00:00.000Z", noon), true);
  assert.equal(isRecent("2026-12-10", noon), true);
  assert.equal(isRecent("2026-12-09", noon), false);
  assert.equal(isRecent("2026-12-11T00:00:00.000Z", noon), false);
  assert.equal(isRecent(null, noon), false);
});

test("closingSoon destaca cierres de 7 días y el cierre queda registrado una sola vez", async () => {
  const base = new Date("2026-12-10T12:00:00.000Z");
  assert.equal(closingSoon({ ...job, closesAt: "2026-12-13T12:00:00.000Z" }, base), true);
  assert.equal(closingSoon({ ...job, closesAt: "2026-12-20T12:00:00.000Z" }, base), false);
  assert.equal(closingSoon({ ...job, closesAt: "2026-12-09T12:00:00.000Z" }, base), false);
  assert.equal(closeLabel({ closesAt: "2026-12-13T12:00:00.000Z" }, base), "Cierra en 3 días");
  assert.equal(closeLabel({ closesAt: null }, base), null);
  const store = new LocalStore(":memory:");
  await store.update(owner, state => reconcile(state, job, checkedAt).entry);
  const past = { ...job, closesAt: "2026-12-09T12:00:00.000Z" };
  await store.update(owner, state => reconcile(state, past, checkedAt).entry);
  await store.update(owner, state => reconcile(state, past, checkedAt).entry);
  const labels = (await store.get(owner)).history.map(item => item.label);
  assert.equal(labels.filter(item => item === "Cerrada").length, 1);
});

test("atribuye grupos por fuente y por ficha con equivalencia de LinkedIn", () => {
  assert.equal(groupOfSource("municipal"), "empleadores");
  assert.equal(groupOfSource("sus"), "hackatones");
  assert.equal(groupOfSource("pending"), "linkedin");
  assert.equal(groupOfSource("desconocida"), null);
  assert.equal(groupOfEntry(job), "empleadores");
  assert.equal(groupOfEntry(blankObservation(linkedJob)), "linkedin");
});

test("summarizeMetrics agrupa aportes, falsos, duplicados y latencia con datos reales", async () => {
  const store = new LocalStore(":memory:");
  const seeded = await store.update(owner, state => reconcile(state, { ...job, publishedAt: "2026-12-09T19:00:00.000Z" }, checkedAt).entry);
  await updateEntry(store, owner, seeded.id, { decision: "dismissed" });
  await store.update(owner, state => reconcile(state, { ...job, externalId: "municipio:esf9", canonicalUrl: publicJob + "9", closesAt: "2026-12-12T19:00:00.000Z" }, checkedAt).entry);
  await store.update(owner, state => reconcile(state, { ...job, externalId: "municipio:esf0", canonicalUrl: publicJob + "0", closesAt: "2026-12-01T00:00:00.000Z" }, checkedAt).entry);
  await store.update(owner, state => {
    state.runs = [{
      id: "r1", startedAt: "2026-12-10T18:00:00.000Z", endedAt: "2026-12-10T18:00:10.000Z",
      sources: [
        { id: "municipal", status: "ok", found: 3, added: 2, updated: 1 },
        { id: "sus", status: "error", found: 0 },
      ],
      added: 2, updated: 1,
    }];
    return state.runs;
  });
  const summary = summarizeMetrics(await store.get(owner), at);
  const empleadores = summary.groups.find(item => item.group === "empleadores")!;
  assert.equal(empleadores.aportes, 2);
  assert.equal(empleadores.duplicadosEvitados, 1);
  assert.equal(empleadores.falsosAbiertos, 1);
  assert.equal(empleadores.corridas, 1);
  assert.equal(empleadores.errores, 0);
  assert.equal(empleadores.latenciaMs, 86_400_000);
  const hackatones = summary.groups.find(item => item.group === "hackatones")!;
  assert.equal(hackatones.errores, 1);
  assert.equal(hackatones.aportes, 0);
  assert.equal(summary.cierresProximos, 1);
  assert.equal(summary.cerradasMes, 1);
  assert.deepEqual(summary.corridas[0].fuentes, ["Páginas de empleadores", "Calendarios de hackatones"]);
  assert.equal(summary.corridas[0].nuevas, 2);
});

test("la frecuencia personalizada rige el próximo intento y rechaza rangos inválidos", async () => {
  const store = new LocalStore(":memory:");
  await updateCadence(store, owner, { fast: 45 }, at);
  assert.deepEqual((await store.get(owner)).cadence, { fast: 45 });
  const fast = { ...source("cadence", async () => [job]), scope: "fast" as const };
  const res = await runDiscovery(store, owner, { now: at, configured: [fast] });
  const state = await store.get(owner);
  assert.equal(Date.parse(state.sources.cadence.nextAt!) - Date.parse(res.run!.endedAt), 45 * 60_000);
  await assert.rejects(() => updateCadence(store, owner, { fast: 3 }, at), /entre 5 y 1440/);
  await assert.rejects(() => updateCadence(store, owner, {}, at), /al menos una frecuencia/);
});

test("runDiscovery registra aportes y actualizaciones por fuente", async () => {
  const store = new LocalStore(":memory:");
  await store.update(owner, state => reconcile(state, job, checkedAt).entry);
  const a: Source = { ...source("a", async () => []), scope: "fast" };
  const b: Source = { ...source("b", async () => []), scope: "standard" };
  const collect: typeof runSources = async list => list.map(item => ({
    report: { id: item.id, status: "ok" as const, found: 1 },
    findings: item.id === "a"
      ? [{ ...job, title: "Psicología clínica · caso actualizado" }]
      : [{ ...blankObservation(publicJob + "-nueva"), kind: "job" as const, category: "psychology" as const, title: "Nueva vacante", verification: "confirmed" as const }],
  }));
  const res = await runDiscovery(store, owner, { now: at, configured: [a, b], collect });
  const byId = new Map(res.run?.sources.map(item => [item.id, item]));
  assert.equal(byId.get("a")?.added, 0);
  assert.equal(byId.get("a")?.updated, 1);
  assert.equal(byId.get("b")?.added, 1);
  assert.equal(byId.get("b")?.updated, 0);
});

test("el historial detalla cierres confirmados y liberaciones", async () => {
  const store = new LocalStore(":memory:");
  const base = { ...job, externalId: "otro:1", canonicalUrl: publicJob + "1" };
  const open = await store.update(owner, state => reconcile(state, base, checkedAt).entry);
  await changePublication(store, owner, open.id, true, at);
  await store.update(owner, state => reconcile(state, { ...base, closesAt: "2026-12-09T12:00:00.000Z" }, checkedAt).entry);
  await store.update(owner, state => reconcile(state, { ...job, externalId: "otro:2", canonicalUrl: publicJob + "2" }, checkedAt).entry);
  await store.update(owner, state => reconcile(state, { ...job, externalId: "otro:2", canonicalUrl: publicJob + "2", closesAt: "2026-12-09T12:00:00.000Z", evidence: [] }, checkedAt).entry);
  const closed = (await store.get(owner)).history.filter(item => item.label === "Cerrada").map(item => item.detail);
  assert.deepEqual(closed, ["Se cumplió la fecha de cierre.", "La fuente oficial confirmó el cierre."]);
  const shared = (await store.get(owner)).history.find(item => item.label === "Liberada para colegas");
  assert.equal(shared?.detail, "Acceso de lectura durante 30 días.");
});

test("historyMatches filtra por tipo de actividad", () => {
  assert.equal(historyMatches("Cerrada", "closed"), true);
  assert.equal(historyMatches("Liberada para colegas", "shared"), true);
  assert.equal(historyMatches("Retirada de la lista", "revoked"), true);
  assert.equal(historyMatches("Postulada", "applied"), true);
  assert.equal(historyMatches("Descartada", "dismissed"), true);
  assert.equal(historyMatches("Detectada", "all"), true);
  assert.equal(historyMatches("Detectada", "closed"), false);
  assert.equal(historyMatches("Verificación actualizada", "all"), true);
});

test("summarizePlan ordena fases, marca reintentos y resume el registro", () => {
  const runs = [{
    id: "r1", startedAt: "2026-12-10T18:00:00.000Z", endedAt: "2026-12-10T18:00:10.000Z",
    sources: [
      { id: "a", status: "ok" as const, found: 2, added: 1, updated: 0 },
      { id: "b", status: "error" as const, found: 0, message: "sin respuesta" },
      { id: "c", status: "ok" as const, found: 1, added: 0, updated: 1 },
    ],
    added: 1, updated: 1,
  }];
  const scope = (id: string) => id === "a" ? "fast" as const : id === "b" ? "standard" as const : id === "c" ? "broad" as const : null;
  const steps = summarizePlan(runs, scope);
  assert.deepEqual(steps.map(item => item.status), ["done", "retry", "done", "done"]);
  assert.equal(steps[3].detail, "1 nueva · 1 actualizada.");
  assert.deepEqual(summarizePlan([], () => null).map(item => item.status), ["pending", "pending", "pending", "pending"]);
});

test("la detección rápida corre antes que la verificación amplia y los reintentos van al final", async () => {
  const store = new LocalStore(":memory:");
  const calls: string[][] = [];
  const collect: typeof runSources = async list => {
    calls.push(list.map(item => item.id));
    return list.map(item => ({ report: { id: item.id, status: "ok" as const, found: 0 }, findings: [] }));
  };
  const broad: Source = { id: "broad", label: "broad", minutes: 60, scope: "broad", collect: async () => [] };
  const fast: Source = { id: "fast", label: "fast", minutes: 30, scope: "fast", collect: async () => [] };
  const retry: Source = { id: "retry", label: "retry", minutes: 30, scope: "fast", collect: async () => [] };
  await store.update(owner, state => {
    state.sources.retry = { lastAt: null, nextAt: null, status: "error", failures: 2 };
    return state.sources.retry;
  });
  const res = await runDiscovery(store, owner, { now: at, configured: [broad, fast, retry], collect });
  assert.deepEqual(calls, [["fast"], ["broad"], ["retry"]]);
  assert.equal(res.run?.sources.length, 3);
});

test("psychologyAreaOf clasifica áreas de psicología y distingue PIE escolar de PIE de protección", async () => {
  const { psychologyAreaOf } = await import("../lib/domain");
  const sample = (title: string, summary: string | null = null, category: "psychology" | "ai" = "psychology") =>
    psychologyAreaOf({ category, title, summary, organization: null, requirements: [] });

  assert.equal(sample("Psicólogo/a clínico/a adultos atención online"), "clinica");
  assert.equal(sample("PSICÓLOGO/A PROYECTO PRM OSORNO"), "comunitaria");
  assert.equal(sample("ACOMPAÑANTE TERAPEUTICO AFT-PF LA UNION"), "comunitaria");
  assert.equal(sample("PSICÓLOGO/A 40 HORAS PIE SAYANY (Servicio de protección)"), "comunitaria");
  assert.equal(sample("PSICOLOGO 40 HRS EQUIPO PIE LICEO CATÓLICO"), "educacional");
  assert.equal(sample("Analista Senior Reclutamiento y Selección"), "organizacional");
  assert.equal(sample("Perito Psicólogo Forense"), "forense");
  assert.equal(sample("Psicólogo deportivo club alto rendimiento"), "deportiva");
  assert.equal(sample("PSICÓLOGA/O", null), null);
  assert.equal(sample("AI Engineer", "Clínica médica", "ai"), null);
});
