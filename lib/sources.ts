import { collapse, elements, parseHtml, parseXml, plain, visibleText } from "./html";
import { type Category, defaultFxRates, formatSalary, type Observation, publicUrl } from "./domain";
import { blankObservation } from "./reconcile";

export const urls = {
  erebango: "https://erebango.rs.gov.br/publicacoes_legais/processo-seletivo-02-2026-psicologo-esf-ubs",
  sus: "https://www.gov.br/saude/pt-br/assuntos/noticias/2026/dezembro/hackathon-sus-anuncia-startups-vencedoras-com-projetos-voltados-ao-cuidado-oncologico",
  diasci: "https://diasci.com/produtos",
  twilio: "https://twilio.devpost.com/rules",
  twilioAnnouncement: "https://www.twilio.com/en-us/blog/developers/tutorials/building-blocks/getting-started-voice-ai",
  devpostApi: "https://devpost.com/api/hackathons?open_to[]=public&status[]=open&status[]=upcoming&per_page=40&page=1",
  devpostApiPage2: "https://devpost.com/api/hackathons?open_to[]=public&status[]=open&status[]=upcoming&per_page=40&page=2",
  mlhEvents: "https://mlh.io/seasons/2027/events",
  getOnBoard: "https://www.getonbrd.com/api/v0/categories/machine-learning-ai/jobs?per_page=50&lang=es&expand[]=company",
  getOnBoardLlm: "https://www.getonbrd.com/api/v0/search/jobs?query=LLM&per_page=50&expand[]=company",
  getOnBoardData: "https://www.getonbrd.com/api/v0/categories/data-science-analytics/jobs?per_page=50&lang=es&expand[]=company",
  chileTrabajosPsicologia: "https://www.chiletrabajos.cl/encuentra-un-empleo?2=psicologo",
  latamList: "https://latamlist.com/feed/",
  startupsBr: "https://startups.com.br/feed/",
};

export const chileTrabajosPages = [
  "https://www.chiletrabajos.cl/encuentra-un-empleo?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/30?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/60?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/90?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/120?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/150?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/180?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/210?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/240?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/270?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/300?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/330?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/360?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/390?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo/420?2=psicologo",
  "https://www.chiletrabajos.cl/encuentra-un-empleo?2=psicologia",
];

const urlIdentityOf = (url: string) => new URL(url).pathname.replace(/\/+$/, "");
type RecordObject = Record<string, unknown>;
const record = (a: unknown): RecordObject => a && typeof a === "object" && !Array.isArray(a) ? a as RecordObject : {};
const string = (a: unknown) => typeof a === "string" && a.trim() ? collapse(a) : null;
const array = (a: unknown): unknown[] => Array.isArray(a) ? a : a == null ? [] : [a];

function absolute(value: string | null, base: string) {
  try { return value ? publicUrl(new URL(value, base).href) : null; } catch { return null; }
}

function timestamp(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
function posted(value: string | null) {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))) return value;
  const sqlDate = value?.match(/^(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}$/)?.[1];
  if (sqlDate && Number.isFinite(Date.parse(sqlDate))) return sqlDate;
  return timestamp(value);
}

