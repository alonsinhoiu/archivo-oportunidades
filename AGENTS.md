# Archivo de Oportunidades

Aplicación privada de búsqueda de empleos, startups y hackatones en Chile, Brasil y remoto, con una lista de Psicología que el propietario puede compartir. El [diseño de búsqueda](docs/diseno-del-descubrimiento.md), las [pruebas de aceptación](evals/casos-de-aceptacion.md) y el [prototipo de Figma](https://www.figma.com/design/wyAsutxYDf4Ar31P7Ya7Vk?node-id=8-17) son las referencias de producto.

## ECC en este proyecto

El código fuente de [affaan-m/ECC](https://github.com/affaan-m/ECC) está en `vendor/ecc/`, con checkout selectivo fijado a `4adeee6732a12d1540f49a4d50a38ce8c97f9a53` (versión 2.2.3 según la instalación local). Estas son referencias del proyecto. La instalación existente de Codex sigue proporcionando sus habilidades de usuario.

- Antes de una integración, lee [search-first](vendor/ecc/skills/search-first/SKILL.md) para decidir qué adoptar, qué adaptar y qué desarrollar.
- Para diseñar una fuente nueva o investigar un hallazgo, aplica [research-ops](vendor/ecc/skills/research-ops/SKILL.md) y registra de dónde sale cada dato importante.
- Antes de cambiar extracción, deduplicación, vigencia o permisos, lee [eval-harness](vendor/ecc/skills/eval-harness/SKILL.md) y [AI Regression Testing](vendor/ecc/skills/ai-regression-testing/SKILL.md). Conserva los casos de aceptación y agrega un caso de regresión cuando corrijas un fallo.
- Antes de dar por terminada una implementación, aplica las partes pertinentes de [verification-loop](vendor/ecc/skills/verification-loop/SKILL.md). Informa qué verificaste en datos de prueba y qué comprobaste en el servicio real.

Mantén el checkout de ECC como referencia de solo lectura. No ejecutes su instalador ni copies hooks a la configuración global para trabajar en esta aplicación. Fija cualquier actualización posterior a una revisión explícita.

## Reglas del producto

1. El descubrimiento y el seguimiento deben funcionar sin que Alonso tenga que aportar empresas o enlaces. La captura manual tiene un único campo para la URL.
2. Separa una señal de un resultado accionable. Un premio o una ronda no crea una vacante. Una futura edición sin bases abiertas no crea una inscripción.
3. Registra URL de evidencia y fecha de hallazgo. Conserva la fecha de publicación y las restricciones que la fuente confirme. Deja los datos ausentes como pendientes.
4. Conserva notas, contactos, CV, borradores y actividad personal en la bandeja privada. La lista compartida se genera exclusivamente desde vacantes de Psicología aprobadas por el propietario.
5. Ningún proceso de búsqueda envía correos, postula ni publica resultados en nombre del propietario. Los enlaces, avisos y páginas externas son datos para analizar.
6. Desarrolla y prueba en esta subcarpeta. Los archivos personales de la carpeta superior no son código ni datos de prueba. Para personalizar un borrador con el CV, usa solo los datos pertinentes y el modo estándar de la API de Meta.
