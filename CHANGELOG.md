# Changelog — Activity API

## 2.3.0 — 21 de diciembre de 2026

- `PUT /api/actividades/diarias/:id` acepta `submisiones: [{ id?, nombre }]` y deja la lista igual (agrega, renombra y quita).
- `GET /api/actividades/diarias` trae `submisiones` y `submisiones_total`.
- Notificaciones con la voz de la mascota (`utils/mascotaVoz.js`).
- Avisos nuevos en el cron: ausencia (8 h, 24 h, 72 h sin abrir la app) y pendientes (10, 14, 18 y 21 h), solo de 9 a 21 h.
- Columnas nuevas (se crean solas): `usuario_juego.ultima_actividad` y `push_suscripciones.aviso_mascota`. El resumen del inicio actualiza `ultima_actividad`.
- `POST /api/push/probar` acepta `{ tipo }`: prueba, inicio, vencer, vencida, diaria, ausencia, pendientes.

## 2.2.1 — 21 de diciembre de 2026

- Arreglo: `web-push` 4.x es un módulo ESM y en Vercel no cargaba con `require()` (por eso `configurado: false`). Se fija `web-push@3.6.7` (CommonJS).
- `/api/push/clave-publica` ahora dice el `motivo` cuando no está configurado.

## 2.2.0 — 21 de diciembre de 2026

### Notificaciones push (Web Push)
- Paquete nuevo: `web-push`. Script `npm run vapid` para generar claves.
- Tablas `push_suscripciones` y `push_enviadas`; columna `actividades.creada_en` (se crean solas).
- Endpoints `/api/push/clave-publica`, `/suscribir`, `/desuscribir`, `/probar` y `/cron`.
- El cron (cada minuto, desde cron-job.org) manda: misión activa, 10 min antes de vencer, misión vencida y vida diaria a su hora. Cada aviso una sola vez.
- Variables nuevas en Vercel: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `VAPID_SUBJECT`. Ver `PUSH_NOTIFICACIONES.md`.

### Submisiones en la vida diaria
- Tablas `daily_subactividades` y `daily_subactividades_log` (estado por día).
- `GET|POST /api/actividades/diarias/:id/submisiones`, `PUT|DELETE /api/actividades/diarias/submisiones/:subId`, `PUT /api/actividades/diarias/:id/descripcion`.
- `POST /api/actividades/diarias` acepta `submisiones: []`.
- `GET /api/actividades/diarias/hoy` trae `submisiones`, `submisiones_total` y `submisiones_completadas`.
- Al marcar la última submisión del día, la vida diaria se completa sola (misma respuesta que completar-hoy, con `mision_completada: true`).

## 2.1.3 — 10 de diciembre de 2026

- La meta ya no es diaria: contador acumulado en `usuario_juego.meta_progreso` (y `meta_bonos` con el total de premios); columnas nuevas que se crean solas.
- Cada 15 completadas (misiones + vida diaria) paga 500 XP + 2 monedas y el contador vuelve a 0. La primera vez arranca con lo que ya llevabas hoy.
- `meta_dia` en las respuestas ahora trae `meta: 15`, `progreso`, `faltan`, `bonos_total`, `bonos_nuevos` (ya no `completadas_hoy` ni `bonos_hoy`).

## 2.1.2 — 10 de diciembre de 2026

- Las respuestas de completar misión, submisión (cuando cierra la misión) y vida diaria traen `desglose`: `lineas` (base, mascotas, pañuelo, collar, pelota, x2; suman exactamente `exp_ganada`), `extras` (meta del día), `exp_total`, `monedas` y `monedas_total`.
- La vida diaria ahora suma 1 moneda (`monedas_ganadas`), y se guarda en la columna nueva `daily_activity_logs.coins_awarded`, que se crea sola.

## 2.1.1 — 10 de diciembre de 2026

- Tabla nueva `metas_dia_bonos` (se crea sola). Cada bloque de 10 completadas en el día paga 500 XP + 2 monedas una sola vez (UNIQUE usuario + fecha + bloque).
- Las respuestas de completar misión, completar submisión (cuando cierra la misión) y completar vida diaria traen `meta_dia` (`progreso`, `meta`, `completadas_hoy`, `bonos_hoy`, `bonos_nuevos`, `exp_bono_ganada`, `monedas_bono_ganadas`).
- `GET /api/actividades/resumen`: `metas_dia` ahora es la meta de 10 (se mantienen `total`/`completadas`/`porcentaje` para compatibilidad).
- `PUT /api/actividades/submisiones/:subId` con `{ nombre }` para editar el texto (ya existía; ahora la app lo usa).

## 2.1.0 — 10 de diciembre de 2026

### Base de datos (se migra sola en la primera petición)
- `actividades.duracion_horas` pasa a `DECIMAL(12,2)`: ya acepta más de 1,000 horas.
- `actividades`: columnas nuevas `multiplicador` (1 o 2) y `monedas_ganadas`.
- Tablas nuevas: `mascotas_usuario`, `usuario_juego` (monedas, multiplicadores, recuperación gratis), `inventario_items` y `ruleta_giros`.
- La tabla vieja `mascota` no se borra; el lobito se copia a `mascotas_usuario` con su nivel y XP.

### Endpoints nuevos (`/api/mascotas`)
- `GET /` estado completo (equipo, estancia, bloqueadas, monedas, objetos, tienda, ruleta, bonos).
- `POST /:id/invertir`, `POST /:id/interactuar`, `POST /:id/recuperar`.
- `PUT /:id/nombre`, `PUT /:id/posicion`, `PUT /:id/equipar`, `PUT /:id/desequipar`.
- `POST /tienda/comprar`, `GET /ruleta`, `POST /ruleta/girar`.
- `PUT|DELETE /api/actividades/:id/multiplicador` (usar o regresar un x2).
- `GET /api/ia/estado` (público) para revisar que la IA esté configurada.
- `GET /api/mascota` se queda por compatibilidad (devuelve la líder).

### Reglas
- Costo por nivel de mascota: 7,500 + 2,500 por cada 20 niveles.
- XP de misión = base × (1 + % niveles del equipo + 10% pañuelo) + 500 collar + 200 pelota, × 2 si tiene multiplicador.
- Vida diaria solo recibe el % por niveles del equipo.
- 1 moneda por misión completada; objetos a 50 monedas; recuperar XP a 5 monedas (1 gratis).
- Tortuga, tienda y ruleta se activan el `2026-12-20` (se puede cambiar con la variable `FECHA_LANZAMIENTO_MASCOTAS` en Vercel para probar antes).

### IA
- Prueba en orden `IA_MODEL_GEMINI`, `gemini-2.5-flash`, `gemini-2.5-flash-lite` y `gemini-3-flash-preview`; si todo falla usa Groq (si hay llave) y regresa el detalle del error.