function structured(tree: ReturnType<typeof parseHtml>) {
  const nodes: RecordObject[] = [];
  const add = (value: unknown, depth = 0) => {
    if (depth > 4 || nodes.length >= 80) return;
    for (const item of array(value).slice(0, 80 - nodes.length)) {
      const node = record(item);
      nodes.push(node);
      if (node["@graph"]) add(node["@graph"], depth + 1);
    }
  };
  for (const el of elements(tree, "script")) {
    if (el.attribs.type !== "application/ld+json") continue;
    try { add(JSON.parse(el.children.map(node => node.type === "text" ? node.data : "").join(""))); }
    catch { /* Some publishers ship invalid metadata. */ }
  }
  return nodes;
}
const hasType = (node: RecordObject, suffix: string) => array(node["@type"]).some(v => typeof v === "string" && v.split(/[/#]/).at(-1) === suffix);

export const psychologyPattern = /psic[oó]log|psycholog|psicosocial|acompa[ñn]ante terap[eé]utic|\b(?:pie|prm|aft[- ]?pf|ppf)\b|reclutamiento y selecci[oó]n|desarrollo organizacional/i;

function classified(text: string): Category {
  if (psychologyPattern.test(text)) return "psychology";
  if (/temporad|sazonal/i.test(text) && /hote|pousada|turis|resort|recep/i.test(text)) return "seasonal";
  if (/\b(?:ia|ai|llm)\b|intelig[eê]ncia artificial|machine learning/i.test(text)) return "ai";
  return "unknown";
}

function plainMarkup(value: string | null) {
  if (!value) return null;
  const text = visibleText(value);
  if (text.length <= 1200) return text;
  const slice = text.slice(0, 1200);
  const cut = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("; "), slice.lastIndexOf(" "));
  return (cut > 700 ? slice.slice(0, cut) : slice).trimEnd() + "…";
}

function generic(tree: ReturnType<typeof parseHtml>, url: string, at: string): Observation[] {
  const output: Observation[] = [];
  for (const node of structured(tree)) {
    const isJob = hasType(node, "JobPosting");
    const isEvent = hasType(node, "Event") || hasType(node, "Hackathon");
    if (!isJob && !isEvent) continue;
    const t = string(node.title ?? node.name);
    if (!t || (isEvent && !/hackat|hack day|buildathon/i.test(t))) continue;
    const o = blankObservation(url);
    const org = record(node.hiringOrganization ?? node.organizer);
    const rawAddress = record(record(array(node.jobLocation ?? node.location)[0]).address);
    const country = string(rawAddress.addressCountry) ?? string(record(rawAddress.addressCountry).name);
    const rawDesc = string(node.description);
    const desc = plainMarkup(rawDesc);
    const fullDesc = rawDesc ? visibleText(rawDesc) : desc;
    const modality = /TELECOMMUTE|OnlineEventAttendanceMode/i.test(String(node.jobLocationType ?? node.eventAttendanceMode ?? "")) ? "Remoto" : null;
    const identity = string(record(node.identifier).value) ?? string(node.identifier);
    // Use the visited URL as evidence; a third-party canonical URL has to be visited before it is trusted.
    const official = /(?:\.gov\.(?:br|cl)|\.gov\b|\.gob\.cl|\.gupy\.io|\.devpost\.com|(?:^|\.)greenhouse\.io|(?:^|\.)lever\.co|(?:^|\.)ashbyhq\.com|(?:^|\.)chiletrabajos\.cl|(?:^|\.)vagas\.com\.br)$/.test(new URL(url).hostname);
    const offer = record(array(node.offers)[0]);
    const deadlineRaw = string(isJob ? node.validThrough : offer.validThrough);
    const close = timestamp(deadlineRaw);
    const eventReady = isEvent && offer.availability === "https://schema.org/InStock"
      && Boolean(close) && !/EventCancelled|EventPostponed/.test(String(node.eventStatus ?? ""));
    const hostClean = new URL(url).hostname.replace(/^www\./, "");
    const isChileTrabajos = hostClean === "chiletrabajos.cl";
    const isVagas = hostClean === "vagas.com.br";
    const jobReady = isJob && (Boolean(close) || isChileTrabajos || isVagas);
    let category = isJob ? classified(t) : "hackathon";
    if (isVagas && category === "unknown" && vagasSeasonalHint.test(`${t} ${desc ?? ""}`)) {
      category = "seasonal";
    }
    const offerURL = absolute(string(offer.url), url);
    const actionURL = isJob ? url : offerURL ?? url;
    const ctId = isChileTrabajos ? url.match(/-(\d+)(?:\/)?$/)?.[1] : null;
    const vagasId = isVagas ? url.match(/\/vagas\/(v\d+)/i)?.[1] : null;
    const normalizedCountry = country === "CL" ? "Chile" : country === "BR" ? "Brasil" : country;
    const locLocality = string(rawAddress.addressLocality);
    const locRegion = normalizedCountry === "Chile" ? null : string(rawAddress.addressRegion);
    const locParts = [locLocality];
    if (locRegion && locRegion.toLowerCase() !== (locLocality ?? "").toLowerCase()) locParts.push(locRegion);
    if (normalizedCountry) locParts.push(normalizedCountry);
    const salary = isJob ? extractSalaryFromNode(node, fullDesc, normalizedCountry === "Brasil" || isVagas) : null;
    Object.assign(o, {
      title: t, kind: isJob ? "job" : "event", category,
      organization: string(org.name), location: locParts.filter(Boolean).join(", ") || null,
      modality, summary: desc, publishedAt: isJob ? posted(string(node.datePosted)) : null,
      closesAt: close, deadlineText: deadlineRaw,
      verification: official && (jobReady || eventReady) ? "confirmed" : "pending",
      actionUrl: actionURL,
      externalId: ctId ? "chiletrabajos:" + ctId : vagasId ? "vagas:" + vagasId : identity ? new URL(url).hostname + ":" + identity : null,
      salary,
      requirements: [], evidence: [{ url, title: isChileTrabajos ? "ChileTrabajos · " + t : isVagas ? "Vagas.com.br · " + t : t, role: official ? "official" : "context", checkedAt: at }],
    });
    output.push(o);
  }
  return output;
}

function erebango(tree: ReturnType<typeof parseHtml>, url: string, at: string, body: string) {
  if (!/Psic[oó]logo.{0,15}ESF\/UBS/i.test(body)) return [];
  const deadline = body.match(/at[eé]\s*(\d{1,2})h(\d{2})?\s*de\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const close = deadline ? timestamp(deadline[5]+"-"+deadline[4]+"-"+deadline[3]+"T"+deadline[1].padStart(2,"0")+":"+(deadline[2]??"00")+":00-03:00") : null;
  const heading = elements(tree, "h1")[0];
  const text = heading ? plain(heading) : "Psicólogo ESF/UBS";
  const meta = elements(tree, "meta").find(node => node.attribs.property === "article:published_time");
  const time = elements(tree, "time").find(node => node.attribs.datetime);
  const opening = body.match(/Publica[çc][ãa]o do Edital de Abertura\s*[:–-]?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const publication = timestamp(meta?.attribs.content ?? null) ?? posted(time?.attribs.datetime ?? null) ??
    (opening ? opening[3] + "-" + opening[2] + "-" + opening[1] : null);
  return [make(url, at, {
    title: "Psicólogo ESF/UBS", organization: "Municipalidad de Erebango", category: "psychology", kind: "job",
    location: "Erebango, Rio Grande do Sul, Brasil", modality: "Presencial",
    summary: "Contratación temporal de atención primaria y grupos terapéuticos.",
    requirements: /CRP ativo/i.test(body) ? ["Formación en Psicología", "CRP activo"] : [],
    eligibilityNotes: /CRP ativo/i.test(body) ? "La convocatoria exige CRP activo." : null,
    deadlineText: close && deadline ? deadline[3]+"/"+deadline[4]+"/"+deadline[5]+" · "+deadline[1]+":"+(deadline[2]??"00")+" (Brasilia)" : null,
    closesAt: close, publishedAt: publication, verification: close ? "confirmed" : "pending", actionUrl: url,
    evidence: [{ url, title: text, role: "official", checkedAt: at }],
  })];
}

function sus(url: string, at: string, body: string): Observation[] {
  const results: Observation[] = [];
  if (/(?:1º lugar|primeiro lugar).{0,180}Diasci|Diasci.{0,180}(?:1º lugar|primeiro lugar)/i.test(body) && /Dionco/i.test(body)) {
    results.push(make(url, at, {
      category: "startup", kind: "signal", title: "Diasci · Ganadora del Hackathon SUS", organization: "Diasci PD&I",
      location: "São Paulo, Brasil", summary: "El Ministerio de Salud identificó a Diasci y su proyecto Dionco como ganadores nacionales.",
      verification: "signal", externalId: "govbr:hackathon-sus-2026:diasci", followups: [urls.diasci],
    }));
  }
  const next = body.match(/pr[oó]xima edi[çc][aã]o.{0,140}?(20\d{2})/i);
  if (next) {
    results.push(make(url, at, {
      category: "hackathon", kind: "event", title: "Hackathon SUS " + next[1], organization: "Ministerio de Salud de Brasil",
      location: "Brasil", summary: "El organizador confirmó la siguiente edición. El anuncio no fija el plazo de inscripción.",
      verification: "announced", externalId: "govbr:hackathon-sus:" + next[1], followups: [url],
    }));
  }
  return results;
}

function pacificOffset(year: number, month: number, day: number, zone?: string) {
  if (zone?.toUpperCase() === "PDT") return "-07:00";
  if (zone?.toUpperCase() === "PST") return "-08:00";
  if (month < 3 || month > 11) return "-08:00";
  if (month > 3 && month < 11) return "-07:00";
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstSunday = 1 + ((7 - firstDow) % 7);
  if (month === 3) return day >= firstSunday + 7 ? "-07:00" : "-08:00";
  return day < firstSunday ? "-07:00" : "-08:00";
}

function devpostRules(tree: ReturnType<typeof parseHtml>, url: string, at: string, body: string): Observation[] {
  const host = new URL(url).hostname;
  const slug = host.replace(/\.devpost\.com$/, "");
  const isTwilio = host === "twilio.devpost.com";
  if (isTwilio && !/Twilio Voice AI Hackathon/i.test(body)) return [];
  const heading = elements(tree, "h1")[0];
  const titleNode = elements(tree, "title")[0];
  const rawTitle = (heading ? plain(heading) : titleNode ? plain(titleNode) : "").replace(/\s*[-–—|]\s*Devpost$/i, "").replace(/\s+Rules$/i, "").trim();
  const title = isTwilio ? "Twilio Voice AI Hackathon" : rawTitle;
  if (!title) return [];
  const end = body.match(/Submission Period.{0,260}?[-–—]\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,?\s*)?(\w+)\s+(\d{1,2}),\s*(20\d{2})\s*\((\d{1,2}):(\d{2})\s*(am|pm)\s*Pacific Time\)/i);
  const marker = body.match(/Deadline:\s*(\w+)\s+(\d{1,2}),\s*(20\d{2})\s*@\s*(\d{1,2}):(\d{2})\s*(am|pm)\s*(PST|PDT)/i);
  const date = end ?? marker;
  const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".toLowerCase().split(" ");
  const month = date ? months.indexOf(date[1].slice(0, 3).toLowerCase()) + 1 : 0;
  const clock = date ? (Number(date[4]) % 12 + (date[6].toLowerCase() === "pm" ? 12 : 0)) : 0;
  const offset = date && month ? pacificOffset(Number(date[3]), month, Number(date[2]), marker?.[7]) : null;
  const close = date && month && offset ? timestamp(date[3] + "-" + String(month).padStart(2, "0") + "-" + date[2].padStart(2, "0") + "T" + String(clock).padStart(2, "0") + ":" + date[5] + ":00" + offset) : null;
  const excludesBrazil = /(?:including, but not limited to|not open to|ineligible|excluded|residents of).{0,240}\b(?:Brazil|Brasil)\b/i.test(body);
  const excludesChile = /(?:including, but not limited to|not open to|ineligible|excluded|residents of).{0,240}\bChile\b/i.test(body);
  const excludedResidences = [...(excludesBrazil ? ["BR"] : []), ...(excludesChile ? ["CL"] : [])];
  const excludedNames = [...(excludesBrazil ? ["Brasil"] : []), ...(excludesChile ? ["Chile"] : [])];
  const eligibilityNotes = excludedNames.length ? "Las bases excluyen a residentes de " + excludedNames.join(" y ") + "." : null;
  const verifiedOpen = Boolean(close) && (isTwilio ? /Registration Period/i.test(body) : /(?:Registration Period|Submission Period)/i.test(body));
  return [make(url, at, {
    category: "hackathon", kind: "event", title,
    organization: isTwilio ? "Twilio · Devpost" : "Devpost",
    location: "En línea", modality: "Remoto",
    summary: isTwilio ? "Hackatón para construir con agentes de voz e IA." : "Bases oficiales del hackatón en Devpost.",
    verification: verifiedOpen ? "confirmed" : "pending",
    deadlineText: date && close ? date[2] + " " + date[1] + " " + date[3] + " · " + date[4] + ":" + date[5] + " " + date[6] + " (Pacífico)" : null,
    closesAt: close, actionUrl: "https://" + host + "/", excludedResidences,
    eligibilityNotes, externalId: isTwilio ? "devpost:twilio-voice-ai-2026" : "devpost:" + slug,
  })];
}

function make(url: string, at: string, info: Partial<Observation>): Observation {
  return {
    ...blankObservation(url),
    evidence: [{ url, title: info.title ?? "Aviso original", role: "official", checkedAt: at }],
    ...info,
  };
}

export function parsePublicPage(input: string, html: string, at: string) {
  const url = publicUrl(input);
  const tree = parseHtml(html);
  const body = visibleText(html);
  const host = new URL(url).hostname;
  if (host.replace(/^www\./, "") === "erebango.rs.gov.br" && url.includes("psicologo")) return erebango(tree, url, at, body);
  if (host.replace(/^www\./, "") === "gov.br" && url.includes("hackathon-sus")) return sus(url, at, body);
  if (host.endsWith(".devpost.com") && (host === "twilio.devpost.com" || new URL(url).pathname === "/rules")) return devpostRules(tree, url, at, body);
  if (host === "www.twilio.com" && urlIdentityOf(url) === urlIdentityOf(urls.twilioAnnouncement) && /Voice AI Hackathon/i.test(body)) {
    return [make(url, at, {
      category: "hackathon", kind: "event", title: "Twilio Voice AI Hackathon", organization: "Twilio · Devpost",
      location: "En línea", modality: "Remoto", verification: "pending", needsReview: true,
      summary: "El organizador anunció el evento. Falta comprobar el plazo exacto y los requisitos de residencia en las bases.",
      actionUrl: urls.twilio, externalId: "devpost:twilio-voice-ai-2026", followups: [urls.twilio],
    })];
  }
  return generic(tree, url, at);
}

export function linksOnPage(html: string, base: string, match: (url: URL) => boolean, limit = 5) {
  const result = new Set<string>();
  for (const el of elements(parseHtml(html), "a")) {
    const url = absolute(el.attribs.href ?? null, base);
    if (url && match(new URL(url))) result.add(url);
    if (result.size >= limit) break;
  }
  return [...result];
}

export function contextualEvidence(base: string, html: string, at: string) {
  const host = new URL(base).hostname;
  const titleNode = elements(parseHtml(html), "title")[0];
  const title = titleNode ? plain(titleNode) : null;
  if (host !== "diasci.com") return null;
  if (!/Dionco/i.test(visibleText(html))) return null;
  return { url: base, title: title || "Diasci · Dionco", role: "official" as const, checkedAt: at };
}

const excludedAiRolePattern = /\b(?:senior|sr\.?|staff|principal|lead|head|director|architect|power\s*bi|bi\s+(?:analyst|engineer|developer)|data\s+engineer)\b/i;

export function parseGetOnBoard(payload: string, at: string): Observation[] {
  const json = record(JSON.parse(payload));
  if (!Array.isArray(json.data)) throw new Error("La respuesta de Get on Board no contiene vacantes.");
  return json.data.flatMap((raw: unknown) => {
    const job = record(raw);
    const a = record(job.attributes);
    const title = string(a.title);
    const url = absolute(string(record(job.links).public_url), urls.getOnBoard);
    if (!title || excludedAiRolePattern.test(title) || !url || new URL(url).hostname !== "www.getonbrd.com") return [];
    const company = record(record(record(a.company).data).attributes);
    const countries = array(a.countries).map(string).filter(Boolean);
    const seconds = a.published_at;
    const pub = typeof seconds === "number" && seconds > 1_000_000_000 && seconds < 4_000_000_000 ? new Date(seconds * 1000).toISOString() : null;
    const minSal = typeof a.min_salary === "number" ? a.min_salary : null;
    const maxSal = typeof a.max_salary === "number" ? a.max_salary : null;
    const salary = formatSalary(minSal, maxSal, string(a.salary_currency) ?? "USD");
    return [make(url, at, {
      title, kind: "job", category: "ai", organization: string(company.name),
      location: countries.join(", ") || null, modality: string(a.remote_modality) === "hybrid" ? "Híbrido" : a.remote === true ? "Remoto" : null,
      verification: "confirmed", actionUrl: url, publishedAt: pub, salary,
      externalId: string(job.id) ? "getonbrd:" + string(job.id) : null,
      evidence: [{ url, title: "Get on Board", role: "official", checkedAt: at }],
    })];
  });
}

const accorBase = "https://api.smartrecruiters.com/v1/companies/accor/postings";
export const accorSearch = accorBase + "?country=br&limit=100";
const stripAccents = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const brazilCoastalCityPattern = /\b(?:guaruja|santos|praia grande|bertioga|sao sebastiao|ilhabela|ubatuba|caraguatatuba|itanhaem|peruibe|rio de janeiro|buzios|paraty|angra dos reis|cabo frio|arraial do cabo|florianopolis|balneario camboriu|itajai|bombinhas|porto belo|fortaleza|salvador|recife|natal|maceio|vitoria|vila velha|porto seguro|joao pessoa|aracaju)\b/i;
const hospitalityRolePattern = /recep|hosped|anfitri|gar[çc]om|atendente|event|lazer|recrea|bar\b|bartender|concierge|camareir|cozinha|turis|temporad|a&b|mensageir|host/i;
export const seasonalPattern = /temporad|ver[aã]o|sazonal|hotel|pousada|hostel|recep[çc]|gar[çc]om|turis|guaruj[aá]|santos|praia grande/i;

export function accorPostingLinks(payload: string) {
  const data = record(JSON.parse(payload));
  if (!Array.isArray(data.content)) throw new Error("No hay listado de Accor.");
  return data.content.flatMap((item: unknown) => {
    const row = record(item);
    const id = string(row.id);
    if (!id || !/^\d{9,20}$/.test(id)) return [];
    const city = string(record(row.location).city);
    if (city && !brazilCoastalCityPattern.test(stripAccents(city))) return [];
    const name = string(row.name);
    if (name && !hospitalityRolePattern.test(stripAccents(name))) return [];
    return [accorBase + "/" + id];
  }).slice(0, 35);
}
export function parseAccorPosting(payload: string, at: string): Observation[] {
  const data = record(JSON.parse(payload));
  const location = record(data.location);
  const title = string(data.name);
  const jobUrl = absolute(string(data.postingUrl), accorBase);
  const actionUrl = absolute(string(data.applyUrl), accorBase);
  if (!title || String(location.country).toLowerCase() !== "br" || !jobUrl
    || new URL(jobUrl).hostname !== "jobs.smartrecruiters.com" || !/^\/accor\//i.test(new URL(jobUrl).pathname)) return [];
  const kind = string(record(data.typeOfEmployment).id);
  const contract = string(record(data.typeOfEmployment).label);
  const accorCity = string(location.city);
  const accorRegion = string(location.region);
  const accorLoc = [accorCity];
  if (accorRegion && accorRegion.toLowerCase() !== (accorCity ?? "").toLowerCase()) accorLoc.push(accorRegion);
  accorLoc.push("Brasil");
  return [make(jobUrl, at, {
    title, organization: string(record(data.company).name) ?? "Accor", category: "seasonal", kind: "job",
    location: accorLoc.filter(Boolean).join(", "),
    modality: location.remote === true ? "Remoto" : location.hybrid === true ? "Híbrido" : "Presencial",
    summary: kind === "permanent" ? "Vacante de hotelería de jornada completa. El aviso no la presenta como trabajo de temporada." : null,
    eligibilityNotes: contract ? "Tipo de contrato indicado por el empleador: " + contract + "." : null,
    verification: data.active === true || String(data.active).toLowerCase() === "true" ? "confirmed" : "pending",
    publishedAt: timestamp(string(data.releasedDate)),
    actionUrl: actionUrl && new URL(actionUrl).hostname === "jobs.smartrecruiters.com" ? actionUrl : jobUrl,
    externalId: string(data.id) ? "accor:" + string(data.id) : null,
    evidence: [{ url: jobUrl, title: "Accor · Vacante oficial", role: "official", checkedAt: at }],
  })];
}

export function parseDevpostHackathons(payload: string, at: string): Observation[] {
  const json = record(JSON.parse(payload));
  if (!Array.isArray(json.hackathons)) throw new Error("La respuesta de Devpost no contiene hackatones.");
  return json.hackathons.flatMap((raw: unknown) => {
    const item = record(raw);
    if (item.invite_only === true) return [];
    const openState = string(item.open_state);
    if (openState === "ended") return [];
    const title = string(item.title);
    const url = absolute(string(item.url), "https://devpost.com/");
    if (!title || !url || !new URL(url).hostname.endsWith(".devpost.com")) return [];
    const slug = new URL(url).hostname.replace(/\.devpost\.com$/, "");
    const rulesUrl = new URL("/rules", url).href;
    const loc = string(record(item.displayed_location).location);
    const isOnline = /online/i.test(loc ?? "");
    const org = string(item.organization_name);
    const themes = array(item.themes).map(t => string(record(t).name)).filter(Boolean).slice(0, 4);
    const dates = string(item.submission_period_dates);
    const summaryParts = [
      themes.length ? "Temas: " + themes.join(", ") + "." : null,
      dates ? "Periodo indicado en Devpost: " + dates + "." : null,
      "Falta verificar plazo exacto y restricciones de residencia en las bases oficiales.",
    ].filter(Boolean);
    const upcoming = openState === "upcoming";
    return [make(url, at, {
      category: "hackathon", kind: "event", title,
      organization: org ? org + " · Devpost" : "Devpost",
      location: isOnline ? "En línea" : loc,
      modality: isOnline ? "Remoto" : null,
      summary: summaryParts.join(" "),
      verification: upcoming ? "announced" : "pending",
      needsReview: true,
      deadlineText: dates,
      actionUrl: upcoming ? null : url,
      externalId: slug === "twilio" ? "devpost:twilio-voice-ai-2026" : "devpost:" + slug,
      followups: [rulesUrl],
      evidence: [{ url, title: title + " · Devpost", role: "context", checkedAt: at }],
    })];
  });
}

const startupSignalPattern = /\b(?:raises?|raised|funding|seed|pre-seed|series [a-d]|unicorn|acquires?|acquired|cohort|accelerator|grant|award|capta|captou|aporte|rodada|levanta|levantou|investimento|aquisi[çc][ãa]o|aquisi[çc][õo]es|pr[êe]mio|vencedor|acelera[çc][ãa]o|s[ée]rie [a-d]|agentes? de ia|laborat[óo]rio de ia)\b/i;
const nonSignalTitlePattern = /^(?:5 minutos com|opini[ãa]o|artigo|entrevista|podcast)\b/i;

function rssDate(value: string | null) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function startupLocation(text: string) {
  const hasBr = /\b(?:brazil|brasil|brazilian|brasileir[ao]|s[ãa]o paulo|rio de janeiro)\b/i.test(text);
  const hasCl = /\b(?:chile|chilean|chilen[ao]|santiago)\b/i.test(text);
  if (hasCl && hasBr) return "Chile, Brasil";
  if (hasCl) return "Chile";
  if (hasBr) return "Brasil";
  return null;
}

function startupNameFromTitle(title: string) {
  const match = title.match(/^([A-Za-z0-9][\w.& -]{1,36}?)\s+(?:raises|raised|acquires|acquired|secures|closes|launches|faz|capta|captou|levanta|levantou|recebe|recebeu|anuncia|lan[çc]a)\b/);
  return match ? collapse(match[1]) : null;
}

export function parseStartupFeed(payload: string, feedUrl: string, at: string): Observation[] {
  const tree = parseXml(payload);
  const feedHost = new URL(publicUrl(feedUrl)).hostname.replace(/^www\./, "");
  return elements(tree, "item").slice(0, 40).flatMap(item => {
    const firstText = (tag: string) => {
      const node = elements(item, tag)[0];
      return node ? collapse(plain(node)) : null;
    };
    const title = firstText("title");
    const link = absolute(firstText("link"), feedUrl);
    if (!title || !link || nonSignalTitlePattern.test(title)) return [];
    const cats = elements(item, "category").map(c => collapse(plain(c))).filter(Boolean);
    const rawDesc = firstText("description");
    const desc = rawDesc
      ? visibleText(rawDesc).replace(/\b(?:The post|O post)\b[\s\S]*$/i, "").trim().slice(0, 420) || null
      : null;
    const signalSource = [title, cats.join(" ")].join(" ");
    if (!startupSignalPattern.test(signalSource)) return [];
    const corpus = [title, desc ?? "", cats.join(" ")].join(" ");
    const guid = firstText("guid");
    const postId = guid?.match(/[?&]p=(\d+)/)?.[1];
    const externalId = "rss:" + feedHost + ":" + (postId ?? urlIdentityOf(link));
    return [make(link, at, {
      category: "startup", kind: "signal", title,
      organization: startupNameFromTitle(title),
      location: startupLocation(corpus),
      summary: desc,
      verification: "signal",
      needsReview: true,
      publishedAt: rssDate(firstText("pubDate")),
      actionUrl: null,
      externalId,
      evidence: [{ url: link, title, role: "context", checkedAt: at }],
    })];
  });
}

export function chileTrabajosLinks(html: string, base: string, limit = 30) {
  return linksOnPage(
    html,
    base,
    target => target.hostname.replace(/^www\./, "") === "chiletrabajos.cl" && /^\/trabajo\/.*(?:psicolog|psicosocial|terapeut|seleccion|organizacional|pie-|prm-|aft-|ppf-).*-\d+$/i.test(target.pathname),
    limit,
  );
}

export function parseMlhEvents(html: string, baseUrl: string, at: string): Observation[] {
  const tree = parseHtml(html);
  const nowMs = Date.parse(at);
  const cards = elements(tree, "div").filter(el => /schema\.org\/Event$/i.test(el.attribs.itemtype ?? ""));
  const out: Observation[] = [];
  for (const card of cards) {
    const metas = elements(card, "meta");
    const prop = (name: string) => {
      const node = metas.find(m => (m.attribs.itemprop ?? "").toLowerCase() === name.toLowerCase());
      return node?.attribs.content ? collapse(node.attribs.content) : null;
    };
    const eventUrl = absolute(prop("url"), baseUrl);
    if (!eventUrl) continue;
    const mode = prop("eventAttendanceMode") ?? "";
    const isOnline = /OnlineEventAttendanceMode/i.test(mode);
    const isHybrid = /MixedEventAttendanceMode/i.test(mode);
    const country = (prop("addressCountry") ?? "").toUpperCase();
    const inTargetRegion = country === "CL" || country === "BR";
    if (!isOnline && !isHybrid && !inTargetRegion) continue;
    const endDate = timestamp(prop("endDate"));
    if (endDate && Number.isFinite(nowMs) && Date.parse(endDate) <= nowMs) continue;
    const startDate = timestamp(prop("startDate"));
    const titleNode = elements(card, "h3")[0] ?? elements(card, "h4")[0] ?? elements(card, "a")[0];
    const title = prop("name") ?? (titleNode ? collapse(plain(titleNode)) : null);
    if (!title) continue;
    const locality = [prop("addressLocality"), prop("addressRegion"), country || null].filter(Boolean).join(", ");
    const location = isOnline ? "En línea" : locality || null;
    const modality = isOnline ? "Remoto" : isHybrid ? "Híbrido" : "Presencial";
    out.push(make(eventUrl, at, {
      category: "hackathon", kind: "event", title,
      organization: "Major League Hacking (MLH)",
      location, modality,
      summary: "Listado oficial en MLH. Falta comprobar requisitos de elegibilidad y cierre de inscripción en el sitio del organizador.",
      verification: "pending", needsReview: true,
      closesAt: endDate,
      deadlineText: startDate && endDate ? startDate.slice(0, 10) + " → " + endDate.slice(0, 10) : null,
      actionUrl: eventUrl,
      externalId: "mlh:" + new URL(eventUrl).hostname.replace(/^www\./, "") + urlIdentityOf(eventUrl),
      followups: [eventUrl],
      evidence: [{ url: baseUrl, title: "MLH · " + title, role: "context", checkedAt: at }],
    }));
  }
  return out;
}

const vagasSeasonalHint = /hotel|pousada|resort|turism|temporad|tempor[áa]ri|recepcionist|gar[cç]om|camareir|barman|bartender|cozinheir|governan[çc]a|hospedagem|restaurante|cafeteria|eventos/i;

export const vagasPages = [
  "https://www.vagas.com.br/vagas-de-hotelaria",
  "https://www.vagas.com.br/vagas-de-recepcionista-de-hotel",
  "https://www.vagas.com.br/vagas-de-garcom",
  "https://www.vagas.com.br/vagas-de-temporada",
];

export function vagasLinks(html: string, base: string, limit = 25) {
  return linksOnPage(
    html,
    base,
    target => target.hostname.replace(/^www\./, "") === "vagas.com.br" && /^\/vagas\/v\d+\//i.test(target.pathname),
    limit,
  );
}

function vagasCardDate(raw: string | null, at: string): string | null {
  if (!raw) return null;
  const ddmmyyyy = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  const baseMs = Date.parse(at);
  if (!Number.isFinite(baseMs)) return null;
  if (/hoje/i.test(raw)) return new Date(baseMs).toISOString().slice(0, 10);
  if (/ontem/i.test(raw)) return new Date(baseMs - 86_400_000).toISOString().slice(0, 10);
  const days = raw.match(/h[áa]\s+(\d+)\s+dia/i);
  if (days) return new Date(baseMs - Number(days[1]) * 86_400_000).toISOString().slice(0, 10);
  return null;
}

export function parseVagasListing(html: string, baseUrl: string, at: string): Observation[] {
  const tree = parseHtml(html);
  const cards = elements(tree, "li").filter(li => /\bvaga\b/i.test(li.attribs.class ?? ""));
  const out: Observation[] = [];
  const seen = new Set<string>();
  const isHospitalityUrl = /hotel|garcom|recepcionista/i.test(baseUrl);
  for (const card of cards) {
    const linkEl = elements(card, "a").find(a => /\/vagas\/v\d+/i.test(a.attribs.href ?? ""));
    const jobUrl = absolute(linkEl?.attribs.href ?? null, baseUrl);
    if (!linkEl || !jobUrl || seen.has(jobUrl)) continue;
    const vagasId = jobUrl.match(/\/vagas\/(v\d+)/i)?.[1];
    if (!vagasId) continue;
    const title = collapse(plain(linkEl));
    if (!title) continue;
    const spans = elements(card, "span");
    const spanText = (cls: string) => {
      const node = spans.find(s => (s.attribs.class ?? "").split(/\s+/).includes(cls));
      return node ? collapse(plain(node)) || null : null;
    };
    const org = spanText("emprVaga");
    const descNode = elements(card, "div").find(d => (d.attribs.class ?? "").split(/\s+/).includes("detalhes")) ?? elements(card, "p")[0];
    const descRaw = descNode ? collapse(plain(descNode)).replace(/^Descri[çc][ãa]o\s*:\s*/i, "").trim() : "";
    const summary = descRaw ? descRaw.slice(0, 400) : null;
    if (!isHospitalityUrl && !vagasSeasonalHint.test(`${title} ${summary ?? ""} ${org ?? ""}`)) continue;
    seen.add(jobUrl);
    const footerEl = elements(card, "footer")[0];
    const footer = footerEl ? collapse(plain(footerEl)) : "";
    const cityUf = footer.match(/^([^/\n]+?)\s*\/\s*([A-Z]{2})\b/);
    const location = cityUf ? `${cityUf[1].trim()}, ${cityUf[2]}, Brasil` : "Brasil";
    const modality = /home\s*office|100%\s*remoto/i.test(`${title} ${footer}`) ? "Remoto" : null;
    const publishedAt = vagasCardDate(spanText("data-publicacao"), at);
    const salary = extractSalaryFromNode({}, summary, true);
    out.push(make(jobUrl, at, {
      title,
      kind: "job",
      category: "seasonal",
      organization: org,
      location,
      modality,
      summary,
      publishedAt,
      verification: "confirmed",
      actionUrl: jobUrl,
      externalId: "vagas:" + vagasId,
      salary,
      evidence: [{ url: baseUrl, title: "Vagas.com.br · " + title, role: "official", checkedAt: at }],
    }));
  }
  return out;
}

function parseMoney(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;
  let cleaned = value.replace(/[^\d.,]/g, "").replace(/[.,]+$/, "").trim();
  if (!cleaned) return null;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(cleaned)) cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  else if (/,\d{1,2}$/.test(cleaned)) cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  else cleaned = cleaned.replace(/,/g, "");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function extractSalaryFromNode(
  node: Record<string, unknown>,
  desc: string | null,
  isBrazil: boolean,
  rates: { BRL: number; CLP: number } = defaultFxRates,
): string | null {
  const base = record(node.baseSalary);
  const valObj = record(base.value);
  const unit = (string(valObj.unitText) ?? string(base.unitText) ?? "").toUpperCase();
  const cur = string(base.currency) ?? string(valObj.currency);
  if (cur && !/HOUR|DAY/.test(unit)) {
    const scale = unit === "YEAR" ? 1 / 12 : 1;
    const min = parseMoney(valObj.minValue ?? base.minValue ?? valObj.value ?? base.value);
    const max = parseMoney(valObj.maxValue ?? base.maxValue);
    const formatted = formatSalary(min ? min * scale : null, max ? max * scale : null, cur, rates);
    if (formatted) return formatted;
  }
  if (!desc) return null;
  const brSalary = desc.match(/(?:Sal[aá]rio|Remunera[çc][ãa]o)(?:\s+(?:fixo|bruto|mensal|base|m[ée]dio))?\s*:?\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)(?:\s*(?:a|at[ée]|-|–)\s*(?:R\$\s*)?([\d.,]+))?/i)
    ?? desc.match(/R\$\s*([\d.,]+)(?:\s*(?:a|at[ée]|-|–)\s*(?:R\$\s*)?([\d.,]+))?/i);
  if (brSalary && (isBrazil || /R\$|Sal[aá]rio|Remunera[çc][ãa]o/i.test(brSalary[0]))) {
    const min = parseMoney(brSalary[1]);
    const max = parseMoney(brSalary[2]);
    if (min && min >= 400 && min <= 200_000) return formatSalary(min, max, "BRL", rates);
  }
  const clSalary = desc.match(/(?:Sueldo|Renta|Remuneraci[oó]n|Salario|Honorarios)(?:\s+(?:brut[oa]|l[ií]quid[oa]|mensual|base|fij[oa]|estimad[oa]))?\s*:?\s*(?:de\s*)?\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:\s*(?:a|-|–)\s*\$?\s*(\d{1,3}(?:\.\d{3})+|\d+))?/i);
  if (clSalary) {
    const min = parseMoney(clSalary[1]);
    const max = parseMoney(clSalary[2]);
    if (min && min >= 100_000) return formatSalary(min, max, "CLP", rates);
  }
  return null;
}

const startupBlockedHosts = /(?:^|\.)(?:latamlist\.com|startups\.com\.br|linkedin\.com|twitter\.com|x\.com|instagram\.com|facebook\.com|youtube\.com|youtu\.be|tiktok\.com|crunchbase\.com|pitchbook\.com|medium\.com|substack\.com|whatsapp\.com|t\.me|telegram\.me|discord\.(?:gg|com)|github\.com|apple\.com|play\.google\.com|apps\.apple\.com|wordpress\.org|gravatar\.com|w3\.org|schema\.org|gmpg\.org|fonts\.googleapis\.com|fonts\.gstatic\.com|cloudflare\.com|google\.com|googletagmanager\.com|bit\.ly|linktr\.ee|techcrunch\.com|bloomberg\.com|reuters\.com|forbes\.com|forbes\.com\.br|exame\.com|valor\.globo\.com|infomoney\.com\.br|estadao\.com\.br|folha\.uol\.com\.br|wikipedia\.org)$/i;

export function extractStartupWebsite(articleHtml: string, articleUrl: string): string | null {
  const tree = parseHtml(articleHtml);
  let articleHost = "";
  try { articleHost = new URL(articleUrl).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
  const containers = elements(tree, "article");
  const mainContainers = containers.length ? containers : elements(tree, "main");
  const rootTree = mainContainers.length ? { ...tree, children: mainContainers } : tree;
  const candidates: Array<{ url: string; score: number }> = [];
  for (const a of elements(rootTree, "a")) {
    const href = absolute(a.attribs.href ?? null, articleUrl);
    if (!href) continue;
    let parsed: URL;
    try { parsed = new URL(href); } catch { continue; }
    if (!/^https?:$/.test(parsed.protocol)) continue;
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (!host || host === articleHost || startupBlockedHosts.test(host)) continue;
    if (/\.(?:jpg|jpeg|png|svg|webp|gif|pdf|css|js)$/i.test(parsed.pathname)) continue;
    if (/\/(?:share|sharer|intent\/tweet|wp-json|feed)\b/i.test(parsed.pathname)) continue;
    let score = 0;
    if (parsed.pathname === "/" || parsed.pathname === "") score += 4;
    else if (/^\/(?:en|pt|es|br|home)\/?$/i.test(parsed.pathname)) score += 3;
    else if (parsed.pathname.split("/").filter(Boolean).length <= 1) score += 1;
    const anchorText = collapse(plain(a)).toLowerCase();
    if (/site|website|p[áa]gina|web|platform|startup|acesse|visit/.test(anchorText) || anchorText.includes(host.split(".")[0] ?? "")) score += 2;
    candidates.push({ url: parsed.origin + "/", score });
  }
  candidates.sort((x, y) => y.score - x.score);
  return candidates[0]?.url ?? null;
}

export function extractMetaDescription(html: string): string | null {
  const tree = parseHtml(html);
  for (const meta of elements(tree, "meta")) {
    const key = (meta.attribs.name ?? meta.attribs.property ?? "").toLowerCase();
    if (key === "description" || key === "og:description" || key === "twitter:description") {
      const content = collapse(meta.attribs.content ?? "");
      if (content.length >= 20) return content.slice(0, 320);
    }
  }
  return null;
}

export function findStartupSubpages(html: string, baseUrl: string, limit = 2): string[] {
  let rootHost = "";
  try { rootHost = new URL(baseUrl).hostname.replace(/^www\./, "").toLowerCase(); } catch { return []; }
  return linksOnPage(
    html,
    baseUrl,
    target => {
      const host = target.hostname.replace(/^www\./, "").toLowerCase();
      return (host === rootHost || host.endsWith("." + rootHost))
        && /\/(?:contato|contact|careers|carreiras|trabalhe|vagas|jobs|sobre|about|quem-somos|imprensa|press)/i.test(target.pathname);
    },
    limit,
  );
}

const blockedEmailLocal = /^(?:noreply|no-reply|donotreply|do-not-reply|mailer-daemon|postmaster|bounce|notifications?|privac(?:y|idade)|dpo|lgpd|gdpr|legal|compliance|abuse|security|sec|webmaster|hostmaster|root|devnull|example|test|email|user|name|seuemail|seunome|nome)$/i;
const blockedEmailDomain = /(?:example\.com|example\.org|sentry\.io|wixpress\.com|wordpress\.com|latamlist\.com|startups\.com\.br|cloudflare\.com|w3\.org|schema\.org)$/i;

export function extractPublicEmail(html: string): string | null {
  const tree = parseHtml(html);
  const found: Array<{ email: string; score: number }> = [];
  const consider = (raw: string, baseScore: number) => {
    const email = raw.trim().toLowerCase().replace(/^mailto:/, "").split("?")[0]?.trim() ?? "";
    const parts = email.split("@");
    if (parts.length !== 2) return;
    const [local, domain] = parts;
    if (!local || !domain || !domain.includes(".")) return;
    if (/\.(?:png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(domain)) return;
    if (blockedEmailLocal.test(local) || blockedEmailDomain.test(domain)) return;
    let score = baseScore;
    if (/^(?:contato|contact|hola|oi|hello|hi|team|talento|talent|people|rh|hr|vagas|jobs|careers|carreiras|info|founders?|press|comercial)$/.test(local)) score += 3;
    found.push({ email, score });
  };
  for (const a of elements(tree, "a")) {
    const href = a.attribs.href ?? "";
    if (href.toLowerCase().startsWith("mailto:")) consider(href, 5);
  }
  const text = visibleText(html);
  for (const m of text.matchAll(/\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12})\b/gi)) {
    consider(m[1], 1);
  }
  found.sort((a, b) => b.score - a.score);
  return found[0]?.email ?? null;
}
