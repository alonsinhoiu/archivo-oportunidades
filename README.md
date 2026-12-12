# Archivo de Oportunidades

Aplicación para encontrar empleos, seguir startups y detectar hackatones. Se construye con [ECC](AGENTS.md) y el [diseño de Figma](https://www.figma.com/design/wyAsutxYDf4Ar31P7Ya7Vk?node-id=8-17).

## Abrir en local

Requiere Node.js 22.13 o superior. Usamos Node.js 24 para la verificación.

```bash
npm ci
npm run dev -- -p 4317
```

Abre http://127.0.0.1:4317. **Buscar ahora** consulta fuentes públicas en vivo. También puedes ejecutar `npm run discover` desde el mismo directorio. `npm run discover -- --due` solo revisa fuentes cuyo horario ya corresponde. El archivo SQLite local queda en `.data/archive.sqlite` y está excluido del control de versiones. El acceso local automático está restringido al host loopback.

Para servir la compilación local:

```bash
npm run build
ARCHIVE_LOCAL=1 npm run start -- -p 4317
```

Hay fuentes que funcionan sin credenciales: la convocatoria municipal de Erebango, los anuncios del Hackathon SUS, las vacantes de IA de Get on Board, la hotelería en Accor, el listado y bases de hackatones en Devpost y las señales de startups de LatamList y Startups.com.br. Si un sitio no permite leer las bases, la ficha queda como pendiente y conserva el enlace. Una vacante de hotelería a tiempo completo no se presenta como contrato temporal.

## Qué incluye

- Bandeja privada con filtros, fechas y fuentes, edición de estado y notas, seguimiento de señales, agenda e historial.
- Importación con un enlace. Guarda primero el enlace y luego verifica si corresponde a un aviso ya detectado. Un fallo no elimina la ficha.
- Perfil editable, lectura local de PDF con texto o texto UTF-8, y borradores en español y portugués. Leer un CV no guarda el archivo ni cambia el perfil hasta que se confirma.
- Publicación explícita de vacantes verificadas de Psicología y lista filtrable para colegas. La invitación es un enlace de lectura revocable y vence a los 30 días. Un enlace local solo abre en esta máquina. El proceso de búsqueda no puede publicar, postular ni enviar un correo.
- Amplify Gen 3 con esquema de PostgreSQL y almacenamiento privado, autenticación y plantilla de programación por cadencia. La compilación local usa una instancia SQLite aparte.

## Integraciones del entorno desplegado

- **Meta.** Configurar `META_MODEL_API_KEY` como secreto de la aplicación y del worker. Esa clave habilita búsquedas web adicionales y extracción de páginas no estructuradas. Los borradores que usan perfil llaman a Muse Spark 1.3 estándar. Sin clave siguen funcionando los conectores directos y las plantillas de correo.
- **Amplify.** `amplify.jsonc` y `migrations/` definen la rama, el registro cerrado y el esquema. Amplify provee `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. El servidor obtiene la identidad de la sesión de Amplify y firma las operaciones de almacenamiento con la identidad IAM de ejecución. Crear al propietario en la rama de prueba y verificar autenticación y aislamiento antes de publicar.
- **Programación.** `infra/template.yaml` prepara EventBridge y Lambda en la región y cuenta de la rama de Amplify. El rol requiere `amplifygen3:Connect` para esa rama. El tick ocurre cada 30 min y selecciona fuentes que ya deban revisarse según su propia cadencia. El estado del horario es `DISABLED` por defecto. El ID de Better Auth del propietario se configura como `ARCHIVE_SCHEDULER_OWNER_ID`. El código y las migraciones se han probado localmente; el despliegue y los permisos del rol todavía se deben validar en la cuenta real.
- **Alertas reenviadas.** Una configuración opcional de Resend recibe `email.received` en `/api/inbound`. Requiere `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `ARCHIVE_INBOUND_ADDRESS`, `ARCHIVE_INBOUND_ALLOWED_FROM` y el ID de cuenta anterior. El webhook valida la firma y el remitente configurado con DMARC, guarda solo enlaces de vacantes de LinkedIn y deduplica reentregas. El servicio externo sí recibe el correo reenviado; reenvía solo alertas. El buzón aún no se ha provisionado.
- **Cobertura de búsqueda.** Los conectores directos son deliberadamente acotados a fuentes comprobadas. En vacantes, el estado de apertura de fuentes sin cierre explícito depende de la última comprobación del listado. La verificación de invitaciones en un enlace público requiere despliegue. El proyecto no necesita ni usa la contraseña de LinkedIn.

[Guía de Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-backend.html) · [Worker Lambda](https://docs.aws.amazon.com/amplify/latest/userguide/backend-lambda-schedule.html) · [Búsqueda web de Meta](https://dev.meta.ai/docs/search-grounding) · [Webhooks de Resend](https://resend.com/docs/webhooks/verify-webhooks-requests)

## Estado operativo (verificado el 11 de diciembre de 2026)

La nube ya existe y está en uso. No hay que redescubrirla: basta con estos datos y comandos.

- **Producción:** https://archivo-oportunidades.amplify.app (entorno `production`, rama `production`).
- **Pruebas:** https://preview-xvpd--archivo-oportunidades.amplify.app (entorno `preview`, rama `source-upload`).
- App Gen 3 `archivo-oportunidades` en `us-east-2`, backend READY. La migración `20261211000000_archive` está aplicada en ambos entornos, sin pendientes. Cada rama tiene su propia base de datos.
- **Despliegue por subida, no por Git.** Las ramas de Amplify no tienen rama Git conectada: hacer push a GitHub no despliega. Se despliega desde esta carpeta con `aws amplifygen3 deploy` (preview por defecto) o `aws amplifygen3 deploy --env production`.
- **Worker programado activo.** Stack `archivo-oportunidades-worker-production` en estado ENABLED, con tick cada 30 min contra el backend de producción.
- **Variables en nube (solo nombres).** Configuradas en ambos entornos: `META_MODEL_API_KEY`, `ARCHIVE_SCHEDULER_OWNER_ID`, `ARCHIVE_INBOUND_ALLOWED_FROM`. Ausentes: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` y `ARCHIVE_INBOUND_ADDRESS`, por lo que el buzón de alertas reenviadas sigue pendiente. Los valores nunca van al repo; `var list` los muestra enmascarados.
- **Inspección de solo lectura:**
  - `aws amplifygen3 app list` y `aws amplifygen3 app get` (la API clásica `aws amplify list-apps` no muestra apps Gen 3).
  - `aws amplifygen3 deployment list` y `aws amplifygen3 migration list --env production`.
  - `aws amplifygen3 var list --env production` (nombres y estado, sin revelar secretos).
- La guía de [despliegue y validación](docs/despliegue-y-validacion.md) y la nota de [continuidad](docs/continuar.md) siguen valiendo para cambios futuros, salvo el supuesto de que aún no existe app en Amplify: ya existe.

## Verificar

```bash
npm run typecheck
npm run lint
npm test
npm run test:coverage
npm run build
npm run test:browser
```

Las pruebas de navegador usan Chrome local en el puerto 4318 y una base aislada. Las pruebas de PostgreSQL ejecutan la migración en PGlite con los roles del esquema modelados localmente. Las pruebas reproducen los [casos de aceptación](evals/casos-de-aceptacion.md). Consulte [continuidad de desarrollo](docs/continuar.md) para cambiar de herramienta sin rehacer el proyecto.

## Licencia

MIT. Ver [LICENSE](LICENSE).
