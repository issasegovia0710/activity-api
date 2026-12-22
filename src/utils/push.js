// Notificaciones push (Web Push) para la PWA: iPhone (iOS 16.4+ instalada en inicio),
// Android y computadora. El servidor manda los avisos aunque la app esté cerrada.
//
// Variables de entorno (Vercel):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  -> se generan con: npm run vapid
//   VAPID_SUBJECT                         -> mailto:tu-correo@dominio.com (opcional)
//   CRON_SECRET                           -> clave para que el cron externo llame /api/push/cron
const crypto = require('crypto');
const { fechaHoraMexico, fechaHoyMexico } = require('./tiempo');
const { codigoDiaMexico } = require('./dias');

// Ojo: se usa web-push 3.x (CommonJS). La 4.x es ESM y en Vercel no carga con require().
let webpush = null;
let errorWebPush = null;
try {
  // eslint-disable-next-line global-require
  webpush = require('web-push');
} catch (error) {
  webpush = null;
  errorWebPush = String(error?.message || error).slice(0, 200);
}

// Explica por qué no está listo (para /api/push/clave-publica).
function motivoNoConfigurado() {
  if (!webpush) return `No cargó el paquete web-push: ${errorWebPush || 'desconocido'}`;
  if (!clavePublica()) return 'Falta VAPID_PUBLIC_KEY en Vercel';
  if (!(process.env.VAPID_PRIVATE_KEY || '').trim()) return 'Falta VAPID_PRIVATE_KEY en Vercel';
  return null;
}

// Ventana hacia atrás para alcanzar avisos si el cron se atrasó.
const VENTANA_MINUTOS = 20;
const MINUTOS_ANTES_DE_VENCER = 10;

let vapidListo = false;

function clavePublica() {
  return (process.env.VAPID_PUBLIC_KEY || '').trim();
}

function pushConfigurado() {
  return Boolean(webpush && clavePublica() && (process.env.VAPID_PRIVATE_KEY || '').trim());
}

function asegurarVapid() {
  if (vapidListo) return true;
  if (!pushConfigurado()) return false;

  const subject =
    (process.env.VAPID_SUBJECT || '').trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'mailto:avisos@activity-day-life.app');

  webpush.setVapidDetails(subject, clavePublica(), process.env.VAPID_PRIVATE_KEY.trim());
  vapidListo = true;
  return true;
}

function hashEndpoint(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint)).digest('hex');
}

// 'YYYY-MM-DD HH:MM:SS' (hora México) +/- minutos -> mismo formato.
function sumarMinutos(fechaTexto, minutos) {
  const [f, h = '00:00:00'] = String(fechaTexto).split(' ');
  const [y, m, d] = f.split('-').map(Number);
  const [hh, mm, ss] = h.split(':').map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d, hh, mm, ss || 0));
  fecha.setUTCMinutes(fecha.getUTCMinutes() + minutos);
  return fecha.toISOString().slice(0, 19).replace('T', ' ');
}

