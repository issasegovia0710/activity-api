const db = require('../config/db');
const { sumarExpUsuario } = require('../utils/progreso');
const { revisarMetaDiaria, metaParaRespuesta } = require('../utils/metasDia');
const { expDiaria, desgloseDiaria, armarDesglose, MONEDAS_POR_MISION } = require('../utils/juego');
const { obtenerBonosUsuario, sumarMonedas } = require('../utils/datosJuego');

const DIAS_VALIDOS = ['L', 'M', 'MI', 'J', 'V', 'S', 'D'];
const ZONA_HORARIA_APP = 'America/Mexico_City';

function obtenerPartesFechaEnZona(fecha = new Date()) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_HORARIA_APP,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);

  const mapa = {};

  for (const parte of partes) {
    if (parte.type !== 'literal') {
      mapa[parte.type] = parte.value;
    }
  }

  return mapa;
}

function obtenerFechaHoraServidorMexico(fecha = new Date()) {
  const partes = obtenerPartesFechaEnZona(fecha);

  return `${partes.year}-${partes.month}-${partes.day} ${partes.hour}:${partes.minute}:${partes.second}`;
}

const MAP_PRIORIDAD_ES_A_EN = {
  baja: 'low',
  media: 'medium',
  alta: 'high',
};

const MAP_PRIORIDAD_EN_A_ES = {
  low: 'baja',
  medium: 'media',
  high: 'alta',
};

function obtenerUsuarioId(req) {
  return req.usuario?.id || null;
}

function limpiarTexto(valor) {
  if (valor === undefined || valor === null) {
    return '';
  }

  return String(valor).trim();
}

function normalizarHora(valor) {
  const texto = limpiarTexto(valor);

  if (!texto) {
    return null;
  }

  const partes = texto.split(':');

  if (partes.length < 2) {
    return null;
  }

  const horas = Number(partes[0]);
  const minutos = Number(partes[1]);
  const segundos = partes.length >= 3 ? Number(partes[2]) : 0;

  if (
    Number.isNaN(horas) ||
    Number.isNaN(minutos) ||
    Number.isNaN(segundos) ||
    horas < 0 ||
    horas > 23 ||
    minutos < 0 ||
    minutos > 59 ||
    segundos < 0 ||
    segundos > 59
  ) {
    return null;
  }

  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
}

function horaParaRespuesta(valor) {
  const hora = normalizarHora(valor);

  if (!hora) {
    return '08:00';
  }

  return hora.slice(0, 5);
}

function normalizarDias(valor) {
  let lista = [];

  if (Array.isArray(valor)) {
    lista = valor;
  } else if (typeof valor === 'string') {
    const texto = valor.trim();

    if (!texto) {
      lista = [];
    } else {
      try {
        const parsed = JSON.parse(texto);

        if (Array.isArray(parsed)) {
          lista = parsed;
        } else {
          lista = texto.split(',');
        }
      } catch (_) {
        lista = texto.split(',');
      }
    }
  }

  const setDias = new Set();

  for (const item of lista) {
    const dia = String(item || '').trim().toUpperCase();

    if (DIAS_VALIDOS.includes(dia)) {
      setDias.add(dia);
    }
  }

  return DIAS_VALIDOS.filter((dia) => setDias.has(dia));
}

function parsearDiasDesdeBD(valor) {
  if (Array.isArray(valor)) {
    return normalizarDias(valor);
  }

  if (valor === undefined || valor === null) {
    return [];
  }

  if (typeof valor === 'object') {
    return normalizarDias(valor);
  }

  return normalizarDias(String(valor));
}

function normalizarPrioridad(valor) {
  const texto = limpiarTexto(valor).toLowerCase();

  if (!texto) {
    return 'medium';
  }

  if (MAP_PRIORIDAD_ES_A_EN[texto]) {
    return MAP_PRIORIDAD_ES_A_EN[texto];
  }

  if (texto === 'low' || texto === 'medium' || texto === 'high') {
    return texto;
  }

  return 'medium';
}

function prioridadParaRespuesta(valor) {
  const prioridad = normalizarPrioridad(valor);

  return MAP_PRIORIDAD_EN_A_ES[prioridad] || 'media';
}

function expPorPrioridad(prioridad) {
  const prioridadNormalizada = normalizarPrioridad(prioridad);

  if (prioridadNormalizada === 'low') {
    return 5;
  }

  if (prioridadNormalizada === 'high') {
    return 25;
  }

  return 15;
}

function normalizarBooleano(valor, fallback = true) {
  if (valor === undefined || valor === null || valor === '') {
    return fallback;
  }

  if (typeof valor === 'boolean') {
    return valor;
  }

  if (typeof valor === 'number') {
    return valor === 1;
  }

  const texto = String(valor).trim().toLowerCase();

  if (
    texto === '1' ||
    texto === 'true' ||
    texto === 'si' ||
    texto === 'sí' ||
    texto === 'activo' ||
    texto === 'activa'
  ) {
    return true;
  }

  if (
    texto === '0' ||
    texto === 'false' ||
    texto === 'no' ||
    texto === 'inactivo' ||
    texto === 'inactiva' ||
    texto === 'pausado' ||
    texto === 'pausada'
  ) {
    return false;
  }

  return fallback;
}

