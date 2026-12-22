const db = require('../config/db');
const {
  clavePublica,
  pushConfigurado,
  motivoNoConfigurado,
  guardarSuscripcion,
  borrarSuscripcion,
  enviarAUsuario,
  procesarPendientes,
} = require('../utils/push');

// GET /api/push/clave-publica  (público)
exports.verClavePublica = (req, res) => {
  return res.status(200).json({
    status: 'ok',
    configurado: pushConfigurado(),
    motivo: pushConfigurado() ? null : motivoNoConfigurado(),
    clave_publica: clavePublica() || null,
  });
};

// POST /api/push/suscribir  { suscripcion, prefs: { inicio, vencer, diarias }, dispositivo }
exports.suscribir = async (req, res) => {
  try {
    if (!pushConfigurado()) {
      return res.status(503).json({
        status: 'error',
        mensaje: 'Las notificaciones aún no están configuradas en el servidor (faltan las claves VAPID en Vercel).',
      });
    }

    await guardarSuscripcion(
      db,
      req.usuario.id,
      req.body?.suscripcion || req.body?.subscription,
      req.body?.prefs || {},
      req.body?.dispositivo || req.headers['user-agent']
    );

    return res.status(200).json({ status: 'ok', mensaje: 'Notificaciones activadas en este dispositivo.' });
  } catch (error) {
    return res.status(error.status || 500).json({
      status: 'error',
      mensaje: error.status ? error.message : 'No se pudo guardar la suscripción.',
      detalle: error.status ? undefined : String(error.message || error),
    });
  }
};

// POST /api/push/desuscribir  { endpoint }
exports.desuscribir = async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (!endpoint) {
      return res.status(400).json({ status: 'error', mensaje: 'Falta endpoint' });
    }

    const borradas = await borrarSuscripcion(db, req.usuario.id, endpoint);
    return res.status(200).json({ status: 'ok', borradas, mensaje: 'Notificaciones desactivadas en este dispositivo.' });
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'No se pudo desactivar.', detalle: String(error.message || error) });
  }
};

// POST /api/push/probar  -> manda un aviso de prueba a todos tus dispositivos
exports.probar = async (req, res) => {
  try {
    if (!pushConfigurado()) {
      return res.status(503).json({
        status: 'error',
        mensaje: 'Faltan las claves VAPID en Vercel (VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY).',
      });
    }

    const r = await enviarAUsuario(db, req.usuario.id, {
      titulo: 'Activity Day Life ✅',
      cuerpo: '¡Las notificaciones funcionan! Así te llegarán los avisos de tus misiones.',
      tag: 'prueba',
    });

    if (!r.suscripciones) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Este usuario no tiene dispositivos con notificaciones activadas.',
      });
    }

    return res.status(r.enviados ? 200 : 502).json({
      status: r.enviados ? 'ok' : 'error',
      mensaje: r.enviados
        ? `Aviso enviado a ${r.enviados} dispositivo(s).`
        : `No se pudo entregar el aviso (${(r.errores || []).join(', ')}).`,
      ...r,
    });
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'No se pudo mandar la prueba.', detalle: String(error.message || error) });
  }
};

function cronAutorizado(req) {
  const secreto = (process.env.CRON_SECRET || '').trim();
  if (!secreto) return false;

  const header = String(req.headers.authorization || '');
  const deHeader = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const deQuery = String(req.query?.clave || '').trim();

  return deHeader === secreto || deQuery === secreto;
}

// GET|POST /api/push/cron  -> lo llama cron-job.org cada minuto (o Vercel Cron)
exports.cron = async (req, res) => {
  if (!(process.env.CRON_SECRET || '').trim()) {
    return res.status(503).json({ status: 'error', mensaje: 'Falta CRON_SECRET en las variables de Vercel.' });
  }

  if (!cronAutorizado(req)) {
    return res.status(401).json({ status: 'error', mensaje: 'No autorizado' });
  }

  try {
    const resumen = await procesarPendientes(db);
    if (resumen.ok === false) {
      return res.status(503).json({ status: 'error', ...resumen });
    }
    return res.status(200).json({ status: 'ok', ...resumen });
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'Falló el envío de avisos', detalle: String(error.message || error) });
  }
};
