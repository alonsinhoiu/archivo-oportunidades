import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { inboundSettings } from "../lib/inbound";
import { metaKey, searchCited } from "../lib/meta";
import { getStore } from "../lib/storage";

const live = process.argv.includes("--live");
const present = (name: string) => Boolean(process.env[name]?.trim());

function checkLocalConfig() {
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const amplifyPath = resolve("amplify.jsonc");
  if (existsSync(amplifyPath)) {
    const parsed = JSON.parse(readFileSync(amplifyPath, "utf8")) as {
      backend?: { auth?: { emailAndPassword?: { disableSignUp?: boolean; minPasswordLength?: number } } };
    };
    const auth = parsed.backend?.auth?.emailAndPassword;
    const ok = auth?.disableSignUp === true && (auth?.minPasswordLength ?? 0) >= 12;
    checks.push({ name: "amplify.jsonc", ok, detail: ok ? "registro cerrado y contraseña >= 12" : "revisar disableSignUp y minPasswordLength" });
  } else {
    checks.push({ name: "amplify.jsonc", ok: false, detail: "archivo ausente" });
  }

  const sqlPath = resolve("migrations/20261211000000_archive.sql");
  if (existsSync(sqlPath)) {
    const sql = readFileSync(sqlPath, "utf8");
    const ok = ["archive_read", "archive_commit", "archive_guest"].every(fn => sql.includes(fn));
    checks.push({ name: "migrations SQL", ok, detail: ok ? "RPCs archive_read, archive_commit y archive_guest presentes" : "faltan RPCs requeridas" });
  } else {
    checks.push({ name: "migrations SQL", ok: false, detail: "archivo ausente" });
  }

  const templatePath = resolve("infra/template.yaml");
  if (existsSync(templatePath)) {
    const yaml = readFileSync(templatePath, "utf8");
    const ok = yaml.includes("Default: DISABLED") && yaml.includes("amplifygen3:Connect");
    checks.push({ name: "infra/template.yaml", ok, detail: ok ? "horario DISABLED por defecto y permiso amplifygen3:Connect" : "revisar estado por defecto o política IAM" });
  } else {
    checks.push({ name: "infra/template.yaml", ok: false, detail: "archivo ausente" });
  }
  return checks;
}

const report = {
  mode: live ? "preflight+live-readonly" : "preflight-only",
  localConfig: checkLocalConfig(),
  integrations: {
    amplify: {
      ready: present("AMPLIFY_BACKEND_URL") && present("AMPLIFY_BACKEND_PUBLISHABLE_KEY") && present("ARCHIVE_SCHEDULER_OWNER_ID"),
      vars: {
        AMPLIFY_BACKEND_URL: present("AMPLIFY_BACKEND_URL") ? "SET" : "MISSING",
        AMPLIFY_BACKEND_PUBLISHABLE_KEY: present("AMPLIFY_BACKEND_PUBLISHABLE_KEY") ? "SET" : "MISSING",
        ARCHIVE_SCHEDULER_OWNER_ID: present("ARCHIVE_SCHEDULER_OWNER_ID") ? "SET" : "MISSING",
      },
    },
    meta: {
      ready: Boolean(metaKey()),
      vars: {
        META_MODEL_API_KEY: present("META_MODEL_API_KEY") ? "SET" : "MISSING",
      },
    },
    resendInbound: {
      ready: Boolean(inboundSettings()),
      vars: {
        RESEND_API_KEY: present("RESEND_API_KEY") ? "SET" : "MISSING",
        RESEND_WEBHOOK_SECRET: present("RESEND_WEBHOOK_SECRET") ? "SET" : "MISSING",
        ARCHIVE_INBOUND_ADDRESS: present("ARCHIVE_INBOUND_ADDRESS") ? "SET" : "MISSING",
        ARCHIVE_INBOUND_ALLOWED_FROM: present("ARCHIVE_INBOUND_ALLOWED_FROM") ? "SET" : "MISSING",
        ARCHIVE_SCHEDULER_OWNER_ID: present("ARCHIVE_SCHEDULER_OWNER_ID") ? "SET" : "MISSING",
      },
    },
  },
  liveChecks: {} as Record<string, string>,
};

if (live) {
  if (present("AMPLIFY_BACKEND_URL") && present("ARCHIVE_SCHEDULER_OWNER_ID")) {
    try {
      const state = await getStore().get(process.env.ARCHIVE_SCHEDULER_OWNER_ID!);
      report.liveChecks.amplify = "VERIFIED (" + state.entries.length + " fichas en bandeja)";
    } catch (error) {
      report.liveChecks.amplify = "FAILED (" + (error instanceof Error ? error.message : "error desconocido") + ")";
      process.exitCode = 1;
    }
  } else {
    report.liveChecks.amplify = "SKIPPED (faltan AMPLIFY_BACKEND_URL o ARCHIVE_SCHEDULER_OWNER_ID)";
  }

  if (metaKey()) {
    try {
      const urls = await searchCited("Hackathon SUS Ministério da Saúde Brasil");
      report.liveChecks.meta = urls.length ? "VERIFIED (" + urls.length + " citas públicas)" : "WARN (respuesta sin citas)";
    } catch (error) {
      report.liveChecks.meta = "FAILED (" + (error instanceof Error ? error.message : "error desconocido") + ")";
      process.exitCode = 1;
    }
  } else {
    report.liveChecks.meta = "SKIPPED (falta META_MODEL_API_KEY)";
  }
}

if (report.localConfig.some(item => !item.ok)) process.exitCode = 1;
process.stdout.write(JSON.stringify(report, null, 2) + "\n");
