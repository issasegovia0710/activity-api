# Notificaciones push (PWA en iPhone, Android y computadora)

Desde la versión 2.2.0 los avisos los manda **el servidor** con Web Push, así que llegan
aunque la app esté cerrada. Funciona en:

- **iPhone / iPad**: iOS 16.4 o más nuevo, con la app **agregada a la pantalla de inicio**
  (en Safari: Compartir → "Agregar a inicio") y abierta desde ese ícono.
- Android (Chrome) y computadora (Chrome, Edge, Firefox, Safari).

Avisos que se mandan:

| Aviso | Cuándo |
|---|---|
| Misión activa ✅ | Cuando empieza una misión (no si la acabas de crear ya empezada) |
| Tu misión está por vencer ⏳ | 10 minutos antes de que venza |
| Misión vencida ⚠️ | Cuando vence sin completarse |
| Vida diaria 🌙 | A la hora programada, si todavía no la haces |
| Te extraño 🥺 | Si llevas 8 h, 1 día o 3 días sin abrir la app (solo de 9 a 21 h) |
| Pendientes 📋 | A las 10, 14, 18 y 21 h, si tienes pendientes y no estás en la app |

Todos los avisos llegan firmados por tu mascota líder (ej. "🐺 Lunita").

Cada aviso se manda una sola vez (tabla `push_enviadas`).

---

## 1. Generar las claves (una sola vez)

En la carpeta de la API:

```bash
npm run vapid
```

Imprime tres valores:

```
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
CRON_SECRET=...
```

> No los subas a GitHub.

## 2. Ponerlos en Vercel

Vercel → proyecto **activity-api** → Settings → Environment Variables. Agrega:

| Variable | Valor |
|---|---|
| `VAPID_PUBLIC_KEY` | la pública del paso 1 |
| `VAPID_PRIVATE_KEY` | la privada del paso 1 |
| `CRON_SECRET` | la del paso 1 |
| `VAPID_SUBJECT` | `mailto:tu-correo@gmail.com` (recomendado; Apple pide un contacto válido) |

Después haz **Redeploy**.

Comprobar: abre `https://TU-API/api/push/clave-publica` → debe decir `"configurado": true`.

> Si cambias las claves VAPID, todos los dispositivos tienen que volver a activar las notificaciones.

## 3. El "reloj" que manda los avisos (cron cada minuto)

El plan gratis de Vercel solo deja crons una vez al día, así que se usa **cron-job.org** (gratis):

1. Crea cuenta en https://cron-job.org
2. **Create cronjob**
   - URL: `https://TU-API/api/push/cron`
   - Execution schedule: **Every minute**
   - Pestaña **Advanced** → Headers → agrega
     `Authorization` = `Bearer TU_CRON_SECRET`
     (o, si prefieres, pon la URL como `https://TU-API/api/push/cron?clave=TU_CRON_SECRET`)
3. Guarda. En el historial debe salir `200` con algo como
   `{"status":"ok","usuarios":1,"avisos":0,...}`.

`TU-API` es la misma URL que usa la app, por ejemplo
`activity-api-git-main-issasegovia0710s-projects.vercel.app`.

## 4. Activarlas en el iPhone

1. Publica la app web nueva (`flutter build web` y súbela como siempre).
2. En el iPhone abre la app en **Safari** → Compartir → **Agregar a inicio**.
   Si ya la tenías agregada, ábrela y recarga una vez para que tome la versión nueva.
3. Abre la app **desde el ícono**.
4. Ajustes → Notificaciones → **Activar notificaciones** → **Permitir**.
5. Toca **Probar notificaciones**: debe llegar un aviso. Ciérrala y espera el de tu siguiente misión.

## Endpoints

| Método | Ruta | Auth |
|---|---|---|
| GET | `/api/push/clave-publica` | pública |
| POST | `/api/push/suscribir` `{ suscripcion, prefs: { inicio, vencer, diarias } }` | token |
| POST | `/api/push/desuscribir` `{ endpoint }` | token |
| POST | `/api/push/probar` | token |
| GET/POST | `/api/push/cron` | `Authorization: Bearer CRON_SECRET` o `?clave=` |

## Si no llegan

- `clave-publica` dice `configurado: false` → faltan las variables en Vercel o no hiciste Redeploy.
- `cron` responde 401 → el `CRON_SECRET` del cron-job no coincide con el de Vercel.
- En Ajustes de la app sale "Primero instala la app" → en iPhone hay que abrirla desde el ícono de inicio.
- "Notificaciones bloqueadas" → Ajustes del iPhone → Notificaciones → Activity → Permitir.
- La tabla `push_suscripciones` guarda en `ultimo_error` el último error de Apple/Google por dispositivo.
