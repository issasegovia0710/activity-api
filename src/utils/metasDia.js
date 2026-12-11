// Meta de misiones: cada 15 cosas que completes (misiones + vida diaria) ganas
// un premio de 500 XP y 2 monedas. El contador vuelve a 0/15 y NO se reinicia por día:
// sigue sumando aunque cambie la fecha.
// (El archivo conserva el nombre metasDia.js y las respuestas la clave `meta_dia`
//  para no romper versiones anteriores de la app.)
const { fechaHoyMexico } = require('./tiempo');
const { sumarExpUsuario } = require('./progreso');
const { sumarMonedas } = require('./datosJuego');

const META_DIA = 15;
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

async function leerMeta(conexion, usuarioId, bloquear = false) {
  await conexion.query('INSERT IGNORE INTO usuario_juego (usuario_id) VALUES (?)', [Number(usuarioId)]);

  const [rows] = await conexion.query(
    `
      SELECT meta_progreso, meta_bonos
      FROM usuario_juego
      WHERE usuario_id = ?
      LIMIT 1
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(usuarioId)]
  );

  const fila = rows?.[0] || {};

  return {
    progreso: fila.meta_progreso === null || fila.meta_progreso === undefined ? null : Number(fila.meta_progreso),
    bonos: Number(fila.meta_bonos || 0),
  };
}

function formatearMeta(progreso, bonosTotal, nuevos = 0) {
  return {
    meta: META_DIA,
    progreso,
    faltan: META_DIA - progreso,
    porcentaje: Math.round((progreso / META_DIA) * 100),
    bonos_total: bonosTotal,
    bonos_nuevos: nuevos,
    bono_exp: BONO_META_EXP,
    bono_monedas: BONO_META_MONEDAS,
    exp_bono_ganada: nuevos * BONO_META_EXP,
    monedas_bono_ganadas: nuevos * BONO_META_MONEDAS,
  };
}

// Llamar dentro de la transacción, DESPUÉS de marcar la misión/diaria como completada.
// Suma 1 al contador; al llegar a 15 paga el premio y el contador vuelve a 0.
async function revisarMetaDiaria(conexion, usuarioId) {
  const actual = await leerMeta(conexion, usuarioId, true);

  let progreso;
  if (actual.progreso === null) {
    // Primera vez con esta versión: arranca con lo que ya llevabas hoy (incluye esta).
    progreso = Math.min(Math.max(1, await contarCompletadasHoy(conexion, usuarioId)), META_DIA);
  } else {
    progreso = actual.progreso + 1;
  }

  let bonos = actual.bonos;
  let nuevos = 0;
  let progresoUsuario = null;

  while (progreso >= META_DIA) {
    progreso -= META_DIA;
    bonos += 1;
    nuevos += 1;

    // Historial del premio (bloque = número de premio del usuario).
    await conexion.query(
      'INSERT IGNORE INTO metas_dia_bonos (usuario_id, fecha, bloque, exp, monedas) VALUES (?, ?, ?, ?, ?)',
      [Number(usuarioId), fechaHoyMexico(), bonos, BONO_META_EXP, BONO_META_MONEDAS]
    );

    const p = await sumarExpUsuario(conexion, usuarioId, BONO_META_EXP);
    progresoUsuario = progresoUsuario ? { ...p, subioNivel: progresoUsuario.subioNivel || p.subioNivel } : p;
    await sumarMonedas(conexion, usuarioId, BONO_META_MONEDAS);
  }

  await conexion.query('UPDATE usuario_juego SET meta_progreso = ?, meta_bonos = ? WHERE usuario_id = ?', [
    progreso,
    bonos,
    Number(usuarioId),
  ]);

  return {
    ...formatearMeta(progreso, bonos, nuevos),
    progresoUsuario,
  };
}

// Solo lectura (para el resumen del inicio).
async function estadoMetaDiaria(conexion, usuarioId) {
  const actual = await leerMeta(conexion, usuarioId, false);

  const progreso =
    actual.progreso === null
      ? Math.min(await contarCompletadasHoy(conexion, usuarioId), META_DIA - 1)
      : actual.progreso;

  return formatearMeta(progreso, actual.bonos, 0);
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
