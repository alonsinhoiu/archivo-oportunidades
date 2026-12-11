# Guía de despliegue y validación en servicios reales

Este documento ordena los pasos para pasar de la verificación local a una rama de prueba real en **AWS Amplify Gen 3**, **Lambda + EventBridge**, **Meta Model API (Muse Spark 1.3)** y **Resend** (`/api/inbound`). Ningún paso publica recursos ni envía avisos sin tu autorización explícita.

## 0. Preflight local

Ejecuta antes y después de cargar variables de entorno:

```bash
npm run check:cloud
```

El comando valida `amplify.jsonc`, `migrations/20261211000000_archive.sql`, `infra/template.yaml` y muestra qué variables faltan sin imprimir secretos. Cuando las credenciales estén cargadas, puedes comprobar lectura real sin modificar datos con:

```bash
npm run check:cloud -- --live
```

## 1. Repositorio privado y rama de prueba en AWS Amplify Gen 3

`Oportunidades/` aún no está inicializado como repositorio Git (`.data/` y `.env*` ya están excluidos en `.gitignore`).

1. Inicializa Git solo dentro de `Oportunidades/` y crea un repositorio **privado** (por ejemplo con `gh repo create --private`, ya que `gh` está autenticado en esta máquina) con una rama de prueba (`staging` o `prueba-amplify`).
2. Autentica AWS CLI en tu terminal (por ejemplo `aws login` o `aws configure sso` / perfil de cuenta de prueba) y verifica con `aws sts get-caller-identity`.
3. Conecta la rama de prueba en **AWS Amplify Gen 3**. Amplify leerá `amplify.jsonc` y aplicará `migrations/20261211000000_archive.sql` sobre PostgreSQL.
4. Como `disableSignUp` es `true`, crea manualmente tu usuario propietario en la rama de prueba de Amplify (contraseña ≥ 12 caracteres) y anota su ID de Better Auth como `ARCHIVE_SCHEDULER_OWNER_ID`.
5. Verifica en la URL de prueba:
   - Inicio de sesión en `/acceso` y carga de la bandeja privada.
   - Creación de una invitación temporal (`/compartidas/<token>`) y comprobación de que una ficha no liberada, notas y borradores no aparecen.
   - Revocación de la invitación y rechazo inmediato del enlace revocado.

## 2. Worker programado (EventBridge + Lambda)

`infra/template.yaml` deja `ArchiveWorkerState=DISABLED` por defecto y el bundle `esbuild` de `infra/worker.ts` ya está validado localmente.

1. Instala AWS SAM CLI (`brew install aws-sam-cli`) si vas a desplegar desde esta máquina.
2. Compila y despliega en la misma región y cuenta de la rama de Amplify:

```bash
sam build -t infra/template.yaml
sam deploy --guided -t infra/template.yaml
```

Parámetros requeridos:
- `ArchiveBackendUrl`: `AMPLIFY_BACKEND_URL` de la rama de prueba.
- `ArchiveBranchArn`: ARN de la rama de Amplify (para el permiso `amplifygen3:Connect`).
- `ArchiveOwnerId`: `ARCHIVE_SCHEDULER_OWNER_ID`.
- `ArchiveWorkerState`: dejar en `DISABLED` hasta validar una invocación manual.
- `ArchiveMetaApiKey`: opcional (`META_MODEL_API_KEY`).

3. Ejecuta una invocación manual única de `ArchiveDiscovery` y verifica en la bandeja privada que se crearon/actualizaron fichas sin duplicados. Solo después cambia `ArchiveWorkerState` a `ENABLED`.

## 3. Meta Model API (Muse Spark 1.3) — opcional

Configura `META_MODEL_API_KEY` como variable secreta en la rama de Amplify (y en `ArchiveMetaApiKey` del worker si deseas búsqueda web amplia programada).

- Sin esta clave siguen funcionando todos los conectores públicos directos (Erebango, Hackathon SUS / Diasci, Get on Board, Accor, Devpost, LatamList, Startups.com.br) y las plantillas editables de borrador.
- Con esta clave se habilitan `jobs-web`, `signals-web`, la extracción de páginas no estructuradas y los borradores asistidos con Muse Spark 1.3 (`store: false`).
- Comprueba conectividad de solo lectura con `npm run check:cloud -- --live`.

## 4. Buzón de alertas reenviadas (Resend `/api/inbound`) — opcional

Configura en Amplify las 5 variables requeridas:
- `RESEND_API_KEY`
- `RESEND_WEBHOOK_SECRET`
- `ARCHIVE_INBOUND_ADDRESS` (buzón receptor dedicado)
- `ARCHIVE_INBOUND_ALLOWED_FROM` (tu remitente permitido con DMARC `pass`)
- `ARCHIVE_SCHEDULER_OWNER_ID`

Apunta el webhook `email.received` de Resend a `https://<tu-rama-amplify>/api/inbound`. Reenvía únicamente alertas de vacantes de LinkedIn; el endpoint valida la firma Svix, comprueba DMARC, guarda solo enlaces de vacantes de LinkedIn y deduplica reentregas.
