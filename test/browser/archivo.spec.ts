import { test, expect } from "@playwright/test";
import { LocalStore } from "../../lib/storage";
import { reconcile } from "../../lib/reconcile";
import { job, linkedJob } from "../fixtures";

test("abandona datos privados al liberar para un invitado y permite revocar desde Archivo", async ({ page, browser }) => {
  const store = new LocalStore(process.env.ARCHIVE_E2E_PATH!);
  const now = new Date();
  await store.update("local-owner", state => reconcile(state, {
    ...job, closesAt: new Date(+now + 2 * 86_400_000).toISOString(),
    evidence: job.evidence.map(item => ({ ...item, checkedAt: now.toISOString() })),
  }, now.toISOString()));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Oportunidades", exact: true })).toBeVisible();
  await page.getByRole("button", { name: job.title }).click();
  const detail = page.getByRole("complementary", { name: "Ficha privada" });
  await expect(detail.getByText("Ana Prueba · interno@example.org", { exact: true })).toBeVisible();
  await detail.getByLabel("Nota privada").fill("Una nota solo para el propietario");
  await detail.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toHaveText("Cambios guardados.");
  await detail.getByRole("button", { name: "Preparar borrador" }).click();
  await expect(detail.getByLabel("Borrador privado")).toHaveValue(/Soy Alonso/);
  await detail.getByRole("button", { name: "Liberar vacante" }).click();
  await detail.getByRole("button", { name: "Confirmar publicación" }).click();
  await expect(page.getByRole("status")).toHaveText("Vacante liberada para tus colegas.");
  await page.getByRole("button", { name: "Lista compartida" }).click();
  await page.getByLabel("Correo de la persona").fill("colega@ejemplo.cl");
  await page.getByRole("button", { name: "Crear invitación" }).click();
  const invite = page.getByLabel("Enlace de invitación");
  await expect(invite).toHaveValue(/\/compartidas\//);
  const address = await invite.inputValue();

  const guest = await browser.newPage();
  await guest.goto(address);
  await expect(guest.getByRole("link", { name: job.title })).toBeVisible();
  await expect(guest.getByText(/interno@example|Una nota solo|Ana Prueba|Soy Alonso/)).toHaveCount(0);
  await guest.getByRole("link", { name: job.title }).click();
  await expect(guest.getByRole("heading", { name: job.title })).toBeVisible();
  await expect(guest.getByText(/interno@example|Una nota solo|Ana Prueba|Soy Alonso/)).toHaveCount(0);
  await expect(guest.getByRole("link", { name: "Abrir aviso original" })).toHaveAttribute("href", job.actionUrl!);
  await guest.getByRole("link", { name: "Volver a la lista" }).click();
  await expect(guest.getByRole("heading", { name: "Vacantes de Psicología" })).toBeVisible();
  await page.getByRole("button", { name: "Revocar" }).click();
  await expect(page.getByRole("status")).toHaveText("Acceso revocado.");
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Enlace no disponible" })).toBeVisible();
  await guest.close();
});

test("en teléfono, un único enlace entra como pendiente y resiste recargar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Añadir enlace" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveCount(1);
  await dialog.getByLabel("Enlace", { exact: true }).fill(linkedJob);
  await dialog.getByRole("button", { name: "Importar enlace" }).click();
  const detail = page.getByRole("complementary", { name: "Ficha privada" });
  await expect(detail.getByRole("heading", { name: "Oportunidad por verificar" })).toBeVisible();
  await expect(detail.getByRole("link", { name: "Enlace añadido" })).toHaveAttribute("href", linkedJob);
  await page.reload();
  await expect(page.getByRole("button", { name: "Oportunidad por verificar" })).toBeVisible();
  await expect.poll(() => page.locator("body").evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(390);
});

test("rechaza escritura con origen ajeno aunque se alcance el servidor local", async ({ request }) => {
  const response = await request.post("/api/archive", {
    headers: { Origin: "https://example.org" }, data: { type: "invite" },
  });
  expect(response.status()).toBe(403);
});

test("el CV de prueba se puede revisar sin guardarlo automáticamente", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Alonso · Perfil" }).click();
  const cv = page.getByLabel("Leer currículum");
  await cv.setInputFiles({ name: "cv-prueba.txt", mimeType: "text/plain", buffer: Buffer.from("Texto privado de experiencia para revisar") });
  const experience = page.getByLabel("Experiencia que quieres incluir en borradores");
  await expect(experience).toHaveValue("Texto privado de experiencia para revisar");
  await page.reload();
  await page.getByRole("button", { name: "Alonso · Perfil" }).click();
  await expect(experience).toHaveValue("");
});
