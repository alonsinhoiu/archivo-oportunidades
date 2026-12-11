import { runDiscovery } from "../lib/engine";
import { getStore } from "../lib/storage";

const owner = process.env.ARCHIVE_SCHEDULER_OWNER_ID ?? "local-owner";
if (process.env.AMPLIFY_BACKEND_URL && owner === "local-owner") throw new Error("Configura el identificador de la cuenta que recibirá los hallazgos.");
const result = await runDiscovery(getStore(), owner, { force: !process.argv.includes("--due") });
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
if (result.run?.sources.every(source => source.status === "error")) process.exitCode = 1;