function obtenerCampo(body, nombres) {
  for (const nombre of nombres) {
    if (Object.prototype.hasOwnProperty.call(body, nombre)) {
      return body[nombre];
    }
  }

  return undefined;
}

function formatearActividadDiaria(row) {
  const dias = parsearDiasDesdeBD(row.repeat_days);

  return {
    id: Number(row.id),
    usuario_id: Number(row.user_id),

    nombre: row.name,
    descripcion: row.description,

    dias,
    hora: horaParaRespuesta(row.scheduled_time),

    prioridad: prioridadParaRespuesta(row.priority),
    valor_exp: Number(row.exp_value || 0),

    activa: Number(row.is_active || 0) === 1,

    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

async function buscarActividadDiariaPorIdYUsuario(id, usuarioId, connection = db) {
  const [resultados] = await connection.query(
    `
      SELECT
        id,
        user_id,
        name,
        description,
        repeat_days,
        scheduled_time,
        priority,
        exp_value,
        is_active,
        created_at,
        updated_at,
        deleted_at
      FROM daily_activities
      WHERE id = ?
        AND user_id = ?
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [
      Number(id),
      Number(usuarioId),
    ]
  );

  if (!resultados || resultados.length === 0) {
    return null;
  }

  return resultados[0];
}

exports.verActividadesDiariasDelUsuario = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);

    if (!usuarioId) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [resultados] = await db.query(
      `
        SELECT
          id,
          user_id,
          name,
          description,
          repeat_days,
          scheduled_time,
          priority,
          exp_value,
          is_active,
          created_at,
          updated_at
        FROM daily_activities
        WHERE user_id = ?
          AND deleted_at IS NULL
        ORDER BY is_active DESC, scheduled_time ASC, id DESC
      `,
      [Number(usuarioId)]
    );

    let actividades = resultados.map(formatearActividadDiaria);

    try {
      actividades = await adjuntarSubsDiarias(db, actividades, usuarioId);
    } catch (_) {
      // sin submisiones si la tabla aún no existe
    }

    return res.status(200).json({
      status: 'ok',
      total: actividades.length,
      actividades,
    });
  } catch (error) {
    console.error('Error al consultar actividades diarias:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar actividades diarias',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.verActividadDiariaPorId = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);
    const { id } = req.params;

    if (!usuarioId) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const actividad = await buscarActividadDiariaPorIdYUsuario(id, usuarioId);

    if (!actividad) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad diaria no encontrada',
      });
    }

    return res.status(200).json({
      status: 'ok',
      actividad: formatearActividadDiaria(actividad),
    });
  } catch (error) {
    console.error('Error al consultar actividad diaria:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar actividad diaria',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.agregarActividadDiaria = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);

    if (!usuarioId) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const nombre = limpiarTexto(obtenerCampo(req.body, ['nombre', 'name']));
    const descripcion = limpiarTexto(obtenerCampo(req.body, ['descripcion', 'description']));
    const diasRecibidos = obtenerCampo(req.body, ['dias', 'repeat_days', 'repeatDays']);
    const horaRecibida = obtenerCampo(req.body, ['hora', 'scheduled_time', 'scheduledTime']);
    const prioridadRecibida = obtenerCampo(req.body, ['prioridad', 'priority']);
    const valorExpRecibido = obtenerCampo(req.body, ['valor_exp', 'exp_value', 'expValue']);
    const activaRecibida = obtenerCampo(req.body, ['activa', 'is_active', 'isActive', 'active']);

    if (!nombre) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta el nombre de la actividad diaria',
      });
    }

    const dias = normalizarDias(diasRecibidos);

    if (dias.length === 0) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'Selecciona al menos un día válido',
        dias_validos: DIAS_VALIDOS,
      });
    }

    const hora = normalizarHora(horaRecibida);

    if (!hora) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'La hora no es válida. Usa formato HH:mm',
      });
    }

    const prioridad = normalizarPrioridad(prioridadRecibida);

    const valorExp =
      valorExpRecibido === undefined ||
      valorExpRecibido === null ||
      valorExpRecibido === '' ||
      Number.isNaN(Number(valorExpRecibido))
        ? expPorPrioridad(prioridad)
        : Number(valorExpRecibido);

    const activa = normalizarBooleano(activaRecibida, true);

    const [resultado] = await db.query(
      `
        INSERT INTO daily_activities (
          user_id,
          name,
          description,
          repeat_days,
          scheduled_time,
          priority,
          exp_value,
          is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        Number(usuarioId),
        nombre,
        descripcion || null,
        JSON.stringify(dias),
        hora,
        prioridad,
        valorExp,
        activa ? 1 : 0,
      ]
    );

    const actividadCreada = {
      id: resultado.insertId,
      user_id: Number(usuarioId),
      name: nombre,
      description: descripcion || null,
      repeat_days: dias,
      scheduled_time: hora,
      priority: prioridad,
      exp_value: valorExp,
      is_active: activa ? 1 : 0,
      created_at: null,
      updated_at: null,
    };

    const actividadRespuesta = formatearActividadDiaria(actividadCreada);

    // Submisiones opcionales al crear: { submisiones: ['Lavar', 'Secar'] }
    const subsNuevas = limpiarListaSubsDiaria(req.body?.submisiones);
    if (subsNuevas.length) {
      await insertarSubsDiaria(db, resultado.insertId, usuarioId, subsNuevas);
    }

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_diaria_creada', actividadRespuesta);
    }

    return res.status(201).json({
      status: 'ok',
      mensaje: 'Actividad diaria agregada correctamente',
      id: resultado.insertId,
      actividad: actividadRespuesta,
    });
  } catch (error) {
    console.error('Error al agregar actividad diaria:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al agregar actividad diaria',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.editarActividadDiaria = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = obtenerUsuarioId(req);
    const { id } = req.params;

    if (!usuarioId) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const actividadPrevia = await buscarActividadDiariaPorIdYUsuario(
      id,
      usuarioId,
      connection
    );

    if (!actividadPrevia) {
      await connection.rollback();

      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad diaria no encontrada',
      });
    }

    const nombreRecibido = obtenerCampo(req.body, ['nombre', 'name']);
    const descripcionRecibida = obtenerCampo(req.body, ['descripcion', 'description']);
    const diasRecibidos = obtenerCampo(req.body, ['dias', 'repeat_days', 'repeatDays']);
    const horaRecibida = obtenerCampo(req.body, ['hora', 'scheduled_time', 'scheduledTime']);
    const prioridadRecibida = obtenerCampo(req.body, ['prioridad', 'priority']);
    const valorExpRecibido = obtenerCampo(req.body, ['valor_exp', 'exp_value', 'expValue']);
    const activaRecibida = obtenerCampo(req.body, ['activa', 'is_active', 'isActive', 'active']);

    const nombre =
      nombreRecibido === undefined
        ? actividadPrevia.name
        : limpiarTexto(nombreRecibido);

    if (!nombre) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta el nombre de la actividad diaria',
      });
    }

    const descripcion =
      descripcionRecibida === undefined
        ? actividadPrevia.description
        : limpiarTexto(descripcionRecibida) || null;

    const dias =
      diasRecibidos === undefined
        ? parsearDiasDesdeBD(actividadPrevia.repeat_days)
        : normalizarDias(diasRecibidos);

    if (dias.length === 0) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Selecciona al menos un día válido',
        dias_validos: DIAS_VALIDOS,
      });
    }

    const hora =
      horaRecibida === undefined
        ? normalizarHora(actividadPrevia.scheduled_time)
        : normalizarHora(horaRecibida);

    if (!hora) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'La hora no es válida. Usa formato HH:mm',
      });
    }

    const prioridad =
      prioridadRecibida === undefined
        ? normalizarPrioridad(actividadPrevia.priority)
        : normalizarPrioridad(prioridadRecibida);

    const valorExp =
      valorExpRecibido === undefined ||
      valorExpRecibido === null ||
      valorExpRecibido === ''
        ? Number(actividadPrevia.exp_value || expPorPrioridad(prioridad))
        : Number(valorExpRecibido);

    if (Number.isNaN(valorExp)) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'valor_exp debe ser numérico',
      });
    }

    const activa =
      activaRecibida === undefined
        ? Number(actividadPrevia.is_active || 0) === 1
        : normalizarBooleano(
            activaRecibida,
            Number(actividadPrevia.is_active || 0) === 1
          );

    const [resultado] = await connection.query(
      `
        UPDATE daily_activities
        SET
          name = ?,
          description = ?,
          repeat_days = ?,
          scheduled_time = ?,
          priority = ?,
          exp_value = ?,
          is_active = ?
        WHERE id = ?
          AND user_id = ?
          AND deleted_at IS NULL
      `,
      [
        nombre,
        descripcion,
        JSON.stringify(dias),
        hora,
        prioridad,
        valorExp,
        activa ? 1 : 0,
        Number(id),
        Number(usuarioId),
      ]
    );

    const actividadActualizada = {
      ...actividadPrevia,
      id: Number(id),
      user_id: Number(usuarioId),
      name: nombre,
      description: descripcion,
      repeat_days: dias,
      scheduled_time: hora,
      priority: prioridad,
      exp_value: valorExp,
      is_active: activa ? 1 : 0,
    };

    // Si mandan la lista de submisiones, se deja exactamente así (agrega, renombra y quita).
    if (Array.isArray(req.body?.submisiones)) {
      await sincronizarSubsDiaria(connection, id, usuarioId, req.body.submisiones);
    }

    await connection.commit();

    let actividadRespuesta = formatearActividadDiaria(actividadActualizada);

    try {
      [actividadRespuesta] = await adjuntarSubsDiarias(db, [actividadRespuesta], usuarioId);
    } catch (_) {
      // sin submisiones si la tabla aún no existe
    }

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_diaria_editada', actividadRespuesta);
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividad diaria editada correctamente',
      actividad: actividadRespuesta,
      affectedRows: resultado.affectedRows,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al editar actividad diaria:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al editar actividad diaria',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.cambiarEstadoActividadDiaria = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = obtenerUsuarioId(req);
    const { id } = req.params;

    if (!usuarioId) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const actividadPrevia = await buscarActividadDiariaPorIdYUsuario(
      id,
      usuarioId,
      connection
    );

    if (!actividadPrevia) {
      await connection.rollback();

      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad diaria no encontrada',
      });
    }

    const activaRecibida = obtenerCampo(req.body, [
      'activa',
      'is_active',
      'isActive',
      'active',
    ]);

    const activaActual = Number(actividadPrevia.is_active || 0) === 1;

    const activaNueva =
      activaRecibida === undefined
        ? !activaActual
        : normalizarBooleano(activaRecibida, activaActual);

    const [resultado] = await connection.query(
      `
        UPDATE daily_activities
        SET is_active = ?
        WHERE id = ?
          AND user_id = ?
          AND deleted_at IS NULL
      `,
      [
        activaNueva ? 1 : 0,
        Number(id),
        Number(usuarioId),
      ]
    );

    const actividadActualizada = {
      ...actividadPrevia,
      is_active: activaNueva ? 1 : 0,
    };

    await connection.commit();

    const actividadRespuesta = formatearActividadDiaria(actividadActualizada);

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_diaria_estado_editado', actividadRespuesta);
      io.emit('actividad_diaria_editada', actividadRespuesta);
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: activaNueva
        ? 'Actividad diaria activada correctamente'
        : 'Actividad diaria pausada correctamente',
      actividad: actividadRespuesta,
      affectedRows: resultado.affectedRows,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al cambiar estado de actividad diaria:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al cambiar estado de actividad diaria',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.eliminarActividadDiaria = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);
    const { id } = req.params;

    if (!usuarioId) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [resultado] = await db.query(
      `
        UPDATE daily_activities
        SET deleted_at = NOW(),
            is_active = 0
        WHERE id = ?
          AND user_id = ?
          AND deleted_at IS NULL
      `,
      [
        Number(id),
        Number(usuarioId),
      ]
    );

    if (resultado.affectedRows === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad diaria no encontrada',
      });
    }

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_diaria_eliminada', {
        id: Number(id),
        usuario_id: Number(usuarioId),
      });
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividad diaria eliminada correctamente',
      id: Number(id),
    });
  } catch (error) {
    console.error('Error al eliminar actividad diaria:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al eliminar actividad diaria',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

function obtenerFechaHoyMysql() {
  const partes = obtenerPartesFechaEnZona(new Date());

  return `${partes.year}-${partes.month}-${partes.day}`;
}

function obtenerCodigoDiaHoy() {
  const partes = obtenerPartesFechaEnZona(new Date());

  const mapaDias = {
    Sun: 'D',
    Mon: 'L',
    Tue: 'M',
    Wed: 'MI',
    Thu: 'J',
    Fri: 'V',
    Sat: 'S',
  };

  return mapaDias[partes.weekday] || 'L';
}

function normalizarFechaHoraMysql(valor) {
  if (!valor) {
    return null;
  }

  if (typeof valor === 'string') {
    const texto = valor.trim();

    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(texto)) {
      return texto;
    }

    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(texto)) {
      const fechaIso = new Date(texto);

      if (!Number.isNaN(fechaIso.getTime())) {
        return obtenerFechaHoraServidorMexico(fechaIso);
      }
    }
  }

  const fecha = valor instanceof Date ? valor : new Date(valor);

  if (Number.isNaN(fecha.getTime())) {
    return null;
  }

  return obtenerFechaHoraServidorMexico(fecha);
}

