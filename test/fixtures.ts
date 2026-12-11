import type { Observation } from "../lib/domain";
import { blankObservation } from "../lib/reconcile";
import { urls } from "../lib/sources";

export const checkedAt = "2026-12-10T19:00:00.000Z";
export const at = new Date(checkedAt);
export const publicJob = "https://municipio.example.org/jobs/psicologia-esf";
export const linkedJob = "https://cl.linkedin.com/jobs/view/psicologia-123456789";
export const job: Observation = {
  ...blankObservation(publicJob),
  title: "Psicología clínica · caso de prueba",
  organization: "Servicio de salud de prueba", kind: "job", category: "psychology",
  location: "Santiago, Chile", modality: "Presencial", verification: "confirmed",
  actionUrl: publicJob, closesAt: "2027-03-01T15:00:00.000Z", externalId: "municipio:esf1",
  requirements: ["Formación en Psicología"], contact: "interno@example.org", contactName: "Ana Prueba",
  summary: "Atención clínica. Consultas para Ana Prueba en interno@example.org.",
  evidence: [{ url: publicJob, role: "official", title: "Aviso oficial", checkedAt }],
};

export const municipalHTML = `<main><h1>Processo Seletivo – Psicólogo ESF/UBS</h1>
<p>Inscrições de 03/12/2026 até 11h30 de 11/12/2026. Requisito: Superior em Psicologia + CRP ativo.</p>
</main>`;
export const susHTML = `<main><p>1º lugar: Diasci PD&I desenvolveu Dionco.</p>
<p>O organizador confirmou uma próxima edição do Hackathon em 2027.</p></main>`;
export const twilioHTML = `<main><h1>Twilio Voice AI Hackathon</h1>
<p>Deadline: Jan 25, 2027 @ 5:00pm PST</p>
<p>Registration Period and Submission Period: December 1, 2026 (9:00 am Pacific Time) – January 25, 2027 (5:00 pm Pacific Time)</p>
<p>It is not open to several jurisdictions (including, but not limited to, Brazil, province of Quebec).</p></main>`;

export const devpostApiJSON = JSON.stringify({
  hackathons: [
    {
      id: 31572, title: "Codegeist 2026: Build with context.", open_state: "open", invite_only: false,
      url: "https://codegeist2026.devpost.com/", organization_name: "Atlassian",
      displayed_location: { location: "Online" }, submission_period_dates: "Oct 27 - Dec 22, 2026",
      themes: [{ name: "Machine Learning/AI" }],
    },
    {
      id: 31999, title: "Future LatAm AI Buildathon", open_state: "upcoming", invite_only: false,
      url: "https://futurelatam.devpost.com/", organization_name: "LatAm Builders",
      displayed_location: { location: "Online" }, submission_period_dates: "Feb 10 - Mar 15, 2027",
      themes: [{ name: "Machine Learning/AI" }],
    },
    {
      id: 31000, title: "Closed Event", open_state: "ended", invite_only: false,
      url: "https://closed.devpost.com/", organization_name: "Old Org",
    },
    {
      id: 31001, title: "Private Invite Only", open_state: "open", invite_only: true,
      url: "https://private.devpost.com/", organization_name: "Private Org",
    },
  ],
});

export const codegeistRulesHTML = `<main><h1>Codegeist 2026: Build with context.</h1>
<p>Submission Period: Tuesday, October 27, 2026 (9:00 am Pacific Time) – Tuesday, December 22, 2026 (12:00 pm Pacific Time).</p>
<p>The Hackathon is not open to residents of Brazil, Cuba, Iran.</p></main>`;

