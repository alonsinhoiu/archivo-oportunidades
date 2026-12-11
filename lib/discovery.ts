import { visibleText } from "./html";
import { publicUrl, urlIdentity, type Observation, type SourceResult, type State } from "./domain";
import { extractCandidate, metaKey, searchCited, searchCitedRich } from "./meta";
import { getPublicPage, NonPublicTargetError } from "./public-fetch";
import { blankObservation } from "./reconcile";
import { accorPostingLinks, accorSearch, chileTrabajosLinks, chileTrabajosPages, parseAccorPosting, contextualEvidence, extractMetaDescription, extractPublicEmail, extractStartupWebsite, findStartupSubpages, linksOnPage, parseDevpostHackathons, parseGetOnBoard, parseMlhEvents, parsePublicPage, parseStartupFeed, parseVagasListing, psychologyPattern, seasonalPattern, urls, vagasPages } from "./sources";

type FetchPage = typeof getPublicPage;
export type Source = { id: string; label: string; minutes: number; scope: "fast" | "standard" | "broad"; available?: () => boolean; collect: (at: string, fetchPage: FetchPage, state: State) => Promise<Observation[]> };

async function collected(results: Promise<Observation[]>[]) {
  const completed = await Promise.allSettled(results);
  if (completed.every(item => item.status === "rejected")) throw new Error("No se pudo consultar la fuente; se conservaron los resultados anteriores.");
  return completed.flatMap(item => item.status === "fulfilled" ? item.value : []);
}

async function mapBatched<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = [];
  for (let i = 0; i < items.length; i += size) {
    const batch = await Promise.allSettled(items.slice(i, i + size).map(fn));
    out.push(...batch);
  }
  return out;
}

export async function inspectUrl(input: string, at: string, transport: FetchPage = getPublicPage): Promise<Observation[]> {
  const url = publicUrl(input);
  const isLinkedIn = /(^|\.)linkedin\.com$/.test(new URL(url).hostname);
  if (new URL(url).hostname === "www.getonbrd.com" && new URL(url).pathname.startsWith("/jobs/")) {
    try {
      const page = await transport(urls.getOnBoard);
      return parseGetOnBoard(page.text, at).filter(item => urlIdentity(item.canonicalUrl) === urlIdentity(url));
    } catch { return []; }
  }
  const accor = new URL(url).hostname === "jobs.smartrecruiters.com" ? new URL(url).pathname.match(/^\/accor\/(\d+)(?:-|$)/i) : null;
  if (accor) {
    try {
      const page = await transport("https://api.smartrecruiters.com/v1/companies/accor/postings/" + accor[1]);
      return parseAccorPosting(page.text, at);
    } catch { return []; }
  }
  if (!isLinkedIn) {
    try {
      const page = await transport(url);
      const observations = parsePublicPage(page.url, page.text, at);
      if (observations.length) return observations;
      const candidate = await extractCandidate(visibleText(page.text), page.url, at);
      return candidate ? [candidate] : [];
    } catch (error) {
      if (error instanceof NonPublicTargetError) return [];
      // An unavailable page can still have an official counterpart.
    }
  }
  if (!metaKey()) return [];
  const target = new URL(url);
  const candidates = await searchCited("Encuentra la convocatoria oficial equivalente a " + target.origin + target.pathname + ". Verifica identidad de requisición y muestra su URL exacta.");
  // Secondary search can't establish that two different postings are the same. Only merge a candidate if it
  // is the same URL or its directly fetched HTML explicitly identifies the original public posting.
  const confirmed = await Promise.allSettled(candidates.slice(0, 3).map(async candidate => {
    if (/(^|\.)linkedin\.com$/.test(new URL(candidate).hostname)) return [];
    const page = await transport(candidate);
    const matchesOriginal = urlIdentity(page.url) === urlIdentity(url) || page.text.includes(url);
    return matchesOriginal ? parsePublicPage(page.url, page.text, at) : [];
  }));
  return confirmed.flatMap(item => item.status === "fulfilled" ? item.value : []);
}

async function readVerified(url: string, at: string, fetchPage: FetchPage) {
  const page = await fetchPage(url);
  return parsePublicPage(page.url, page.text, at);
}
const municipalIndex = "https://erebango.rs.gov.br/?s=psicologo";
const healthIndex = "https://www.gov.br/saude/pt-br/search?SearchableText=hackathon%20sus";