function formatearActividadDiariaHoy(row) {
  const actividad = formatearActividadDiaria(row);

  return {
    ...actividad,
    completada_hoy: row.log_id !== null && row.log_id !== undefined,
    completed_at: row.completed_at ? normalizarFechaHoraMysql(row.completed_at) : null,
    exp_awarded: row.exp_awarded === null || row.exp_awarded === undefined
      ? null
      : Number(row.exp_awarded),
  };
}

exports.verActividadesDiariasDeHoy = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);

    if (!usuarioId) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const fechaHoy = obtenerFechaHoyMysql();
    const diaHoy = obtenerCodigoDiaHoy();

    const [resultados] = await db.query(
      `
        SELECT
          da.id,
          da.user_id,
          da.name,
          da.description,
          da.repeat_days,
          da.scheduled_time,
          da.priority,
          da.exp_value,
          da.is_active,
          da.created_at,
          da.updated_at,
          dal.id AS log_id,
          dal.completed_at,
          dal.exp_awarded
        FROM daily_activities da
        LEFT JOIN daily_activity_logs dal
          ON dal.daily_activity_id = da.id
          AND dal.user_id = da.user_id
          AND dal.completed_date = ?
        WHERE da.user_id = ?
          AND da.deleted_at IS NULL
          AND da.is_active = 1
          AND JSON_CONTAINS(da.repeat_days, JSON_QUOTE(?))
        ORDER BY da.scheduled_time ASC, da.id DESC
      `,
      [
        fechaHoy,
        Number(usuarioId),
        diaHoy,
      ]
    );

    let actividades = resultados.map(formatearActividadDiariaHoy);

    try {
      actividades = await adjuntarSubsDiarias(db, actividades, usuarioId);
    } catch (errorSubs) {
      // Si la tabla de submisiones aún no existe, se manda la lista sin ellas.
      console.error('No se pudieron leer submisiones de vida diaria:', errorSubs.message);
    }

    return res.status(200).json({
      status: 'ok',
      fecha: fechaHoy,
      dia: diaHoy,
      server_time: obtenerFechaHoraServidorMexico(),
      server_timezone: ZONA_HORARIA_APP,
      total: actividades.length,
      actividades,
    });
  } catch (error) {
    console.error('Error al consultar actividades diarias de hoy:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar actividades diarias de hoy',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

// ============================================================
// Completar una vida diaria (lo usan el botón y las submisiones)
// ============================================================

function errorDiaria(status, mensaje, extra = {}) {
  const error = new Error(mensaje);
  error.status = status;
  error.extra = extra;
  return error;
}

/**
 * Completa la vida diaria de hoy dentro de una transacción ya abierta.
 * Lanza errores con .status (400/404/409) si no se puede.
 */
async function completarDiariaInterna(connection, usuarioId, actividadPrevia) {
  if (!actividadPrevia) throw errorDiaria(404, 'Actividad diaria no encontrada');

  if (Number(actividadPrevia.is_active || 0) !== 1) {
    throw errorDiaria(400, 'Esta actividad diaria está pausada');
  }

  const id = Number(actividadPrevia.id);
  const fechaHoy = obtenerFechaHoyMysql();
  const diaHoy = obtenerCodigoDiaHoy();
  const diasActividad = parsearDiasDesdeBD(actividadPrevia.repeat_days);

  if (!diasActividad.includes(diaHoy)) {
    throw errorDiaria(400, 'Esta misión diaria no corresponde al día de hoy', {
      dia_hoy: diaHoy,
      dias_actividad: diasActividad,
    });
  }

  const [logsPrevios] = await connection.query(
    `
      SELECT id
      FROM daily_activity_logs
      WHERE daily_activity_id = ?
        AND user_id = ?
        AND completed_date = ?
      LIMIT 1
    `,
    [id, Number(usuarioId), fechaHoy]
  );

  if (logsPrevios && logsPrevios.length > 0) {
    throw errorDiaria(409, 'Esta misión diaria ya fue completada hoy');
  }

  const bonos = await obtenerBonosUsuario(connection, usuarioId);
  const expBase = Number(actividadPrevia.exp_value || 0);
  const expGanada = expDiaria(expBase, bonos);
  const fechaHoraCompletada = obtenerFechaHoraServidorMexico();

  const [resultadoLog] = await connection.query(
    `
      INSERT INTO daily_activity_logs (
        daily_activity_id,
        user_id,
        completed_date,
        completed_at,
        exp_awarded
      ) VALUES (?, ?, ?, ?, ?)
    `,
    [id, Number(usuarioId), fechaHoy, fechaHoraCompletada, expGanada]
  );

  // Guarda las monedas del registro (si la columna nueva todavía no existe, no pasa nada).
  try {
    await connection.query('UPDATE daily_activity_logs SET coins_awarded = ? WHERE id = ?', [
      MONEDAS_POR_MISION,
      resultadoLog.insertId,
    ]);
  } catch (_) {
    // columna pendiente de migrar
  }

  // Al completar la diaria, sus submisiones de hoy quedan marcadas.
  try {
    await connection.query(
      `
        INSERT IGNORE INTO daily_subactividades_log (sub_id, user_id, fecha, completed_at)
        SELECT ds.id, ds.user_id, ?, ?
        FROM daily_subactividades ds
        WHERE ds.daily_activity_id = ?
          AND ds.user_id = ?
      `,
      [fechaHoy, fechaHoraCompletada, id, Number(usuarioId)]
    );
  } catch (_) {
    // tabla de submisiones pendiente de crear
  }

  let progreso = await sumarExpUsuario(connection, usuarioId, expGanada);

  // Desde la 2.1.2 la vida diaria también da monedas.
  await sumarMonedas(connection, usuarioId, MONEDAS_POR_MISION);

  // Meta de misiones: cada 15 completadas = +500 XP y +2 monedas (no se reinicia por día).
  const metaDia = await revisarMetaDiaria(connection, usuarioId);
  if (metaDia.progresoUsuario) {
    progreso = {
      ...metaDia.progresoUsuario,
      subioNivel: progreso.subioNivel || metaDia.progresoUsuario.subioNivel,
    };
  }

  const actividadRespuesta = {
    ...formatearActividadDiaria(actividadPrevia),
    completada_hoy: true,
    completed_at: fechaHoraCompletada,
    exp_awarded: expGanada,
  };

  return {
    log_id: resultadoLog.insertId,
    fecha: fechaHoy,
    dia: diaHoy,
    server_time: obtenerFechaHoraServidorMexico(),
    server_timezone: ZONA_HORARIA_APP,
    exp_base: expBase,
    exp_ganada: expGanada,
    bono_mascota_porcentaje: bonos.porcentaje_nivel,
    meta_dia: metaParaRespuesta(metaDia),
    monedas_ganadas: MONEDAS_POR_MISION,
    desglose: armarDesglose({
      lineas: desgloseDiaria(expBase, bonos),
      monedasMision: MONEDAS_POR_MISION,
      meta: metaDia,
      tipo: 'diaria',
    }),
    actividad: actividadRespuesta,
    usuario: progreso.usuario || null,
    nivel_info: progreso.nivelInfo,
    subio_nivel: progreso.subioNivel,
  };
}

function avisarSocketDiaria(req, resultado) {
  const io = req.app && req.app.get ? req.app.get('socketio') : null;

  if (io) {
    io.emit('actividad_diaria_completada_hoy', {
      actividad: resultado.actividad,
      usuario: resultado.usuario,
    });
  }
}

exports.completarActividadDiariaHoy = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = obtenerUsuarioId(req);
    const { id } = req.params;

    if (!usuarioId) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const actividadPrevia = await buscarActividadDiariaPorIdYUsuario(id, usuarioId, connection);
    const resultado = await completarDiariaInterna(connection, usuarioId, actividadPrevia);

    await connection.commit();

    avisarSocketDiaria(req, resultado);

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Misión diaria completada correctamente',
      ...resultado,
    });
  } catch (error) {
    await connection.rollback();

    if (error.status) {
      return res.status(error.status).json({ status: 'error', mensaje: error.message, ...(error.extra || {}) });
    }

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        status: 'error',
        mensaje: 'Esta misión diaria ya fue completada hoy',
      });
    }

    console.error('Error al completar actividad diaria de hoy:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al completar actividad diaria de hoy',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

// ============================================================
// SUBMISIONES DE LA VIDA DIARIA
// Cada día empiezan sin marcar; cuando marcas todas, la diaria se completa sola.
// ============================================================

function limpiarNombreSub(valor) {
  return String(valor || '').trim().slice(0, 200);
}

function limpiarListaSubsDiaria(valor) {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((v) => limpiarNombreSub(typeof v === 'object' && v !== null ? v.nombre : v))
    .filter(Boolean)
    .slice(0, 50);
}

async function obtenerSubsDiaria(conexion, dailyId, usuarioId, fecha = obtenerFechaHoyMysql()) {
  const [rows] = await conexion.query(
    `
      SELECT
        ds.id,
        ds.nombre,
        ds.orden,
        dsl.id AS log_id,
        dsl.completed_at
      FROM daily_subactividades ds
      LEFT JOIN daily_subactividades_log dsl
        ON dsl.sub_id = ds.id
        AND dsl.fecha = ?
      WHERE ds.daily_activity_id = ?
        AND ds.user_id = ?
      ORDER BY ds.orden ASC, ds.id ASC
    `,
    [fecha, Number(dailyId), Number(usuarioId)]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    nombre: r.nombre,
    orden: Number(r.orden || 0),
    completada: r.log_id !== null && r.log_id !== undefined,
    fecha_completada: r.completed_at ? normalizarFechaHoraMysql(r.completed_at) : null,
  }));
}