export const startupFeedXML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>LatamList</title>
  <item>
    <title>Suridata raises $525K in seed round</title>
    <link>https://latamlist.com/suridata-raises-525k-in-seed-round/</link>
    <pubDate>Mon, 07 Dec 2026 21:29:54 +0000</pubDate>
    <category><![CDATA[Startup Funding]]></category>
    <category><![CDATA[Brazil]]></category>
    <category><![CDATA[healthtech]]></category>
    <guid isPermaLink="false">https://latamlist.com/?p=18835</guid>
    <description><![CDATA[<p>Brazilian healthtech Suridata raised $525K in a seed round.</p><p>The post <a href="https://latamlist.com/suridata-raises-525k-in-seed-round/">Suridata</a> appeared first on LatamList.</p>]]></description>
  </item>
  <item>
    <title>5 Minutos com: Paulo Costa, CEO do Cubo Itaú</title>
    <link>https://latamlist.com/5-minutos-com-paulo-costa/</link>
    <pubDate>Fri, 11 Dec 2026 11:00:00 +0000</pubDate>
    <category><![CDATA[Entrevista]]></category>
    <guid isPermaLink="false">https://latamlist.com/?p=344749</guid>
    <description><![CDATA[<p>Entrevista sobre inovação.</p>]]></description>
  </item>
  <item>
    <title>Company Brain: Memória antes de Inteligência revela por que a IA precisa conhecer o negócio</title>
    <link>https://latamlist.com/company-brain-editorial/</link>
    <pubDate>Thu, 10 Dec 2026 13:07:38 +0000</pubDate>
    <category><![CDATA[Inovação]]></category>
    <guid isPermaLink="false">https://latamlist.com/?p=344700</guid>
    <description><![CDATA[<p>Artigo de opinião sobre agentes de IA nas empresas.</p>]]></description>
  </item>
  <item>
    <title>trii raises $9M Series A to expand across Chile</title>
    <link>https://latamlist.com/trii-raises-9m/</link>
    <pubDate>Tue, 08 Dec 2026 15:00:00 +0000</pubDate>
    <category><![CDATA[Chile]]></category>
    <guid isPermaLink="false">https://latamlist.com/?p=18840</guid>
    <description><![CDATA[<p>Startup trii closed a Series A round expanding to Santiago.</p>]]></description>
  </item>
</channel></rss>`;

export const mlhEventsHTML = `<main>
  <div itemtype="https://schema.org/Event">
    <meta itemprop="url" content="https://hackcanada.org"/>
    <meta itemprop="eventAttendanceMode" content="https://schema.org/OfflineEventAttendanceMode"/>
    <meta itemprop="startDate" content="2027-01-08T22:00:00Z"/>
    <meta itemprop="endDate" content="2027-01-10T22:00:00Z"/>
    <meta itemprop="addressCountry" content="CA"/>
    <h3>Hack Canada 2027</h3>
  </div>
  <div itemtype="https://schema.org/Event">
    <meta itemprop="url" content="https://global-ai-hack.example.org"/>
    <meta itemprop="eventAttendanceMode" content="https://schema.org/OnlineEventAttendanceMode"/>
    <meta itemprop="startDate" content="2027-01-15T14:00:00Z"/>
    <meta itemprop="endDate" content="2027-01-17T22:00:00Z"/>
    <h3>Global AI Online Hack</h3>
  </div>
  <div itemtype="https://schema.org/Event">
    <meta itemprop="url" content="https://santiago-hack.example.cl"/>
    <meta itemprop="eventAttendanceMode" content="https://schema.org/OfflineEventAttendanceMode"/>
    <meta itemprop="startDate" content="2027-02-01T12:00:00Z"/>
    <meta itemprop="endDate" content="2027-02-02T20:00:00Z"/>
    <meta itemprop="addressLocality" content="Santiago"/>
    <meta itemprop="addressCountry" content="CL"/>
    <h3>Santiago Builders Hack</h3>
  </div>
  <div itemtype="https://schema.org/Event">
    <meta itemprop="url" content="https://old-online.example.org"/>
    <meta itemprop="eventAttendanceMode" content="https://schema.org/OnlineEventAttendanceMode"/>
    <meta itemprop="startDate" content="2026-11-01T12:00:00Z"/>
    <meta itemprop="endDate" content="2026-11-03T20:00:00Z"/>
    <h3>Past Online Hack</h3>
  </div>
</main>`;

export const chileTrabajosListHTML = `<main>
  <a href="https://www.chiletrabajos.cl/trabajo/psicologo-a-aft-pf-tal-tal-3945686">Psicólogo AFT-PF</a>
  <a href="https://www.chiletrabajos.cl/trabajo/educador-trato-directo-3870040">Educador</a>
</main>`;

export const chileTrabajosDetailHTML = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "JobPosting",
  title: "PSICÓLOGO(A) AFT-PF TAL-TAL",
  datePosted: "2026-12-10 17:38:51",
  hiringOrganization: { "@type": "Organization", name: "Corporación Prodel" },
  jobLocation: { "@type": "Place", address: { addressLocality: "Antofagasta", addressRegion: "AN", addressCountry: "CL" } },
  description: "Atención psicosocial en programa AFT-PF.",
})}</script>`;

export async function fixturePage(url: string) {
  if (url.includes("erebango.rs.gov.br") && !url.includes("?")) return { url: urls.erebango, text: municipalHTML };
  if (url === urls.sus) return { url, text: susHTML };
  if (url === urls.diasci) return { url, text: "<title>Diasci</title><body>Produto Dionco</body>" };
  if (url === urls.twilio) return { url, text: twilioHTML };
  if (url === publicJob) return { url, text: "<main>Ejemplo de revisión del sitio oficial</main>" };
  throw new Error("Fuente ausente en fixture");
}
