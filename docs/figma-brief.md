# Brief Figma — Oportunidades rumbo al hackathon

Sistema actual a reutilizar: tipografías Geist + Baskervilla, tags de estado
(Abierta, Por verificar, Edición anunciada, Cerrada, Señal en seguimiento),
paneles, avisos (notice/warning), ledger de historial, tabla de 4 columnas
(Oportunidad, Ubicación, Idioma, Estado), sidebar con contadores.

## 1. Agenda (construida, reflejar en Figma)

- Dos secciones: "Cierran en los próximos 7 días" y "Otros cierres confirmados".
- Cada fila con etiqueta de cuenta regresiva: "Cierra hoy", "Cierra mañana",
  "Cierra en N días".
- Estado vacío: "Sin cierres confirmados por ahora".

## 2. Historial (construido)

- Nueva entrada "Cerrada" cuando una ficha pasa de abierta a cerrada.
  Aparece una sola vez por ficha aunque se reprocese.

## 3. Fuentes (ajustar)

- Cada fuente muestra: cadencia ("Cada 30 min" / "Cada 12 h"), última
  verificación con fecha y hora, estado (Disponible / Reintento pendiente /
  Por conectar).
- Fuente degradada: aviso visible de reintento con espera progresiva.
- Alertas de LinkedIn: estado del buzón (conectado con dirección, o
  "Buzón por conectar").

## 4. Métricas (pantalla nueva, vista "Métricas" en el sidebar)

- Tarjetas por fuente: aportes únicos, falsos abiertos descartados,
  duplicados evitados, latencia de detección.
- Tabla de últimas 10 corridas: fecha, fuentes consultadas, nuevas,
  actualizadas.
- Contador de cierres próximos (7 días) y cerradas del mes.

## 5. Ficha privada (agregar sección "Auditoría")

- Fuente oficial con enlace, fecha de última comprobación, discrepancias
  si la noticia difiere de la fuente oficial, y mini-historial de la ficha.
- Resto de la ficha sin cambios (resumen IA, requisitos, estado, nota,
  borrador, compartir).

## 6. Invitaciones (estado nuevo)

- Al llegar a 10 activas, mensaje: "Solo se pueden mantener 10 invitaciones
  activas. Revoca una antes de crear otra."

## 7. Lista compartida (sin cambios, verificar)

- Filtros País y Modalidad, tarjeta por vacante con cierre y botón
  "Abrir aviso original". Sin notas, borradores ni contactos.

## 8. Primera vez / cuenta vacía (sin cambios, verificar)

- Mensajes vacíos actuales con CTA "Buscar ahora" y "Añadir enlace".
  La cuenta demo de jueces parte así y se llena con búsqueda en vivo.

## 9. Plan del agente multi-paso (apuesta grande, propuesta)

- Panel que muestra el plan de investigación en pasos con presupuesto visible
  (límite 3 expansiones por pista), estado por paso y caché de resúmenes
  con modelo y fecha.

## Orden de construcción sugerido

1. Métricas (pantalla nueva, mayor impacto en narrativa).
2. Auditoría en ficha (sección nueva sobre datos existentes).
3. Estados de Fuentes (reintento visible, buzón, rate-limit).
4. Plan multi-paso (solo si el tiempo lo permite antes del 15 de enero).