// Agrega submisiones a varias diarias de golpe (para la lista de hoy).
async function adjuntarSubsDiarias(conexion, actividades, usuarioId) {
  if (!actividades.length) return actividades;

  const ids = actividades.map((a) => Number(a.id));
  const fecha = obtenerFechaHoyMysql();

  const [rows] = await conexion.query(
    `
      SELECT
        ds.id,
        ds.daily_activity_id,
        ds.nombre,
        ds.orden,
        dsl.id AS log_id
      FROM daily_subactividades ds
      LEFT JOIN daily_subactividades_log dsl
        ON dsl.sub_id = ds.id
        AND dsl.fecha = ?
      WHERE ds.daily_activity_id IN (?)
        AND ds.user_id = ?
      ORDER BY ds.orden ASC, ds.id ASC
    `,
    [fecha, ids, Number(usuarioId)]
  );

  const porDiaria = new Map();
  for (const r of rows) {
    const lista = porDiaria.get(Number(r.daily_activity_id)) || [];
    lista.push({
      id: Number(r.id),
      nombre: r.nombre,
      orden: Number(r.orden || 0),
      completada: r.log_id !== null && r.log_id !== undefined,
    });
    porDiaria.set(Number(r.daily_activity_id), lista);
  }

  return actividades.map((a) => {
    const subs = porDiaria.get(Number(a.id)) || [];
    return {
      ...a,
      submisiones: subs,
      submisiones_total: subs.length,
      submisiones_completadas: subs.filter((s) => s.completada).length,
    };
  });
}