export const sources: Source[] = [
  {
    id: "municipal", label: "Convocatorias municipales de Brasil", minutes: 30, scope: "fast",
    async collect(at, fetchPage) {
      const list = await fetchPage(municipalIndex).then(page =>
        linksOnPage(page.text, page.url, target => target.hostname === "erebango.rs.gov.br" && /publicacoes_legais\/.+psicologo/i.test(target.pathname), 4)
      ).catch(() => []);
      return collected([...new Set([...list, urls.erebango])].slice(0, 5).map(url => readVerified(url, at, fetchPage)));
    },
  },
  {
    id: "sus", label: "Hackathon SUS y resultados de innovación", minutes: 720, scope: "broad",
    async collect(at, fetchPage) {
      const index = await fetchPage(healthIndex).then(page =>
        linksOnPage(page.text, page.url, target => target.hostname === "www.gov.br" && /noticias\/.+hackathon-sus.*vencedor/.test(target.pathname), 3)
      ).catch(() => []);
      const observations = await collected([...new Set([...index, urls.sus])].map(url => readVerified(url, at, fetchPage)));
      for (const item of observations.filter(o => o.kind === "signal")) {
        for (const next of item.followups.slice(0, 2)) {
          try {
            const page = await fetchPage(next);
            const evidence = contextualEvidence(page.url, page.text, at);
            if (evidence) item.evidence.push({ ...evidence, role: "context" });
          } catch { item.needsReview = true; }
        }
      }
      return observations;
    },
  },
  {
    id: "hospitality", label: "Accor · Hotelería en Brasil", minutes: 60, scope: "standard",
    async collect(at, fetchPage) {
      const page = await fetchPage(accorSearch);
      const links = accorPostingLinks(page.text);
      if (!links.length) return [];
      return collected(links.map(async url => parseAccorPosting((await fetchPage(url)).text, at)));
    },
  },
  {
    id: "chiletrabajos", label: "ChileTrabajos · Psicología en Chile", minutes: 60, scope: "standard",
    async collect(at, fetchPage, state) {
      const atMs = Date.parse(at);
      const recentlyVerified = new Set(
        state.entries
          .filter(item => !item.needsReview && Number.isFinite(atMs) && atMs - Date.parse(item.checkedAt) < 43_200_000)
          .flatMap(item => [item.canonicalUrl, ...item.evidence.map(e => e.url)].map(urlIdentity)),
      );
      const pages = await Promise.allSettled(chileTrabajosPages.map(url => fetchPage(url)));
      if (pages.every(item => item.status === "rejected")) throw new Error("No se pudo consultar ChileTrabajos.");
      const links = [...new Set(
        pages.flatMap(item => item.status === "fulfilled" ? chileTrabajosLinks(item.value.text, item.value.url, 30) : []),
      )].filter(url => !recentlyVerified.has(urlIdentity(url))).slice(0, 120);
      if (!links.length) return [];
      const completed = await mapBatched(links, 12, url => readVerified(url, at, fetchPage));
      if (completed.every(item => item.status === "rejected")) throw new Error("No se pudieron leer las vacantes de ChileTrabajos.");
      return completed
        .flatMap(item => item.status === "fulfilled" ? item.value : [])
        .filter(item => item.category === "psychology");
    },
  },
  {
    id: "getonbrd", label: "Get on Board · IA, LLM y Builders", minutes: 60, scope: "standard",
    async collect(at, fetchPage) {
      return collected([urls.getOnBoard, urls.getOnBoardLlm].map(async url => {
        const page = await fetchPage(url);
        return parseGetOnBoard(page.text, at);
      }));
    },
  },
  {
    id: "hackathons", label: "Convocatorias y bases de hackatones", minutes: 720, scope: "broad",
    async collect(at, fetchPage) {
      const pages = await Promise.allSettled([urls.devpostApi, urls.devpostApiPage2].map(url =>
        fetchPage(url).then(page => parseDevpostHackathons(page.text, at))
      ));
      const listings = pages.flatMap(item => item.status === "fulfilled" ? item.value : []);
      const primary = readVerified(urls.twilio, at, fetchPage).catch(() => readVerified(urls.twilioAnnouncement, at, fetchPage));
      const filtered = listings.filter(item => new URL(item.canonicalUrl).hostname !== "twilio.devpost.com");
      const verifyRules = filtered.slice(0, 6).map(async item => {
        const rulesUrl = item.followups[0];
        if (!rulesUrl) return [item];
        try {
          const parsed = await readVerified(rulesUrl, at, fetchPage);
          if (!parsed.length) return [item];
          const verified = parsed[0];
          return [{
            ...verified,
            organization: item.organization ?? verified.organization,
            evidence: [...verified.evidence, ...item.evidence],
          }];
        } catch {
          return [item];
        }
      });
      const rest = filtered.slice(6).map(item => Promise.resolve([item]));
      const mlh = fetchPage(urls.mlhEvents).then(page => parseMlhEvents(page.text, page.url, at));
      return collected([primary, ...verifyRules, ...rest, mlh]);
    },
  },
  {
    id: "startups-rss", label: "Señales de startups · LatamList y Startups.com.br", minutes: 720, scope: "broad",
    async collect(at, fetchPage, state) {
      const base = await collected([urls.latamList, urls.startupsBr].map(async url => {
        const page = await fetchPage(url);
        return parseStartupFeed(page.text, page.url, at);
      }));
      const byExt = new Map(state.entries.filter(e => e.externalId).map(e => [e.externalId!, e]));
      const byUrl = new Map(state.entries.map(e => [e.canonicalUrl, e]));
      const needsEnrich = (item: Observation) => {
        const existing = (item.externalId && byExt.get(item.externalId)) || byUrl.get(item.canonicalUrl);
        return !existing || (!existing.contact && !existing.evidence.some(ev => ev.role === "official"));
      };
      const targets = new Set(base.filter(needsEnrich).slice(0, 6).map(i => i.canonicalUrl));
      const enriched = await Promise.all(base.map(async item => {
        if (!targets.has(item.canonicalUrl)) return item;
        try {
          const article = await fetchPage(item.canonicalUrl);
          const site = extractStartupWebsite(article.text, article.url);
          if (!site) return item;
          try {
            const home = await fetchPage(site);
            const metaDesc = extractMetaDescription(home.text);
            let email = extractPublicEmail(home.text);
            if (!email) {
              const subUrl = findStartupSubpages(home.text, home.url, 1)[0];
              if (subUrl) {
                try {
                  const sub = await fetchPage(subUrl);
                  email = extractPublicEmail(sub.text);
                } catch {}
              }
            }
            return {
              ...item,
              actionUrl: home.url,
              summary: metaDesc ?? item.summary,
              contact: email ?? item.contact,
              evidence: [
                ...item.evidence,
                { url: home.url, title: (item.organization ?? "Startup") + " · Sitio oficial", role: "official" as const, checkedAt: at },
              ],
              followups: email ? item.followups : ["Sitio oficial verificado sin correo público visible; contactar vía web."],
            };
          } catch {
            return {
              ...item,
              actionUrl: site,
              followups: [`Sitio oficial detectado (${site}), pero no respondió al verificar.`],
            };
          }
        } catch {
          return item;
        }
      }));
      return enriched;
    },
  },
  {
    id: "vagas-br", label: "Temporada en Brasil · Vagas.com.br", minutes: 60, scope: "standard",
    async collect(at, fetchPage) {
      const results: Observation[] = [];
      const seen = new Set<string>();
      let succeeded = 0;
      for (const listUrl of vagasPages) {
        try {
          const page = await fetchPage(listUrl);
          succeeded += 1;
          for (const item of parseVagasListing(page.text, page.url, at)) {
            const key = item.externalId ?? item.canonicalUrl;
            if (!seen.has(key)) {
              seen.add(key);
              results.push(item);
            }
          }
        } catch {}
      }
      if (!succeeded) throw new Error("Vagas.com.br no respondió en ninguna de las búsquedas.");
      return results;
    },
  },
  {
    id: "pending", label: "Enlaces pendientes de verificar", minutes: 60, scope: "standard",
    async collect(at, fetchPage, state) {
      const pending = state.entries.filter(item => item.needsReview && item.verification === "pending").slice(0, 3);
      if (!pending.length) return [];
      return collected(pending.map(item => inspectUrl(item.canonicalUrl, at, fetchPage)));
    },
  },
  webSource("jobs-web", "Empleo abierto · búsqueda web", 60, "standard", [
    "Convocatorias y empleos de Psicología en el sector público de Chile: empleospublicos.cl, CESFAM, hospitales, Servicios de Salud, municipalidades, con enlace oficial y fecha de cierre.",
    "Empleos de Psicología y área psicosocial en programas sociales y ONG en Chile: PIE, PRM, AFT-PF, PPF, SERPAJ, Hogar de Cristo, Teletón, JUNJI, Fundación Integra.",
    "Ofertas de trabajo de psicólogo clínico, educacional, organizacional o reclutamiento y selección en Chile: trabajando.cl, laborum.cl, buk.cl, genoma.work, colegios, clínicas y universidades.",
    "Vacantes junior, builder, automatización con IA, agentes LLM, AI Product, evaluación de IA, salud digital o desarrollo full-stack Next.js/Python asistido con IA en Chile y remoto Latinoamérica (sin exigir 5+ años).",
    "Vagas temporárias e de verão 2026 2027 em Guarujá, Santos e Praia Grande (SP): hotel, pousada, hostel, recepcionista bilíngue espanhol, bar, restaurante, turismo, eventos e lojas.",
    "Vagas de temporada de verão remuneradas em praias do Brasil (Florianópolis, Balneário Camboriú, Búzios, Rio de Janeiro, Nordeste): hotelaria, pousadas, hostels, atendimento em espanhol, gastronomia e eventos.",
  ]),
  webSource("signals-web", "Premios, rondas y cohortes · búsqueda web", 720, "broad", [
    "Start-Up Chile, Platanus Ventures, CORFO, rondas semilla y startups de IA o salud digital en Chile y Latinoamérica. Buscar sitios oficiales de empresas.",
    "Resultados y ganadores de hackatones IA y salud digital, ganadores de edital Finep y hackatones próximos en Chile, Brasil y remoto con enlace a bases.",
    "Open or upcoming global online AI, cloud, and developer hackathons 2026 2027 (AWS Builder Center, Amplify, Google, Devpost, Lablab.ai) with official rules and registration links.",
  ]),
];

