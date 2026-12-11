import { visibleText } from "./html";
import { publicUrl, urlIdentity, type Observation, type SourceResult, type State } from "./domain";
import { extractCandidate, metaKey, searchCited } from "./meta";
import { getPublicPage, NonPublicTargetError } from "./public-fetch";
import { accorPostingLinks, accorSearch, parseAccorPosting, contextualEvidence, linksOnPage, parseDevpostHackathons, parseGetOnBoard, parseMlhEvents, parsePublicPage, parseStartupFeed, urls } from "./sources";

type FetchPage = typeof getPublicPage;
export type Source = { id: string; label: string; minutes: number; scope: "fast" | "standard" | "broad"; available?: () => boolean; collect: (at: string, fetchPage: FetchPage, state: State) => Promise<Observation[]> };

async function collected(results: Promise<Observation[]>[]) {
  const completed = await Promise.allSettled(results);
  if (completed.every(item => item.status === "rejected")) throw new Error("No se pudo consultar la fuente; se conservaron los resultados anteriores.");
  return completed.flatMap(item => item.status === "fulfilled" ? item.value : []);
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
    id: "getonbrd", label: "Get on Board · Machine Learning & AI", minutes: 60, scope: "standard",
    async collect(at, fetchPage) {
      const page = await fetchPage(urls.getOnBoard);
      return parseGetOnBoard(page.text, at);
    },
  },
  {
    id: "hackathons", label: "Convocatorias y bases de hackatones", minutes: 720, scope: "broad",
    async collect(at, fetchPage) {
      const listings = await fetchPage(urls.devpostApi).then(page =>
        parseDevpostHackathons(page.text, at)
      ).catch(() => []);
      const primary = readVerified(urls.twilio, at, fetchPage).catch(() => readVerified(urls.twilioAnnouncement, at, fetchPage));
      const others = listings
        .filter(item => new URL(item.canonicalUrl).hostname !== "twilio.devpost.com")
        .slice(0, 8)
        .map(async item => {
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
      const mlh = fetchPage(urls.mlhEvents).then(page => parseMlhEvents(page.text, page.url, at));
      return collected([primary, ...others, mlh]);
    },
  },
  {
    id: "startups-rss", label: "Señales de startups · LatamList y Startups.com.br", minutes: 720, scope: "broad",
    async collect(at, fetchPage) {
      return collected([urls.latamList, urls.startupsBr].map(async url => {
        const page = await fetchPage(url);
        return parseStartupFeed(page.text, page.url, at);
      }));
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
    "Empleos Psicología recientes en Chile o Brasil: psicólogo clínico, escolar, psicosocial, edital psicólogo, fecha de cierre; avisos originales.",
    "Vacantes publicadas recientemente en desarrollo de IA, agentes LLM y automatización en español o portugués, Chile Brasil UF Brasil remoto Latina. También temporada turística: hotel pousada recepção temporária Brasil espanhol.",
  ]),
  webSource("signals-web", "Premios, rondas y cohortes · búsqueda web", 720, "broad", [
    "Resultados y ganadores de hackatones IA y salud digital, rondas semilla y presemilla, ganadores de edital Finep, cohortes Start-Up Chile. Chile, Brasil y Latinoamérica. Buscar sitios de equipos y anuncios originales.",
    "Hackatones próximos en Chile, Brasil y remoto, con enlace a bases e inscripción. Busca nuevas ediciones desde noticias de ganadores y páginas de organizadores.",
    "Open or upcoming global online AI, cloud, and developer hackathons 2026 2027 (AWS Builder Center, Amplify, Google, Devpost, Lablab.ai) with official rules and registration links.",
  ]),
];

function webSource(id: string, label: string, minutes: number, scope: Source["scope"], queries: string[]): Source {
  return {
    id, label, minutes, scope, available: () => Boolean(metaKey()),
    async collect(at, fetchPage, state) {
      const trail = state.entries.filter(item => item.kind === "signal" || item.verification === "announced" || item.needsReview).slice(0, 4);
      const follow = trail.length ? ["Para estos equipos o eventos, encuentra páginas oficiales de carreras, nuevos avisos o la próxima inscripción: " +
        trail.map(o => o.organization + " " + o.title).join("; ") + "."] : [];
      const lists = await Promise.allSettled([...queries, ...follow].map(searchCited));
      const found = [...new Set(lists.flatMap(item => item.status === "fulfilled" ? item.value : []))].slice(0, 8);
      if (lists.every(item => item.status === "rejected")) throw new Error("Falló la consulta web de Meta.");
      if (!found.length) return [];
      return collected(found.map(async url => {
        if (/(^|\.)linkedin\.com$/.test(new URL(url).hostname)) return [];
        const page = await fetchPage(url);
        const parsed = parsePublicPage(page.url, page.text, at);
        if (parsed.length) return parsed;
        const candidate = await extractCandidate(visibleText(page.text), page.url, at);
        return candidate ? [candidate] : [];
      }));
    },
  };
}

export async function runSources(selected: Source[], state: State, at: string, fetchPage: FetchPage = getPublicPage) {
  const results = await Promise.all(selected.map(async source => {
    try {
      const findings = await source.collect(at, fetchPage, state);
      return { report: { id: source.id, status: "ok", found: findings.length } as SourceResult, findings };
    } catch {
      return { report: { id: source.id, status: "error", found: 0, message: "No se pudo verificar la fuente. Se reintentará." } as SourceResult, findings: [] };
    }
  }));
  return results;
}