async function insertarSubsDiaria(conexion, dailyId, usuarioId, nombres) {
  const [maxRows] = await conexion.query(
    'SELECT COALESCE(MAX(orden), 0) AS maximo FROM daily_subactividades WHERE daily_activity_id = ? AND user_id = ?',
    [Number(dailyId), Number(usuarioId)]
  );

  let orden = Number(maxRows?.[0]?.maximo || 0);

  for (const nombre of nombres) {
    orden += 1;
    await conexion.query(
      'INSERT INTO daily_subactividades (daily_activity_id, user_id, nombre, orden) VALUES (?, ?, ?, ?)',
      [Number(dailyId), Number(usuarioId), nombre, orden]
    );
  }
}

/**
 * Deja las submisiones de una diaria igual a la lista recibida:
 * [{ id, nombre }] actualiza, [{ nombre }] o 'texto' agrega, y las que no vengan se borran.
 */
async function sincronizarSubsDiaria(conexion, dailyId, usuarioId, lista) {
  const [actuales] = await conexion.query(
    'SELECT id FROM daily_subactividades WHERE daily_activity_id = ? AND user_id = ?',
    [Number(dailyId), Number(usuarioId)]
  );
  const idsActuales = new Set(actuales.map((r) => Number(r.id)));

  const limpia = (Array.isArray(lista) ? lista : [])
    .map((item) => {
      if (item && typeof item === 'object') {
        return { id: Number(item.id) || null, nombre: limpiarNombreSub(item.nombre) };
      }
      return { id: null, nombre: limpiarNombreSub(item) };
    })
    .filter((item) => item.nombre)
    .slice(0, 50);

  const idsQueQuedan = new Set(limpia.filter((i) => i.id && idsActuales.has(i.id)).map((i) => i.id));

  for (const idViejo of idsActuales) {
    if (!idsQueQuedan.has(idViejo)) {
      await conexion.query('DELETE FROM daily_subactividades WHERE id = ? AND user_id = ?', [idViejo, Number(usuarioId)]);
    }
  }

  let orden = 0;
  for (const item of limpia) {
    orden += 1;
    if (item.id && idsActuales.has(item.id)) {
      await conexion.query('UPDATE daily_subactividades SET nombre = ?, orden = ? WHERE id = ? AND user_id = ?', [
        item.nombre,
        orden,
        item.id,
        Number(usuarioId),
      ]);
    } else {
      await conexion.query(
        'INSERT INTO daily_subactividades (daily_activity_id, user_id, nombre, orden) VALUES (?, ?, ?, ?)',
        [Number(dailyId), Number(usuarioId), item.nombre, orden]
      );
    }
  }
}

