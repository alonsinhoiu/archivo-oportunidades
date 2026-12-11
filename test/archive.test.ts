import assert from "node:assert/strict";
import { test } from "node:test";
import { importLink, changePublication, createInvite, revokeInvite, runDiscovery, updateEntry, makeDraft, updateProfile } from "../lib/engine";
import { eligibilityOf, publicUrl, statusOf, urlIdentity, type Observation } from "../lib/domain";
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
  const { token, id } = await createInvite(store, owner, at);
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
  const { token } = await createInvite(store, owner, at);
  await changePublication(store, owner, entry.id, true, at);
  await changePublication(store, owner, entry.id, false, at);
  assert.equal((await store.guest(token, at))?.entries.length, 0);
  await changePublication(store, owner, entry.id, true, at);
  await updateEntry(store, owner, entry.id, { decision: "dismissed" }, at);
  await updateEntry(store, owner, entry.id, { decision: "saved" }, at);
  assert.equal((await store.guest(token, at))?.entries.length, 0);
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