const spaPreserveHosts = /(?:^|\.)(?:builder\.aws\.com|empleospublicos\.cl|devpost\.com|startupchile\.org|trabajando\.cl|laborum\.cl|computrabajo\.com|buk\.cl|genoma\.work|airavirtual\.com|talana\.com|vagas\.com\.br|gupy\.io|infojobs\.com\.br)$/i;

function webSource(id: string, label: string, minutes: number, scope: Source["scope"], queries: string[]): Source {
  return {
    id, label, minutes, scope, available: () => Boolean(metaKey()),
    async collect(at, fetchPage, state) {
      const atMs = Date.parse(at);
      const recentlyVerified = new Set(
        state.entries
          .filter(item => !item.needsReview && Number.isFinite(atMs) && atMs - Date.parse(item.checkedAt) < 86_400_000)
          .flatMap(item => [item.canonicalUrl, ...item.evidence.map(e => e.url)].map(urlIdentity)),
      );
      const trail = state.entries.filter(item => item.kind === "signal" || item.verification === "announced" || item.needsReview).slice(0, 4);
      const follow = trail.length ? ["Para estos equipos o eventos, encuentra páginas oficiales de carreras, nuevos avisos o la próxima inscripción: " +
        trail.map(o => o.organization + " " + o.title).join("; ") + "."] : [];
      const lists = await Promise.allSettled([...queries, ...follow].map(searchCitedRich));
      if (lists.every(item => item.status === "rejected")) throw new Error("Falló la consulta web de Meta.");
      const seen = new Map<string, { url: string; title: string | null }>();
      for (const item of lists) {
        if (item.status !== "fulfilled") continue;
        for (const candidate of item.value) {
          const key = urlIdentity(candidate.url);
          if (!seen.has(key) && !recentlyVerified.has(key)) seen.set(key, candidate);
        }
      }
      const found = [...seen.values()].slice(0, 24);
      if (!found.length) return [];
      return collected(found.map(async ({ url, title }) => {
        const host = new URL(url).hostname;
        if (/(^|\.)linkedin\.com$/.test(host)) return [];
        const spaFallback = (): Observation[] => {
          if (!spaPreserveHosts.test(host) || !title) return [];
          const isHack = /hackat|buildathon|challenge|builder\.aws\.com|devpost\.com/i.test(title + " " + host);
          const isStartup = /startupchile\.org/i.test(host);
          return [{
            ...blankObservation(url),
            title: title.slice(0, 180),
            kind: isStartup ? "signal" : isHack ? "event" : "job",
            category: isStartup ? "startup" : isHack ? "hackathon" : psychologyPattern.test(title) ? "psychology" : seasonalPattern.test(title + " " + host) ? "seasonal" : "unknown",
            verification: isStartup ? "signal" : "pending",
            needsReview: true,
            actionUrl: isStartup ? null : url,
            summary: "Descubierto por búsqueda web en un sitio dinámico o con acceso restringido. Falta comprobar detalles en el enlace oficial.",
            evidence: [{ url, title, role: "context", checkedAt: at }],
          }];
        };
        try {
          const page = await fetchPage(url);
          const parsed = parsePublicPage(page.url, page.text, at);
          if (parsed.length) return parsed;
          const candidate = await extractCandidate(visibleText(page.text), page.url, at);
          return candidate ? [candidate] : spaFallback();
        } catch {
          return spaFallback();
        }
      }));
    },
  };
}

export async function runSources(selected: Source[], state: State, at: string, fetchPage: FetchPage = getPublicPage, budgetMs?: number) {
  const results = await Promise.all(selected.map(async source => {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const work = source.collect(at, fetchPage, state);
      const findings = budgetMs
        ? await Promise.race([
            work,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Tiempo de espera agotado en esta pasada.")), budgetMs);
            }),
          ])
        : await work;
      return { report: { id: source.id, status: "ok", found: findings.length } as SourceResult, findings };
    } catch (error) {
      const reason = error instanceof Error ? error.name + ": " + error.message.slice(0, 120) : "unknown";
      console.error(JSON.stringify({ event: "source_error", sourceId: source.id, reason, durationMs: Date.now() - started }));
      return { report: { id: source.id, status: "error", found: 0, message: "No se pudo verificar la fuente. Se reintentará." } as SourceResult, findings: [] };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }));
  return results;
}