async function diariaCompletadaHoy(conexion, dailyId, usuarioId) {
  const [rows] = await conexion.query(
    'SELECT id FROM daily_activity_logs WHERE daily_activity_id = ? AND user_id = ? AND completed_date = ? LIMIT 1',
    [Number(dailyId), Number(usuarioId), obtenerFechaHoyMysql()]
  );
  return rows.length > 0;
}

async function responderSubsDiaria(res, mensaje, dailyId, usuarioId, completado = null) {
  const submisiones = await obtenerSubsDiaria(db, dailyId, usuarioId);
  const completadaHoy = completado ? true : await diariaCompletadaHoy(db, dailyId, usuarioId);

  return res.status(200).json({
    status: 'ok',
    mensaje: completado ? '¡Completaste todas las submisiones! La vida diaria quedó cumplida.' : mensaje,
    daily_activity_id: Number(dailyId),
    submisiones,
    submisiones_total: submisiones.length,
    submisiones_completadas: submisiones.filter((s) => s.completada).length,
    completada_hoy: completadaHoy,
    mision_completada: Boolean(completado),
    ...(completado || {}),
  });
}

async function buscarSubDiaria(conexion, subId, usuarioId, bloquear = false) {
  const [rows] = await conexion.query(
    `SELECT * FROM daily_subactividades WHERE id = ? AND user_id = ? LIMIT 1 ${bloquear ? 'FOR UPDATE' : ''}`,
    [Number(subId), Number(usuarioId)]
  );
  return rows[0] || null;
}

