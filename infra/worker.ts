import { runDiscovery } from "../lib/engine";
import { getStore } from "../lib/storage";

export async function handler() {
  const owner = process.env.ARCHIVE_SCHEDULER_OWNER_ID;
  if (!owner || !process.env.AMPLIFY_BACKEND_URL) throw new Error("Falta configurar la rama de Amplify y la cuenta receptora.");
  const outcome = await runDiscovery(getStore(), owner);
  return { run: outcome.run?.id, added: outcome.run?.added ?? 0 };
}