function horaCorta(fechaTexto) {
  const h = String(fechaTexto || '').split(' ')[1] || '';
  const [hh, mm] = h.split(':').map(Number);
  if (Number.isNaN(hh)) return '';
  const sufijo = hh >= 12 ? 'p.m.' : 'a.m.';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm || 0).padStart(2, '0')} ${sufijo}`;
}

async function guardarSuscripcion(conexion, usuarioId, suscripcion, prefs = {}, dispositivo = null) {
  const endpoint = suscripcion?.endpoint;
  const p256dh = suscripcion?.keys?.p256dh;
  const auth = suscripcion?.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    const error = new Error('La suscripción no es válida');
    error.status = 400;
    throw error;
  }

  const valor = (v) => (v === false || v === 0 || v === '0' || v === 'false' ? 0 : 1);

  await conexion.query(
    `
      INSERT INTO push_suscripciones
        (usuario_id, endpoint, endpoint_hash, p256dh, auth, aviso_inicio, aviso_vencer, aviso_diarias, dispositivo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        usuario_id = VALUES(usuario_id),
        p256dh = VALUES(p256dh),
        auth = VALUES(auth),
        aviso_inicio = VALUES(aviso_inicio),
        aviso_vencer = VALUES(aviso_vencer),
        aviso_diarias = VALUES(aviso_diarias),
        dispositivo = VALUES(dispositivo),
        ultimo_error = NULL
    `,
    [
      Number(usuarioId),
      String(endpoint),
      hashEndpoint(endpoint),
      String(p256dh),
      String(auth),
      valor(prefs.inicio),
      valor(prefs.vencer),
      valor(prefs.diarias),
      dispositivo ? String(dispositivo).slice(0, 250) : null,
    ]
  );
}

async function borrarSuscripcion(conexion, usuarioId, endpoint) {
  const [r] = await conexion.query(
    'DELETE FROM push_suscripciones WHERE usuario_id = ? AND endpoint_hash = ?',
    [Number(usuarioId), hashEndpoint(endpoint)]
  );
  return Number(r?.affectedRows || 0);
}

/**
 * Manda un aviso a todas las suscripciones de un usuario.
 * filtro: 'inicio' | 'vencer' | 'diarias' | null (null = todas, p. ej. la prueba).
 */
async function enviarAUsuario(conexion, usuarioId, aviso, filtro = null) {
  if (!asegurarVapid()) return { enviados: 0, fallidos: 0, sin_configurar: true };

  const columna = { inicio: 'aviso_inicio', vencer: 'aviso_vencer', diarias: 'aviso_diarias' }[filtro];

  const [subs] = await conexion.query(
    `SELECT id, endpoint, p256dh, auth FROM push_suscripciones WHERE usuario_id = ? ${columna ? `AND ${columna} = 1` : ''}`,
    [Number(usuarioId)]
  );

  const payload = JSON.stringify({
    title: aviso.titulo,
    body: aviso.cuerpo,
    tag: aviso.tag || undefined,
    url: aviso.url || './',
  });

  let enviados = 0;
  let fallidos = 0;
  const errores = [];

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60, urgency: 'high' }
      );
      enviados += 1;
    } catch (error) {
      fallidos += 1;
      const status = Number(error?.statusCode || 0);
      errores.push(status || String(error?.message || error).slice(0, 80));

      if (status === 404 || status === 410) {
        // El navegador ya no tiene esa suscripción (app desinstalada, permiso quitado...).
        await conexion.query('DELETE FROM push_suscripciones WHERE id = ?', [sub.id]);
      } else {
        await conexion.query('UPDATE push_suscripciones SET ultimo_error = ? WHERE id = ?', [
          `${status || ''} ${String(error?.body || error?.message || '').slice(0, 200)}`.trim(),
          sub.id,
        ]);
      }
    }
  }

  return { enviados, fallidos, suscripciones: subs.length, errores };
}

// Marca un aviso como enviado. Regresa true solo la primera vez (así nunca se repite).
async function reservarAviso(conexion, usuarioId, clave) {
  const [r] = await conexion.query(
    'INSERT IGNORE INTO push_enviadas (usuario_id, clave, enviada_en) VALUES (?, ?, ?)',
    [Number(usuarioId), String(clave).slice(0, 150), fechaHoraMexico()]
  );
  return Number(r?.affectedRows || 0) === 1;
}

/**
 * Lo llama el cron (cada minuto). Busca:
 *  - misiones que empiezan ahora            -> "Misión activa"
 *  - misiones que vencen en 10 minutos      -> "Tu misión está por vencer"
 *  - misiones que acaban de vencer          -> "Misión vencida"
 *  - vida diaria de hoy a su hora, sin hacer -> "Vida diaria"
 */
async function procesarPendientes(conexion) {
  if (!asegurarVapid()) return { ok: false, mensaje: motivoNoConfigurado() || 'Push no configurado' };

  const ahora = fechaHoraMexico();
  const desde = sumarMinutos(ahora, -VENTANA_MINUTOS);
  const hasta10 = sumarMinutos(ahora, MINUTOS_ANTES_DE_VENCER);

  const [usuarios] = await conexion.query('SELECT DISTINCT usuario_id FROM push_suscripciones');
  const ids = usuarios.map((u) => Number(u.usuario_id)).filter(Boolean);

  const resumen = { ok: true, ahora, usuarios: ids.length, avisos: 0, enviados: 0, fallidos: 0 };
  if (!ids.length) return resumen;

  const avisos = [];

  // ---------------- Misiones ----------------
  const [misiones] = await conexion.query(
    `
      SELECT
        id,
        usuario_id,
        nombre,
        estatus,
        DATE_FORMAT(fecha_inicio, '%Y-%m-%d %H:%i:%s') AS fecha_inicio,
        DATE_FORMAT(fecha_fin, '%Y-%m-%d %H:%i:%s') AS fecha_fin,
        DATE_FORMAT(creada_en, '%Y-%m-%d %H:%i:%s') AS creada_en
      FROM actividades
      WHERE usuario_id IN (?)
        AND estatus IN ('pendiente', 'vencida')
        AND (
          (fecha_inicio > ? AND fecha_inicio <= ?)
          OR (fecha_fin > ? AND fecha_fin <= ?)
        )
    `,
    [ids, desde, ahora, desde, hasta10]
  );

  for (const m of misiones) {
    const nombre = m.nombre || 'Tu misión';

    if (m.estatus === 'pendiente' && m.fecha_inicio && m.fecha_inicio > desde && m.fecha_inicio <= ahora) {
      // No avisar si la misión se creó ya empezada (la acabas de crear tú).
      const creadaYaEmpezada = m.creada_en && m.fecha_inicio <= sumarMinutos(m.creada_en, 1);
      if (!creadaYaEmpezada) {
        avisos.push({
          usuarioId: m.usuario_id,
          clave: `m${m.id}-inicio-${m.fecha_inicio}`,
          filtro: 'inicio',
          titulo: 'Misión activa ✅',
          cuerpo: `${nombre} ya empezó. ¡Tú puedes! 💪`,
          tag: `mision-${m.id}`,
        });
      }
    }

    if (m.fecha_fin) {
      const aviso10 = sumarMinutos(m.fecha_fin, -MINUTOS_ANTES_DE_VENCER);

      if (m.estatus === 'pendiente' && aviso10 > desde && aviso10 <= ahora && m.fecha_fin > ahora) {
        avisos.push({
          usuarioId: m.usuario_id,
          clave: `m${m.id}-vence10-${m.fecha_fin}`,
          filtro: 'vencer',
          titulo: 'Tu misión está por vencer ⏳',
          cuerpo: `${nombre} vence a las ${horaCorta(m.fecha_fin)}`,
          tag: `mision-${m.id}`,
        });
      }

      if (m.fecha_fin > desde && m.fecha_fin <= ahora) {
        avisos.push({
          usuarioId: m.usuario_id,
          clave: `m${m.id}-vencida-${m.fecha_fin}`,
          filtro: 'vencer',
          titulo: 'Misión vencida ⚠️',
          cuerpo: `${nombre} ya venció.`,
          tag: `mision-${m.id}`,
        });
      }
    }
  }

  // ---------------- Vida diaria ----------------
  const hoy = fechaHoyMexico();
  const horaDesde = desde.slice(0, 10) === hoy ? desde.slice(11) : '00:00:00';
  const horaAhora = ahora.slice(11);

  const [diarias] = await conexion.query(
    `
      SELECT da.id, da.user_id, da.name, TIME_FORMAT(da.scheduled_time, '%H:%i:%s') AS hora
      FROM daily_activities da
      LEFT JOIN daily_activity_logs dal
        ON dal.daily_activity_id = da.id
        AND dal.user_id = da.user_id
        AND dal.completed_date = ?
      WHERE da.user_id IN (?)
        AND da.deleted_at IS NULL
        AND da.is_active = 1
        AND dal.id IS NULL
        AND JSON_CONTAINS(da.repeat_days, JSON_QUOTE(?))
        AND da.scheduled_time > ?
        AND da.scheduled_time <= ?
    `,
    [hoy, ids, codigoDiaMexico(), horaDesde, horaAhora]
  );

  for (const d of diarias) {
    avisos.push({
      usuarioId: d.user_id,
      clave: `d${d.id}-${hoy}`,
      filtro: 'diarias',
      titulo: 'Vida diaria 🌙',
      cuerpo: `Es hora de: ${d.name}`,
      tag: `diaria-${d.id}`,
    });
  }

  for (const aviso of avisos) {
    if (!(await reservarAviso(conexion, aviso.usuarioId, aviso.clave))) continue;

    resumen.avisos += 1;
    const r = await enviarAUsuario(conexion, aviso.usuarioId, aviso, aviso.filtro);
    resumen.enviados += r.enviados || 0;
    resumen.fallidos += r.fallidos || 0;
  }

  // Limpieza: el historial de avisos de más de 7 días ya no sirve.
  await conexion.query('DELETE FROM push_enviadas WHERE enviada_en < ?', [sumarMinutos(ahora, -7 * 24 * 60)]);

  return resumen;
}

module.exports = {
  clavePublica,
  pushConfigurado,
  motivoNoConfigurado,
  guardarSuscripcion,
  borrarSuscripcion,
  enviarAUsuario,
  procesarPendientes,
  sumarMinutos,
  _webpush: () => webpush,
};
