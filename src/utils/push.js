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
const { datosMascota, textoMascota } = require('./mascotaVoz');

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

// Recordatorio de pendientes (hora México) y avisos de "te extraño".
const HORAS_PENDIENTES = [10, 14, 18, 21];
const HORAS_AUSENCIA = [8, 24, 72];
// La mascota duerme de 23 a 7: a esas horas no manda mensajes "de cariño".
const HORA_DESPIERTA = 9;
const HORA_DORMIR = 22;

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
        (usuario_id, endpoint, endpoint_hash, p256dh, auth, aviso_inicio, aviso_vencer, aviso_diarias, aviso_mascota, dispositivo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        usuario_id = VALUES(usuario_id),
        p256dh = VALUES(p256dh),
        auth = VALUES(auth),
        aviso_inicio = VALUES(aviso_inicio),
        aviso_vencer = VALUES(aviso_vencer),
        aviso_diarias = VALUES(aviso_diarias),
        aviso_mascota = VALUES(aviso_mascota),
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
      valor(prefs.mascota),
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

  const columna = {
    inicio: 'aviso_inicio',
    vencer: 'aviso_vencer',
    diarias: 'aviso_diarias',
    mascota: 'aviso_mascota',
  }[filtro];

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

/** Guarda la última vez que el usuario usó la app (para los avisos de "te extraño"). */
async function registrarActividad(conexion, usuarioId) {
  try {
    await conexion.query('INSERT IGNORE INTO usuario_juego (usuario_id) VALUES (?)', [Number(usuarioId)]);
    await conexion.query('UPDATE usuario_juego SET ultima_actividad = ? WHERE usuario_id = ?', [
      fechaHoraMexico(),
      Number(usuarioId),
    ]);
  } catch (_) {
    // la columna se crea sola; si aún no existe no pasa nada
  }
}

/** Cuántas cosas tiene pendientes HOY: misiones ya empezadas + vida diaria de hoy sin hacer. */
async function contarPendientes(conexion, usuarioId) {
  const ahora = fechaHoraMexico();
  const hoy = fechaHoyMexico();

  const [misiones] = await conexion.query(
    `
      SELECT COUNT(*) AS total
      FROM actividades
      WHERE usuario_id = ?
        AND estatus = 'pendiente'
        AND (fecha_inicio IS NULL OR fecha_inicio <= ?)
    `,
    [Number(usuarioId), ahora]
  );

  let diarias = [{ total: 0 }];
  try {
    [diarias] = await conexion.query(
      `
        SELECT COUNT(*) AS total
        FROM daily_activities da
        LEFT JOIN daily_activity_logs dal
          ON dal.daily_activity_id = da.id
          AND dal.user_id = da.user_id
          AND dal.completed_date = ?
        WHERE da.user_id = ?
          AND da.deleted_at IS NULL
          AND da.is_active = 1
          AND dal.id IS NULL
          AND JSON_CONTAINS(da.repeat_days, JSON_QUOTE(?))
      `,
      [hoy, Number(usuarioId), codigoDiaMexico()]
    );
  } catch (_) {
    diarias = [{ total: 0 }];
  }

  return Number(misiones?.[0]?.total || 0) + Number(diarias?.[0]?.total || 0);
}

// Cache por corrida para no leer la mascota de cada usuario muchas veces.
async function mascotaDe(cache, conexion, usuarioId) {
  if (!cache.has(usuarioId)) cache.set(usuarioId, await datosMascota(conexion, usuarioId));
  return cache.get(usuarioId);
}

/**
 * Lo llama el cron (cada minuto). La mascota líder avisa:
 *  - misiones que empiezan ahora             -> inicio
 *  - misiones que vencen en 10 minutos       -> vencer
 *  - misiones que acaban de vencer           -> vencida
 *  - vida diaria de hoy a su hora, sin hacer -> diaria
 *  - llevas mucho sin abrir la app (8h/24h/72h) -> ausencia
 *  - a las 10, 14, 18 y 21 h: cuántas pendientes tienes -> pendientes
 */
async function procesarPendientes(conexion) {
  if (!asegurarVapid()) return { ok: false, mensaje: motivoNoConfigurado() || 'Push no configurado' };

  const ahora = fechaHoraMexico();
  const desde = sumarMinutos(ahora, -VENTANA_MINUTOS);
  const hasta10 = sumarMinutos(ahora, MINUTOS_ANTES_DE_VENCER);
  const horaActual = Number(ahora.slice(11, 13));
  const minutoActual = Number(ahora.slice(14, 16));
  const despierta = horaActual >= HORA_DESPIERTA && horaActual <= HORA_DORMIR - 1;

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
          tipo: 'inicio',
          datos: { mision: nombre },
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
          tipo: 'vencer',
          datos: { mision: nombre, hora: horaCorta(m.fecha_fin) },
          tag: `mision-${m.id}`,
        });
      }

      if (m.fecha_fin > desde && m.fecha_fin <= ahora) {
        avisos.push({
          usuarioId: m.usuario_id,
          clave: `m${m.id}-vencida-${m.fecha_fin}`,
          filtro: 'vencer',
          tipo: 'vencida',
          datos: { mision: nombre },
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
      tipo: 'diaria',
      datos: { mision: d.name },
      tag: `diaria-${d.id}`,
    });
  }

  // ---------------- Mensajes de la mascota (solo de día) ----------------
  if (despierta) {
    let actividad = [];
    try {
      [actividad] = await conexion.query(
        `
          SELECT usuario_id, DATE_FORMAT(ultima_actividad, '%Y-%m-%d %H:%i:%s') AS ultima
          FROM usuario_juego
          WHERE usuario_id IN (?)
            AND ultima_actividad IS NOT NULL
        `,
        [ids]
      );
    } catch (_) {
      actividad = [];
    }

    const ultimaPorUsuario = new Map(actividad.map((a) => [Number(a.usuario_id), a.ultima]));

    // "Te extraño": una vez por cada umbral (8 h, 24 h, 72 h) en cada ausencia.
    for (const [usuarioId, ultima] of ultimaPorUsuario) {
      const umbral = [...HORAS_AUSENCIA].reverse().find((h) => ultima <= sumarMinutos(ahora, -h * 60));
      if (!umbral) continue;

      avisos.push({
        usuarioId,
        clave: `ausente${umbral}-${ultima}`,
        filtro: 'mascota',
        tipo: 'ausencia',
        datos: { horas: umbral },
        tag: 'mascota-ausencia',
      });
    }

    // Recordatorio de pendientes a ciertas horas (si no estás usando la app en ese momento).
    if (HORAS_PENDIENTES.includes(horaActual) && minutoActual < VENTANA_MINUTOS) {
      for (const usuarioId of ids) {
        const ultima = ultimaPorUsuario.get(usuarioId);
        if (ultima && ultima > sumarMinutos(ahora, -45)) continue;

        const pendientes = await contarPendientes(conexion, usuarioId);
        if (pendientes <= 0) continue;

        avisos.push({
          usuarioId,
          clave: `pend-${hoy}-${horaActual}`,
          filtro: 'mascota',
          tipo: 'pendientes',
          datos: { pendientes },
          tag: 'mascota-pendientes',
        });
      }
    }
  }

  const cache = new Map();

  for (const aviso of avisos) {
    if (!(await reservarAviso(conexion, aviso.usuarioId, aviso.clave))) continue;

    const mascota = await mascotaDe(cache, conexion, aviso.usuarioId);
    const { titulo, cuerpo } = textoMascota(mascota, aviso.tipo, aviso.datos);

    resumen.avisos += 1;
    const r = await enviarAUsuario(conexion, aviso.usuarioId, { titulo, cuerpo, tag: aviso.tag }, aviso.filtro);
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
  registrarActividad,
  contarPendientes,
  sumarMinutos,
  _webpush: () => webpush,
};
