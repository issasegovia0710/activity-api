# Cambios de diciembre 2026 — API

## Variables de entorno nuevas (Vercel → Settings → Environment Variables)

| Variable | Para qué |
|---|---|
| `GEMINI_API_KEY` | IA de redacción de notas, gratis (Google AI Studio: aistudio.google.com/apikey). Modelo `gemini-2.5-flash`. |
| `GROQ_API_KEY` (alternativa) | Si no hay llave de Gemini, usa Groq gratis (console.groq.com/keys). |

## Base de datos

No hay que correr nada a mano: en la primera petición la API agrega lo que falte
(`src/config/schema.js`):

- `actividades.fecha_completada`, `actividades.exp_ganada` (y `orden_prioridad` si faltara)
- tabla `subactividades` (submisiones)
- tabla `mascota`

La estructura completa actualizada está en `database/activitydaylife_tiDB_ESTRUCTURA.sql`.

Las tablas de ejercicio ya no se usan. Si quieres borrarlas para siempre, haz un respaldo y corre
`database/borrar_tablas_ejercicio.sql` (no se puede deshacer).

## Cambios de comportamiento

- La XP de las misiones normales ahora la suma **el servidor** al completar (con el bono de la mascota).
  La app ya no llama `PUT /api/auth/exp` para eso.
- Al completar se guarda `fecha_completada` (hora de México). `GET /api/actividades` regresa
  `terminada_hoy`, `fecha_completada`, `submisiones`, `submisiones_total`, `submisiones_completadas`.
- Se eliminaron todas las rutas `/api/actividades/ejercicios/...`.

## Rutas nuevas

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/actividades/resumen` | Progreso general, racha, XP de 7 días, metas del día |
| PUT | `/api/actividades/prioridades/reordenar` | `{ "ids": [12, 5, 9] }` guarda el orden completo |
| PUT | `/api/actividades/:id/descripcion` | Guarda solo las notas |
| GET / POST | `/api/actividades/:id/submisiones` | Ver / agregar (`{ "nombre": "..." }`) |
| PUT / DELETE | `/api/actividades/submisiones/:subId` | `{ "completada": true }` / borrar. Al completar la última, la misión se completa sola |
| GET | `/api/mascota` | Nivel, progreso, bono, ánimo, XP disponible |
| POST | `/api/mascota/invertir` | `{ "subir_nivel": true }` o `{ "cantidad": 5000 }` |
| POST | `/api/mascota/interactuar` | `{ "accion": "acariciar" \| "jugar" \| "premio" \| "explorar" }` |
| PUT | `/api/mascota/nombre` | `{ "nombre": "Luna" }` |
| POST | `/api/ia/redactar` | `{ "texto": "...", "titulo": "..." }` → `texto_redactado` |