// Si ya están todas marcadas hoy y la diaria toca hoy, se completa sola.
async function revisarAutoCompletadoDiaria(connection, usuarioId, dailyId) {
  const actividad = await buscarActividadDiariaPorIdYUsuario(dailyId, usuarioId, connection);
  if (!actividad || Number(actividad.is_active || 0) !== 1) return null;

  if (!parsearDiasDesdeBD(actividad.repeat_days).includes(obtenerCodigoDiaHoy())) return null;
  if (await diariaCompletadaHoy(connection, dailyId, usuarioId)) return null;

  const subs = await obtenerSubsDiaria(connection, dailyId, usuarioId);
  if (!subs.length || subs.some((s) => !s.completada)) return null;

  return completarDiariaInterna(connection, usuarioId, actividad);
}

// GET /api/actividades/diarias/:id/submisiones
exports.verSubmisionesDiaria = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);
    const actividad = await buscarActividadDiariaPorIdYUsuario(req.params.id, usuarioId, db);

    if (!actividad) {
      return res.status(404).json({ status: 'error', mensaje: 'Actividad diaria no encontrada' });
    }

    return responderSubsDiaria(res, 'Submisiones de hoy', actividad.id, usuarioId);
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'Error al leer submisiones', detalle: error.message });
  }
};

