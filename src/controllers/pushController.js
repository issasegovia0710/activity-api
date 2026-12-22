const db = require('../config/db');
const {
  clavePublica,
  pushConfigurado,
  motivoNoConfigurado,
  guardarSuscripcion,
  borrarSuscripcion,
  enviarAUsuario,
  procesarPendientes,
  registrarActividad,
  contarPendientes,
} = require('../utils/push');
const { datosMascota, textoMascota } = require('../utils/mascotaVoz');

const TIPOS_PRUEBA = ['prueba', 'inicio', 'vencer', 'vencida', 'diaria', 'ausencia', 'pendientes'];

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

    await registrarActividad(db, req.usuario.id);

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

// POST /api/push/probar  { tipo }  -> tu mascota te manda un aviso de prueba
// tipo: prueba | inicio | vencer | vencida | diaria | ausencia | pendientes
exports.probar = async (req, res) => {
  try {
    if (!pushConfigurado()) {
      return res.status(503).json({
        status: 'error',
        mensaje: motivoNoConfigurado() || 'Push no configurado en el servidor.',
      });
    }

    const tipo = TIPOS_PRUEBA.includes(req.body?.tipo) ? req.body.tipo : 'prueba';
    const usuarioId = req.usuario.id;
    const mascota = await datosMascota(db, usuarioId);

    // Datos reales para que la prueba se vea como el aviso de verdad.
    let mision = 'Tu misión';
    try {
      const [rows] = await db.query(
        "SELECT nombre FROM actividades WHERE usuario_id = ? AND estatus = 'pendiente' ORDER BY fecha_fin IS NULL, fecha_fin ASC LIMIT 1",
        [Number(usuarioId)]
      );
      if (rows?.[0]?.nombre) mision = rows[0].nombre;
    } catch (_) {}

    const pendientes = tipo === 'pendientes' ? Math.max(1, await contarPendientes(db, usuarioId)) : 0;
    const { titulo, cuerpo } = textoMascota(mascota, tipo, {
      mision,
      hora: 'en 10 min',
      horas: 24,
      pendientes,
    });

    const r = await enviarAUsuario(db, usuarioId, { titulo, cuerpo, tag: `prueba-${tipo}` });

    if (!r.suscripciones) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Este usuario no tiene dispositivos con notificaciones activadas.',
      });
    }

    return res.status(r.enviados ? 200 : 502).json({
      status: r.enviados ? 'ok' : 'error',
      mensaje: r.enviados
        ? `${mascota.nombre} te mandó un aviso de prueba (${r.enviados} dispositivo(s)).`
        : `No se pudo entregar el aviso (${(r.errores || []).join(', ')}).`,
      tipo,
      titulo,
      cuerpo,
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
