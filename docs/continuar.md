# Continuar en OpenCode o Antigravity

Abre la carpeta `Documentos/Postulación empleos y becas/Oportunidades` como proyecto. El código, la configuración de Amplify, el worker, las pruebas y la copia selectiva de ECC están en esa carpeta. `.data/` contiene la base local y no debe subirse a un repositorio. Para continuar con otra herramienta en la misma máquina basta con abrir esta carpeta.

## Mensaje para la otra herramienta

> Continúa Archivo de Oportunidades en la carpeta actual. Lee primero AGENTS.md, README.md, docs/diseno-del-descubrimiento.md y evals/casos-de-aceptacion.md. Aplica las habilidades de ECC fijadas en vendor/ecc antes de ampliar fuentes, persistencia o seguridad. La app Next.js ya funciona en local y tiene fuentes públicas, SQLite, migración para PostgreSQL en Amplify, Lambda programable y pruebas.
>
> Empieza ejecutando las verificaciones del README y conserva la bandeja editorial de Figma, los datos de SQLite y los resultados reproducibles. Implementa en cambios pequeños y añade una prueba de regresión a cada corrección. El siguiente hito es validar una rama de prueba de Amplify con una cuenta real, conectar Muse Spark y el buzón si están configurados, y ampliar el descubrimiento de empresas y eventos desde nuevas fuentes públicas. Usa los casos de Diasci, Hackathon SUS, Twilio y Erebango para comparar cada cambio. Guarda evidencia y deja explícitos los datos por confirmar.
>
> El modo nube no se ha probado en Amplify porque en la sesión de construcción no había credenciales de AWS. La Meta Model API y Resend tampoco estaban configurados. No extraigas credenciales de otra herramienta, no leas los currículums de la carpeta superior como fixtures y no publiques recursos o avisos sin autorización. Antes de entregar, separa la verificación local de las comprobaciones en servicios reales.

Una clave de Muse Spark configurada en OpenCode habilita a ese agente para trabajar sobre el código. La aplicación requiere su propia variable privada `META_MODEL_API_KEY` para ejecutar búsquedas o generar borradores con Meta.