// POST /api/actividades/diarias/:id/submisiones  { nombre } o { submisiones: [...] }
exports.agregarSubmisionDiaria = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);
    const actividad = await buscarActividadDiariaPorIdYUsuario(req.params.id, usuarioId, db);

    if (!actividad) {
      return res.status(404).json({ status: 'error', mensaje: 'Actividad diaria no encontrada' });
    }

    const nombres = req.body?.submisiones
      ? limpiarListaSubsDiaria(req.body.submisiones)
      : [limpiarNombreSub(req.body?.nombre)].filter(Boolean);

    if (!nombres.length) {
      return res.status(400).json({ status: 'error', mensaje: 'Escribe el nombre de la submisión' });
    }

    await insertarSubsDiaria(db, actividad.id, usuarioId, nombres);

    return responderSubsDiaria(res, 'Submisión agregada', actividad.id, usuarioId);
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'Error al agregar submisión', detalle: error.message });
  }
};

// PUT /api/actividades/diarias/submisiones/:subId  { nombre?, completada? }
exports.editarSubmisionDiaria = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = obtenerUsuarioId(req);
    const sub = await buscarSubDiaria(connection, req.params.subId, usuarioId, true);

    if (!sub) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', mensaje: 'Submisión no encontrada' });
    }

    const dailyId = Number(sub.daily_activity_id);
    const fechaHoy = obtenerFechaHoyMysql();

    if (req.body?.nombre !== undefined) {
      const nombre = limpiarNombreSub(req.body.nombre);
      if (!nombre) {
        await connection.rollback();
        return res.status(400).json({ status: 'error', mensaje: 'El nombre no puede quedar vacío' });
      }
      await connection.query('UPDATE daily_subactividades SET nombre = ? WHERE id = ?', [nombre, Number(sub.id)]);
    }

    let completado = null;

    if (req.body?.completada !== undefined) {
      const marcar =
        req.body.completada === true || req.body.completada === 1 || req.body.completada === '1' || req.body.completada === 'true';

      if (await diariaCompletadaHoy(connection, dailyId, usuarioId)) {
        await connection.rollback();
        return res.status(409).json({ status: 'error', mensaje: 'Esta vida diaria ya se cumplió hoy' });
      }

      if (marcar) {
        await connection.query(
          'INSERT IGNORE INTO daily_subactividades_log (sub_id, user_id, fecha, completed_at) VALUES (?, ?, ?, ?)',
          [Number(sub.id), Number(usuarioId), fechaHoy, obtenerFechaHoraServidorMexico()]
        );
        completado = await revisarAutoCompletadoDiaria(connection, usuarioId, dailyId);
      } else {
        await connection.query('DELETE FROM daily_subactividades_log WHERE sub_id = ? AND fecha = ?', [
          Number(sub.id),
          fechaHoy,
        ]);
      }
    }

    await connection.commit();

    if (completado) avisarSocketDiaria(req, completado);

    return responderSubsDiaria(res, 'Submisión actualizada', dailyId, usuarioId, completado);
  } catch (error) {
    await connection.rollback();

    if (error.status) {
      return res.status(error.status).json({ status: 'error', mensaje: error.message, ...(error.extra || {}) });
    }

    return res.status(500).json({ status: 'error', mensaje: 'Error al editar submisión', detalle: error.message });
  } finally {
    connection.release();
  }
};

// DELETE /api/actividades/diarias/submisiones/:subId
exports.eliminarSubmisionDiaria = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuarioId = obtenerUsuarioId(req);
    const sub = await buscarSubDiaria(connection, req.params.subId, usuarioId, true);

    if (!sub) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', mensaje: 'Submisión no encontrada' });
    }

    const dailyId = Number(sub.daily_activity_id);

    await connection.query('DELETE FROM daily_subactividades WHERE id = ? AND user_id = ?', [Number(sub.id), Number(usuarioId)]);

    // Si las que quedan ya estaban todas marcadas, se completa sola.
    const completado = await revisarAutoCompletadoDiaria(connection, usuarioId, dailyId);

    await connection.commit();

    if (completado) avisarSocketDiaria(req, completado);

    return responderSubsDiaria(res, 'Submisión eliminada', dailyId, usuarioId, completado);
  } catch (error) {
    await connection.rollback();
    return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar submisión', detalle: error.message });
  } finally {
    connection.release();
  }
};

// PUT /api/actividades/diarias/:id/descripcion  { descripcion }  (notas)
exports.editarDescripcionDiaria = async (req, res) => {
  try {
    const usuarioId = obtenerUsuarioId(req);
    const actividad = await buscarActividadDiariaPorIdYUsuario(req.params.id, usuarioId, db);

    if (!actividad) {
      return res.status(404).json({ status: 'error', mensaje: 'Actividad diaria no encontrada' });
    }

    const descripcion = String(req.body?.descripcion || '').trim() || null;

    await db.query('UPDATE daily_activities SET description = ? WHERE id = ? AND user_id = ?', [
      descripcion,
      Number(actividad.id),
      Number(usuarioId),
    ]);

    return res.status(200).json({ status: 'ok', mensaje: 'Notas guardadas', descripcion });
  } catch (error) {
    return res.status(500).json({ status: 'error', mensaje: 'Error al guardar notas', detalle: error.message });
  }
};

exports._internos = { completarDiariaInterna, adjuntarSubsDiarias, insertarSubsDiaria, limpiarListaSubsDiaria, sincronizarSubsDiaria };