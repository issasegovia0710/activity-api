const db = require('../config/db');
const { fechaHoraMexico, partesFechaMexico } = require('../utils/tiempo');
const {
  costoNivelMascota,
  porcentajeBonoMascota,
  invertirEnMascota,
} = require('../utils/progreso');

const ACCIONES = {
  acariciar: { animo: 6, mensaje: '¡Le encantan las caricias!', reaccion: 'feliz' },
  jugar: { animo: 12, mensaje: '¡Jugaron a la pelota y está emocionada!', reaccion: 'sorpresa' },
  premio: { animo: 18, mensaje: '¡Ñam! Se comió su premio con gusto.', reaccion: 'feliz' },
  explorar: { animo: 10, mensaje: 'Salieron a explorar el bosque. ¡Se ve decidida!', reaccion: 'decidida' },
};

// Diferencia en horas entre dos textos 'YYYY-MM-DD HH:mm:ss' de la misma zona.
function horasEntre(desdeTexto, hastaTexto) {
  if (!desdeTexto) return 0;
  const a = Date.parse(String(desdeTexto).replace(' ', 'T') + 'Z');
  const b = Date.parse(String(hastaTexto).replace(' ', 'T') + 'Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, (b - a) / 3600000);
}

function animoActual(fila, ahora) {
  // Baja 2 puntos por hora sin convivir, nunca menos de 10.
  const base = Number(fila.animo ?? 80);
  const horas = horasEntre(fila.ultima_interaccion, ahora);
  return Math.max(10, Math.min(100, Math.round(base - horas * 2)));
}

function estadoMascota(animo) {
  const hora = Number(partesFechaMexico().hour);
  if (hora >= 23 || hora < 7) return 'dormida';
  if (animo >= 70) return 'feliz';
  if (animo >= 40) return 'tranquila';
  return 'aburrida';
}

async function obtenerFila(conexion, usuarioId, bloquear = false) {
  await conexion.query('INSERT IGNORE INTO mascota (usuario_id) VALUES (?)', [Number(usuarioId)]);

  const [rows] = await conexion.query(
    `
      SELECT
        usuario_id,
        nombre,
        nivel,
        exp_progreso,
        exp_invertida_total,
        animo,
        DATE_FORMAT(ultima_interaccion, '%Y-%m-%d %H:%i:%s') AS ultima_interaccion
      FROM mascota
      WHERE usuario_id = ?
      LIMIT 1
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(usuarioId)]
  );

  return rows[0];
}

async function obtenerExpUsuario(conexion, usuarioId) {
  const [rows] = await conexion.query('SELECT exp FROM usuario WHERE id = ? LIMIT 1', [Number(usuarioId)]);
  return rows.length ? Number(rows[0].exp || 0) : 0;
}

function formatear(fila, expUsuario) {
  const ahora = fechaHoraMexico();
  const nivel = Number(fila.nivel || 0);
  const progreso = Number(fila.exp_progreso || 0);
  const costo = costoNivelMascota(nivel);
  const invertida = Number(fila.exp_invertida_total || 0);
  const animo = animoActual(fila, ahora);

  return {
    mascota: {
      nombre: fila.nombre,
      nivel,
      exp_progreso: progreso,
      costo_siguiente_nivel: costo,
      falta_siguiente_nivel: Math.max(0, costo - progreso),
      porcentaje_nivel: Math.floor((progreso / costo) * 100),
      bono_porcentaje: porcentajeBonoMascota(nivel),
      bono_siguiente_porcentaje: porcentajeBonoMascota(nivel + 1),
      exp_invertida_total: invertida,
      animo,
      estado: estadoMascota(animo),
      ultima_interaccion: fila.ultima_interaccion,
    },
    exp_total: expUsuario,
    // La XP total (y tu nivel) no bajan: la mascota se paga con la XP que aún no has invertido.
    saldo_exp: Math.max(0, expUsuario - invertida),
    server_time: ahora,
  };
}

function manejarError(res, error, mensaje) {
  console.error(mensaje, error);
  return res.status(500).json({ status: 'error', mensaje, detalle: error.message });
}

exports.verMascota = async (req, res) => {
  try {
    const usuarioId = req.usuario?.id;
    const fila = await obtenerFila(db, usuarioId);
    const exp = await obtenerExpUsuario(db, usuarioId);
    return res.status(200).json({ status: 'ok', ...formatear(fila, exp) });
  } catch (error) {
    return manejarError(res, error, 'Error al consultar la mascota');
  }
};

exports.invertirExp = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = req.usuario?.id;
    const fila = await obtenerFila(connection, usuarioId, true);
    const exp = await obtenerExpUsuario(connection, usuarioId);
    const saldo = Math.max(0, exp - Number(fila.exp_invertida_total || 0));
    const nivel = Number(fila.nivel || 0);
    const progreso = Number(fila.exp_progreso || 0);

    let cantidad;
    if (req.body?.subir_nivel === true || req.body?.subir_nivel === 'true') {
      cantidad = costoNivelMascota(nivel) - progreso;
    } else {
      cantidad = Math.floor(Number(req.body?.cantidad));
    }

    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'Escribe una cantidad de XP mayor a 0' });
    }

    if (cantidad > saldo) {
      await connection.rollback();
      return res.status(400).json({
        status: 'error',
        mensaje: `No te alcanza: necesitas ${cantidad} XP y tienes ${saldo} XP disponibles`,
        saldo_exp: saldo,
      });
    }

    const resultado = invertirEnMascota(nivel, progreso, cantidad);

    await connection.query(
      `
        UPDATE mascota
        SET nivel = ?,
            exp_progreso = ?,
            exp_invertida_total = exp_invertida_total + ?,
            animo = LEAST(100, animo + ?),
            ultima_interaccion = ?
        WHERE usuario_id = ?
      `,
      [
        resultado.nivel,
        resultado.progreso,
        cantidad,
        resultado.nivelesSubidos > 0 ? 25 : 5,
        fechaHoraMexico(),
        Number(usuarioId),
      ]
    );

    const filaNueva = await obtenerFila(connection, usuarioId);
    await connection.commit();

    return res.status(200).json({
      status: 'ok',
      mensaje:
        resultado.nivelesSubidos > 0
          ? `¡${filaNueva.nombre} subió al nivel ${resultado.nivel}! Ahora ganas +${porcentajeBonoMascota(resultado.nivel)}% de XP en tus misiones.`
          : `Invertiste ${cantidad} XP en ${filaNueva.nombre}.`,
      exp_invertida: cantidad,
      niveles_subidos: resultado.nivelesSubidos,
      ...formatear(filaNueva, exp),
    });
  } catch (error) {
    await connection.rollback();
    return manejarError(res, error, 'Error al invertir XP en la mascota');
  } finally {
    connection.release();
  }
};

exports.interactuar = async (req, res) => {
  try {
    const usuarioId = req.usuario?.id;
    const accion = String(req.body?.accion || '').trim().toLowerCase();
    const config = ACCIONES[accion];

    if (!config) {
      return res.status(400).json({ status: 'error', mensaje: 'Acción no válida', acciones: Object.keys(ACCIONES) });
    }

    const fila = await obtenerFila(db, usuarioId);
    const ahora = fechaHoraMexico();
    const nuevoAnimo = Math.min(100, animoActual(fila, ahora) + config.animo);

    await db.query(
      'UPDATE mascota SET animo = ?, ultima_interaccion = ? WHERE usuario_id = ?',
      [nuevoAnimo, ahora, Number(usuarioId)]
    );

    const filaNueva = await obtenerFila(db, usuarioId);
    const exp = await obtenerExpUsuario(db, usuarioId);

    return res.status(200).json({
      status: 'ok',
      mensaje: config.mensaje,
      reaccion: config.reaccion,
      ...formatear(filaNueva, exp),
    });
  } catch (error) {
    return manejarError(res, error, 'Error al interactuar con la mascota');
  }
};

exports.cambiarNombre = async (req, res) => {
  try {
    const usuarioId = req.usuario?.id;
    const nombre = String(req.body?.nombre || '').trim().slice(0, 60);

    if (!nombre) {
      return res.status(400).json({ status: 'error', mensaje: 'Escribe un nombre para tu mascota' });
    }

    await obtenerFila(db, usuarioId);
    await db.query('UPDATE mascota SET nombre = ? WHERE usuario_id = ?', [nombre, Number(usuarioId)]);

    const fila = await obtenerFila(db, usuarioId);
    const exp = await obtenerExpUsuario(db, usuarioId);

    return res.status(200).json({ status: 'ok', mensaje: 'Nombre actualizado', ...formatear(fila, exp) });
  } catch (error) {
    return manejarError(res, error, 'Error al cambiar el nombre');
  }
};
