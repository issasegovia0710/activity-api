// Meta del día: cada 10 cosas que completes en el día (misiones + vida diaria)
// ganas un bono de 500 XP y 2 monedas. El contador vuelve a 0/10 y se puede ganar otra vez.
const { fechaHoyMexico } = require('./tiempo');
const { sumarExpUsuario } = require('./progreso');
const { sumarMonedas } = require('./datosJuego');

const META_DIA = 10;
const BONO_META_EXP = 500;
const BONO_META_MONEDAS = 2;

async function contarCompletadasHoy(conexion, usuarioId, hoy = fechaHoyMexico()) {
  const [misiones] = await conexion.query(
    `
      SELECT COUNT(*) AS total
      FROM actividades
      WHERE usuario_id = ?
        AND estatus = 'completada'
        AND fecha_completada >= ?
        AND fecha_completada <= ?
    `,
    [Number(usuarioId), `${hoy} 00:00:00`, `${hoy} 23:59:59`]
  );

  const [diarias] = await conexion.query(
    'SELECT COUNT(*) AS total FROM daily_activity_logs WHERE user_id = ? AND completed_date = ?',
    [Number(usuarioId), hoy]
  );

  return Number(misiones?.[0]?.total || 0) + Number(diarias?.[0]?.total || 0);
}

async function bonosGanadosHoy(conexion, usuarioId, hoy = fechaHoyMexico()) {
  const [rows] = await conexion.query(
    'SELECT COUNT(*) AS total FROM metas_dia_bonos WHERE usuario_id = ? AND fecha = ?',
    [Number(usuarioId), hoy]
  );
  return Number(rows?.[0]?.total || 0);
}

function formatearMeta(completadas, bonosHoy, nuevos = 0) {
  const progreso = completadas % META_DIA;

  return {
    meta: META_DIA,
    completadas_hoy: completadas,
    progreso,
    faltan: META_DIA - progreso,
    porcentaje: Math.round((progreso / META_DIA) * 100),
    bonos_hoy: bonosHoy,
    bonos_nuevos: nuevos,
    bono_exp: BONO_META_EXP,
    bono_monedas: BONO_META_MONEDAS,
    exp_bono_ganada: nuevos * BONO_META_EXP,
    monedas_bono_ganadas: nuevos * BONO_META_MONEDAS,
  };
}

// Llamar dentro de la transacción, DESPUÉS de marcar la misión/diaria como completada.
// Es idempotente: cada bloque de 10 se paga una sola vez (UNIQUE usuario+fecha+bloque).
async function revisarMetaDiaria(conexion, usuarioId) {
  const hoy = fechaHoyMexico();
  const completadas = await contarCompletadasHoy(conexion, usuarioId, hoy);
  const bloques = Math.floor(completadas / META_DIA);
  const yaPagados = await bonosGanadosHoy(conexion, usuarioId, hoy);

  let nuevos = 0;
  let progreso = null;

  for (let bloque = yaPagados + 1; bloque <= bloques; bloque += 1) {
    const [r] = await conexion.query(
      'INSERT IGNORE INTO metas_dia_bonos (usuario_id, fecha, bloque, exp, monedas) VALUES (?, ?, ?, ?, ?)',
      [Number(usuarioId), hoy, bloque, BONO_META_EXP, BONO_META_MONEDAS]
    );

    if (Number(r?.affectedRows || 0) === 0) continue;

    nuevos += 1;
    const p = await sumarExpUsuario(conexion, usuarioId, BONO_META_EXP);
    progreso = progreso ? { ...p, subioNivel: progreso.subioNivel || p.subioNivel } : p;
    await sumarMonedas(conexion, usuarioId, BONO_META_MONEDAS);
  }

  return {
    ...formatearMeta(completadas, Math.max(yaPagados, 0) + nuevos, nuevos),
    progresoUsuario: progreso,
  };
}

async function estadoMetaDiaria(conexion, usuarioId) {
  const hoy = fechaHoyMexico();
  const completadas = await contarCompletadasHoy(conexion, usuarioId, hoy);
  const bonos = await bonosGanadosHoy(conexion, usuarioId, hoy);
  return formatearMeta(completadas, bonos, 0);
}

// Quita la parte interna antes de mandarlo al cliente.
function metaParaRespuesta(meta) {
  if (!meta) return null;
  const { progresoUsuario, ...resto } = meta;
  return resto;
}

module.exports = {
  META_DIA,
  BONO_META_EXP,
  BONO_META_MONEDAS,
  contarCompletadasHoy,
  revisarMetaDiaria,
  estadoMetaDiaria,
  metaParaRespuesta,
};
