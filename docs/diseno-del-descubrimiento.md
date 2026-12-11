# Diseño del agente de descubrimiento

**Fecha:** 10 de diciembre de 2026  
**Estado:** propuesta de implementación. Prueba documental disponible en [casos de aceptación](../evals/casos-de-aceptacion.md).  
**Superficie:** [prototipo de Figma](https://www.figma.com/design/wyAsutxYDf4Ar31P7Ya7Vk?node-id=8-17).

## Qué debe entregar

Una oportunidad accionable incluye enlace oficial, organización, ubicación o modalidad, estado de vigencia y requisitos decisivos que la fuente permita comprobar. La ficha muestra por qué podría interesarle a Alonso y conserva la evidencia, la fecha de publicación y la fecha de detección como datos independientes. Solo se calcula antigüedad cuando hay una fecha de publicación verificable. El idioma del aviso y el idioma del trabajo son datos distintos. Un evento online también puede limitar quién participa por residencia.

Las señales se muestran en su propia vista con el siguiente paso que el agente va a intentar. El archivo debe conservar el origen de una oportunidad, aunque se haya descubierto siguiendo a una empresa durante varias semanas.

## Investigación que continúa entre ejecuciones

1. **Descubrir pistas.** Combinar búsquedas web en español y portugués, alertas autorizadas, noticias, cohortes de aceleradoras, premios, subvenciones, anuncios de fondos, páginas de equipos, bolsas especializadas y calendarios. Generar consultas a partir de los intereses guardados y de los nombres, alias, organizadores y entidades encontrados.
2. **Resolver identidad.** Registrar el proyecto mencionado y enlazarlo a una empresa solo con evidencia suficiente. Confirmar dominio oficial y relación con el premio, el evento o la ronda. Variaciones del nombre no son prueba de identidad. Si hay ambigüedad, mantener un candidato pendiente.
3. **Seguir la pista.** Buscar carreras, empleos y nuevas publicaciones del equipo. Para eventos, buscar bases o inscripción en la página del organizador, incluso si la pista vino de una edición anterior. Cada investigación guarda lo que ya consultó, las preguntas pendientes y cuándo debe reanudarse. Una pista nueva puede adelantar una comprobación. El límite inicial por pista es de tres pasos de expansión por ejecución, con presupuesto de llamadas y reevaluación posterior si queda evidencia útil.
4. **Verificar antes de clasificar.** Priorizar aviso, edital o bases del organizador. Una noticia puede ser fuente de descubrimiento. Si difiere de la fuente oficial, guardar la discrepancia y la fecha de comprobación. Contexto desconocido, enlaces inaccesibles y fechas incompletas quedan como pendientes. En LinkedIn, usar enlaces y alertas autorizadas, con preferencia por corroborar en la web del empleador.
5. **Consolidar y actualizar.** Una vacante puede tener varias fuentes, pero un solo registro principal. Usar primero identificadores del empleador o enlaces canónicos. Usar empresa, cargo y ubicación para detectar posibles coincidencias, sin fusionarlas cuando la sede o requisición no calza. Para eventos, distinguir las ediciones y fechas aunque se repita el título.

## Estados y frecuencia

| Entidad | Estados de producto | Cuándo volver a comprobar |
|---|---|---|
| Vacante | Pendiente de verificar, abierta, cerrada, archivada | Cada 30 min para fuentes prioritarias que lo admitan y cada 60 min para el resto de fuentes de empleo configuradas. Armar lotes por fuente y conservar un cursor o marca de última revisión cuando exista. |
| Señal de startup | Detectada, identidad pendiente, seguimiento, vinculada a una vacante | Descubrimiento amplio cada 12 h. Priorizar una comprobación al llegar una señal nueva y ajustar el ritmo al historial de cambios de la empresa. |
| Hackatón | Edición anunciada, inscripción incompatible con el perfil, inscripción abierta, cerrado, elegibilidad por confirmar | Descubrimiento amplio cada 12 h. Revalidar bases y horario antes de destacar cierres próximos. Guardar el huso de la fuente. |

Una fuente con error se marca como degradada y se reintenta con espera progresiva. Un error o una ejecución sin novedades no cambia por sí solo el estado de una vacante. Se aplica el intervalo que permita cada fuente. Una alerta de LinkedIn entra cuando llega al buzón, con independencia del ritmo de seguimiento de las demás fuentes.

## Componentes de la primera implementación

- **AWS Amplify Gen 3 y PostgreSQL** para la aplicación, inicio de sesión, expedientes y evidencia. Separar físicamente los registros que se comparten de las notas, borradores, contactos y perfil. El proceso programado escribe únicamente en la bandeja privada.
- **EventBridge Scheduler y Lambda** para iniciar búsquedas por lote. Una cola separa la detección rápida, la verificación y los reintentos, para que una fuente lenta no frene a las demás. Usar una clave idempotente por fuente, ventana y tarea. Registrar última ejecución exitosa, fuentes consultadas, resultados nuevos y errores.
- **Meta Model API** para expansión de consultas, extracción de campos y síntesis de fuentes. La aplicación controla el presupuesto, las transiciones, la deduplicación y las acciones. Usar el modo estándar para datos de perfil. Mantener la búsqueda web general como un proveedor intercambiable, con adaptadores directos para fuentes oficiales que admitan consulta.
- **Captura por enlace.** La app guarda la URL original, encola la misma verificación y actualiza la ficha. Si la URL ya existe, abre o complementa esa ficha. Cuando un enlace no permite confirmar datos, buscar una publicación oficial equivalente sin exigir que el usuario transcriba el aviso.
- **Entrega.** Mostrar resultados accionables y próximos cierres. Mostrar señales nuevas en seguimiento. Las notificaciones, cuando se implementen, se deduplican por resultado y cambio de estado.

En la base, la unidad de trabajo es una observación con fuente. La oportunidad agrupa observaciones y conserva el historial. Los objetos mínimos son `fuentes`, `ejecuciones`, `observaciones`, `empresas`, `eventos`, `vacantes`, `investigaciones` y `publicaciones_compartidas`. Al exponerlos al usuario, combinar solo los campos pertinentes en una ficha.

## Cómo sabremos que sirve

Evaluar con ejemplos reales fechados de Chile y Brasil. Medir cuántas fichas revisadas son realmente accionables, cuántos falsos avisos abiertos se descartaron, cuántos duplicados escaparon y cuánto tardó en aparecer una oferta con fecha de publicación conocida. Medir también qué fuentes aportan resultados únicos. La primera entrega debe recorrer captura de evidencia, deduplicación y salida a la bandeja con una fuente de cada familia. Los campos críticos y las reglas de privacidad se comprueban en [casos de aceptación](../evals/casos-de-aceptacion.md) antes de activar el horario.

[Amplify Gen 3](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-backend.html) · [Programar Lambda](https://docs.aws.amazon.com/lambda/latest/dg/with-eventbridge-scheduler.html) · [Búsqueda web de Meta](https://dev.meta.ai/docs/search-grounding) · [Alertas de LinkedIn](https://www.linkedin.com/help/linkedin/answer/a508396)
