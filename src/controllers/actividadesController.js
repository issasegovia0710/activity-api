const db = require('../config/db');
const {
  ZONA_HORARIA_APP,
  fechaHoraMexico,
  fechaHoyMexico,
  sumarDiasAFechaTexto,
} = require('../utils/tiempo');
const { codigoDiaMexico } = require('../utils/dias');
const { sumarExpUsuario } = require('../utils/progreso');
const { revisarMetaDiaria, estadoMetaDiaria, metaParaRespuesta } = require('../utils/metasDia');
const { registrarActividad } = require('../utils/push');
const { expMision, desgloseMision, armarDesglose, MONEDAS_POR_MISION } = require('../utils/juego');
const { obtenerBonosUsuario, obtenerJuego, sumarMonedas } = require('../utils/datosJuego');

const DIAS_ORDEN = ['D', 'L', 'M', 'MI', 'J', 'V', 'S'];
const DIAS_TODOS = ['L', 'M', 'MI', 'J', 'V', 'S', 'D'];
const DIAS_LV = ['L', 'M', 'MI', 'J', 'V'];
const DIAS_SD = ['S', 'D'];

function normalizarHora(hora) {
  const horaTexto = String(hora || '').trim();

  if (!horaTexto) {
    return null;
  }

  const partes = horaTexto.split(':');

  if (partes.length < 2) {
    return null;
  }

  const horas = Number(partes[0]);
  const minutos = Number(partes[1]);

  if (
    Number.isNaN(horas) ||
    Number.isNaN(minutos) ||
    horas < 0 ||
    horas > 23 ||
    minutos < 0 ||
    minutos > 59
  ) {
    return null;
  }

  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}`;
}

function crearFechaLocal(year, month, day, hours, minutes, seconds = 0) {
  const fecha = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
    Number(seconds),
    0
  );

  if (Number.isNaN(fecha.getTime())) {
    return null;
  }

  return fecha;
}

function fechaMysqlADate(valor) {
  if (!valor) {
    return null;
  }

  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) {
      return null;
    }

    return valor;
  }

  const textoOriginal = String(valor).trim();

  if (!textoOriginal) {
    return null;
  }

  const texto = textoOriginal.replace('T', ' ').replace('Z', '').trim();

  const matchMysql = texto.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/
  );

  if (matchMysql) {
    return crearFechaLocal(
      matchMysql[1],
      matchMysql[2],
      matchMysql[3],
      matchMysql[4],
      matchMysql[5],
      matchMysql[6] || 0
    );
  }

  const matchDateOnly = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (matchDateOnly) {
    return crearFechaLocal(
      matchDateOnly[1],
      matchDateOnly[2],
      matchDateOnly[3],
      0,
      0,
      0
    );
  }

  const fecha = new Date(textoOriginal);

  if (Number.isNaN(fecha.getTime())) {
    return null;
  }

  return fecha;
}

function normalizarFechaMysql(valor) {
  const fecha = fechaMysqlADate(valor);

  if (!fecha) {
    return null;
  }

  const year = fecha.getFullYear();
  const month = String(fecha.getMonth() + 1).padStart(2, '0');
  const day = String(fecha.getDate()).padStart(2, '0');
  const hours = String(fecha.getHours()).padStart(2, '0');
  const minutes = String(fecha.getMinutes()).padStart(2, '0');
  const seconds = String(fecha.getSeconds()).padStart(2, '0');

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

function sumarHoras(fechaInicio, duracionHoras) {
  const fecha = fechaMysqlADate(fechaInicio);

  if (!fecha) {
    return null;
  }

  const duracion = Number(duracionHoras);

  if (Number.isNaN(duracion) || duracion <= 0) {
    return normalizarFechaMysql(fecha);
  }

  const minutos = Math.round(duracion * 60);

  fecha.setMinutes(fecha.getMinutes() + minutos);

  return normalizarFechaMysql(fecha);
}

function sumarUnaHora(fechaBase) {
  const fecha = fechaMysqlADate(fechaBase);

  if (!fecha) {
    return null;
  }

  fecha.setHours(fecha.getHours() + 1);

  return normalizarFechaMysql(fecha);
}

function leerAuxiliar(auxiliar) {
  if (!auxiliar) {
    return {};
  }

  try {
    const parsed = JSON.parse(auxiliar);

    if (parsed && typeof parsed === 'object') {
      return parsed;
    }

    return {};
  } catch (error) {
    return {};
  }
}

function crearAuxiliarPendiente(actividad, fechaFin) {
  const esAutoacompletable = Number(actividad.actividad_autoacompletable || 0) === 1;

  if (!esAutoacompletable) {
    return null;
  }

  const penalizacion = Math.ceil(Number(actividad.valor_exp || 0) / 2);
  const limiteAutoacompletado = fechaFin ? sumarUnaHora(fechaFin) : null;

  return JSON.stringify({
    autoacompletada: true,
    cumplida: null,
    fecha_autoacompletado: null,
    fecha_cumplimiento: null,
    penalizacion_xp: penalizacion,
    limite_autoacompletado: limiteAutoacompletado,
  });
}

function crearAuxiliarCumplida(actividad, auxiliarActual = {}) {
  const esAutoacompletable = Number(actividad.actividad_autoacompletable || 0) === 1;

  if (!esAutoacompletable) {
    return actividad.auxiliar || null;
  }

  const penalizacion = Math.ceil(Number(actividad.valor_exp || 0) / 2);
  const limiteAutoacompletado =
    auxiliarActual.limite_autoacompletado ||
    (actividad.fecha_fin ? sumarUnaHora(actividad.fecha_fin) : null);

  return JSON.stringify({
    ...auxiliarActual,
    autoacompletada: true,
    cumplida: true,
    fecha_cumplimiento: normalizarFechaMysql(new Date()),
    penalizacion_xp: auxiliarActual.penalizacion_xp || penalizacion,
    limite_autoacompletado: limiteAutoacompletado,
  });
}

function obtenerCodigoDia(fecha) {
  const f = fechaMysqlADate(fecha);

  if (!f) {
    return null;
  }

  return DIAS_ORDEN[f.getDay()];
}

function obtenerHoraDeFecha(fecha) {
  const f = fechaMysqlADate(fecha);

  if (!f) {
    return '08:00';
  }

  const horas = String(f.getHours()).padStart(2, '0');
  const minutos = String(f.getMinutes()).padStart(2, '0');

  return `${horas}:${minutos}`;
}

function aplicarHoraAFecha(fechaBase, horaTexto) {
  const horaNormalizada = normalizarHora(horaTexto);

  if (!horaNormalizada) {
    return null;
  }

  const fecha = fechaMysqlADate(fechaBase);

  if (!fecha) {
    return null;
  }

  const [horas, minutos] = horaNormalizada.split(':').map(Number);

  fecha.setHours(horas, minutos, 0, 0);

  return fecha;
}

function parsearDiasPersonalizados(repetecion) {
  if (!repetecion) {
    return [];
  }

  return String(repetecion)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const partes = item.split('-');

      return {
        dia: String(partes[0] || '').trim(),
        hora: normalizarHora(partes[1]),
      };
    })
    .filter((item) => item.dia && item.hora);
}

function obtenerDiasPermitidosPorRepeticion(repetecion) {
  const texto = String(repetecion || '').trim().toLowerCase();

  if (texto === 'diario') {
    return DIAS_TODOS;
  }

  if (texto === 'lunes a viernes') {
    return DIAS_LV;
  }

  if (texto === 'sabado domingo' || texto === 'sábado domingo') {
    return DIAS_SD;
  }

  return null;
}

function buscarProximaFechaDesdeAhora(diasPermitidos, horaTexto) {
  const horaNormalizada = normalizarHora(horaTexto);

  if (!horaNormalizada || !Array.isArray(diasPermitidos) || diasPermitidos.length === 0) {
    return null;
  }

  const ahora = new Date();

  for (let i = 0; i <= 21; i += 1) {
    const base = new Date(ahora);
    base.setDate(ahora.getDate() + i);

    const codigoDia = obtenerCodigoDia(base);

    if (!diasPermitidos.includes(codigoDia)) {
      continue;
    }

    const candidata = aplicarHoraAFecha(base, horaNormalizada);

    if (!candidata) {
      continue;
    }

    if (candidata > ahora) {
      return normalizarFechaMysql(candidata);
    }
  }

  return null;
}

function calcularFechaInicioSegura(fechaInicioRecibida, repetecion) {
  const textoRepeticion = String(repetecion || '').trim().toLowerCase();

  if (!textoRepeticion || textoRepeticion === 'una vez') {
    return normalizarFechaMysql(fechaInicioRecibida);
  }

  const fechaRecibida = fechaMysqlADate(fechaInicioRecibida);

  if (!fechaRecibida) {
    return null;
  }

  const horaBase = obtenerHoraDeFecha(fechaRecibida);
  const ahora = new Date();

  const diasFijos = obtenerDiasPermitidosPorRepeticion(textoRepeticion);

  if (diasFijos) {
    const fechaConHora = aplicarHoraAFecha(fechaRecibida, horaBase);
    const codigoFechaRecibida = obtenerCodigoDia(fechaRecibida);

    if (
      fechaConHora &&
      fechaConHora > ahora &&
      diasFijos.includes(codigoFechaRecibida)
    ) {
      return normalizarFechaMysql(fechaConHora);
    }

    return buscarProximaFechaDesdeAhora(diasFijos, horaBase);
  }

  const personalizados = parsearDiasPersonalizados(repetecion);

  if (personalizados.length > 0) {
    const candidatas = [];

    for (const item of personalizados) {
      const proximaFecha = buscarProximaFechaDesdeAhora([item.dia], item.hora);

      if (proximaFecha) {
        const fechaCandidata = fechaMysqlADate(proximaFecha);

        if (fechaCandidata) {
          candidatas.push({
            fecha: proximaFecha,
            timestamp: fechaCandidata.getTime(),
          });
        }
      }
    }

    if (candidatas.length === 0) {
      return null;
    }

    candidatas.sort((a, b) => a.timestamp - b.timestamp);

    return candidatas[0].fecha;
  }

  return normalizarFechaMysql(fechaInicioRecibida);
}

function calcularSiguienteFechaInicio(actividad) {
  const repetecion = String(actividad.repetecion || '').trim().toLowerCase();

  if (!repetecion || repetecion === 'una vez') {
    return null;
  }

  const fechaBase = fechaMysqlADate(actividad.fecha_inicio);

  if (!fechaBase) {
    return null;
  }

  const horaBase = obtenerHoraDeFecha(actividad.fecha_inicio);
  const diasFijos = obtenerDiasPermitidosPorRepeticion(repetecion);

  if (diasFijos) {
    return buscarProximaFechaDesdeAhora(diasFijos, horaBase);
  }

  const personalizados = parsearDiasPersonalizados(actividad.repetecion);

  if (personalizados.length > 0) {
    const candidatas = [];

    for (const item of personalizados) {
      const proximaFecha = buscarProximaFechaDesdeAhora([item.dia], item.hora);

      if (!proximaFecha) {
        continue;
      }

      const fechaCandidata = fechaMysqlADate(proximaFecha);

      if (!fechaCandidata) {
        continue;
      }

      candidatas.push({
        fecha: proximaFecha,
        timestamp: fechaCandidata.getTime(),
      });
    }

    if (candidatas.length === 0) {
      return null;
    }

    candidatas.sort((a, b) => a.timestamp - b.timestamp);

    return candidatas[0].fecha;
  }

  return null;
}

async function crearSiguienteActividadSiAplica(connection, actividad) {
  const siguienteFechaInicio = calcularSiguienteFechaInicio(actividad);

  if (!siguienteFechaInicio) {
    return null;
  }

  const siguienteFechaFin = sumarHoras(siguienteFechaInicio, actividad.duracion_horas);
  const plantillaId = actividad.plantilla_id || actividad.id;
  const auxiliarPendiente = crearAuxiliarPendiente(
    {
      ...actividad,
      actividad_autoacompletable: actividad.actividad_autoacompletable,
    },
    siguienteFechaFin
  );

  const [duplicadas] = await connection.query(
    `
      SELECT id, estatus, auxiliar
      FROM actividades
      WHERE usuario_id = ?
        AND fecha_inicio = ?
        AND (
          plantilla_id = ?
          OR id = ?
        )
      LIMIT 1
    `,
    [
      Number(actividad.usuario_id),
      siguienteFechaInicio,
      Number(plantillaId),
      Number(plantillaId),
    ]
  );

  if (duplicadas && duplicadas.length > 0) {
    const duplicada = duplicadas[0];

    if (
      duplicada.estatus === 'no_cumplida' ||
      duplicada.estatus === 'fallida' ||
      duplicada.estatus === 'vencida'
    ) {
      await connection.query(
        `
          UPDATE actividades
          SET estatus = 'pendiente',
              auxiliar = ?
          WHERE id = ?
            AND usuario_id = ?
        `,
        [
          auxiliarPendiente,
          Number(duplicada.id),
          Number(actividad.usuario_id),
        ]
      );
    }

    await copiarSubactividades(connection, actividad.id, duplicada.id, actividad.usuario_id);

    return duplicada.id;
  }

  const sql = `
    INSERT INTO actividades (
      usuario_id,
      nombre,
      descripcion,
      tipo,
      prioridad,
      valor_exp,
      duracion_horas,
      fecha_inicio,
      fecha_fin,
      actividad_autoacompletable,
      plantilla_id,
      repetecion,
      estatus,
      auxiliar
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const valores = [
    Number(actividad.usuario_id),
    actividad.nombre,
    actividad.descripcion || null,
    actividad.tipo || null,
    actividad.prioridad || null,
    Number(actividad.valor_exp || 0),
    actividad.duracion_horas === undefined ||
    actividad.duracion_horas === null ||
    actividad.duracion_horas === ''
      ? null
      : Number(actividad.duracion_horas),
    siguienteFechaInicio,
    siguienteFechaFin,
    Number(actividad.actividad_autoacompletable || 0),
    Number(plantillaId),
    actividad.repetecion || null,
    'pendiente',
    auxiliarPendiente,
  ];

  const [resultado] = await connection.query(sql, valores);
  await marcarCreadaEn(connection, resultado.insertId);

  await copiarSubactividades(connection, actividad.id, resultado.insertId, actividad.usuario_id);

  return resultado.insertId;
}

// Guarda cuándo se creó la misión (sirve para no mandar el aviso "misión activa"
// de una misión que empieza en el mismo momento en que la creas).
async function marcarCreadaEn(conexion, id) {
  try {
    await conexion.query('UPDATE actividades SET creada_en = ? WHERE id = ?', [fechaHoraMexico(), Number(id)]);
  } catch (_) {
    // La columna se crea sola; si aún no existe no pasa nada.
  }
}

// Las misiones repetitivas heredan sus submisiones (sin completar) en la siguiente fecha.
async function copiarSubactividades(connection, origenId, destinoId, usuarioId) {
  if (!origenId || !destinoId || Number(origenId) === Number(destinoId)) return;

  const [existentes] = await connection.query(
    'SELECT COUNT(*) AS total FROM subactividades WHERE actividad_id = ?',
    [Number(destinoId)]
  );

  if (Number(existentes?.[0]?.total || 0) > 0) return;

  const [origen] = await connection.query(
    `
      SELECT nombre, orden
      FROM subactividades
      WHERE actividad_id = ?
      ORDER BY orden ASC, id ASC
    `,
    [Number(origenId)]
  );

  for (const sub of origen) {
    await connection.query(
      `
        INSERT INTO subactividades (actividad_id, usuario_id, nombre, completada, orden)
        VALUES (?, ?, ?, 0, ?)
      `,
      [Number(destinoId), Number(usuarioId), sub.nombre, Number(sub.orden || 1)]
    );
  }
}

function estatusEsPendiente(valor) {
  const estatus = String(valor || '').trim().toLowerCase();
  return estatus === '' || estatus === 'pendiente' || estatus === 'activa' || estatus === 'activo';
}

function limpiarListaSubmisiones(valor) {
  if (!Array.isArray(valor)) return [];

  return valor
    .map((item) => {
      if (item && typeof item === 'object') return String(item.nombre || '').trim();
      return String(item || '').trim();
    })
    .filter(Boolean)
    .map((texto) => texto.slice(0, 200))
    .slice(0, 50);
}

async function obtenerSubactividades(conexion, actividadId, usuarioId) {
  const [rows] = await conexion.query(
    `
      SELECT
        id,
        actividad_id,
        nombre,
        completada,
        orden,
        DATE_FORMAT(fecha_completada, '%Y-%m-%d %H:%i:%s') AS fecha_completada
      FROM subactividades
      WHERE actividad_id = ?
        AND usuario_id = ?
      ORDER BY orden ASC, id ASC
    `,
    [Number(actividadId), Number(usuarioId)]
  );

  return rows.map(formatearSubactividad);
}

function formatearSubactividad(row) {
  return {
    id: Number(row.id),
    actividad_id: Number(row.actividad_id),
    nombre: row.nombre,
    completada: Number(row.completada || 0) === 1,
    orden: Number(row.orden || 1),
    fecha_completada: row.fecha_completada || null,
  };
}

// Marca una misión como completada: guarda fecha, da XP con bono de mascota y crea la siguiente si se repite.
async function completarActividadInterna(connection, usuario_id, actividadPrevia) {
  const auxiliarActual = leerAuxiliar(actividadPrevia.auxiliar);
  const auxiliarCumplida = crearAuxiliarCumplida(actividadPrevia, auxiliarActual);
  const bonos = await obtenerBonosUsuario(connection, usuario_id);
  const expBase = Number(actividadPrevia.valor_exp || 0);
  const multiplicador = Number(actividadPrevia.multiplicador || 1) >= 2 ? 2 : 1;
  const expGanada = expMision(expBase, bonos, multiplicador);
  const fechaCompletada = fechaHoraMexico();

  await connection.query(
    `
      UPDATE actividades
      SET estatus = 'completada',
          auxiliar = ?,
          orden_prioridad = NULL,
          fecha_completada = ?,
          exp_ganada = ?,
          monedas_ganadas = ?
      WHERE id = ?
        AND usuario_id = ?
    `,
    [
      auxiliarCumplida,
      fechaCompletada,
      expGanada,
      MONEDAS_POR_MISION,
      Number(actividadPrevia.id),
      Number(usuario_id),
    ]
  );

  await connection.query(
    `
      UPDATE subactividades
      SET completada = 1,
          fecha_completada = COALESCE(fecha_completada, ?)
      WHERE actividad_id = ?
        AND usuario_id = ?
    `,
    [fechaCompletada, Number(actividadPrevia.id), Number(usuario_id)]
  );

  await compactarOrdenPrioridad(connection, usuario_id);

  let progreso = await sumarExpUsuario(connection, usuario_id, expGanada);
  await sumarMonedas(connection, usuario_id, MONEDAS_POR_MISION);

  // Meta de misiones: cada 15 completadas = +500 XP y +2 monedas (no se reinicia por día).
  const metaDia = await revisarMetaDiaria(connection, usuario_id);
  if (metaDia.progresoUsuario) {
    progreso = {
      ...metaDia.progresoUsuario,
      subioNivel: progreso.subioNivel || metaDia.progresoUsuario.subioNivel,
    };
  }

  let siguienteActividadId = null;
  const repetecion = String(actividadPrevia.repetecion || '').trim().toLowerCase();

  if (repetecion && repetecion !== 'una vez') {
    siguienteActividadId = await crearSiguienteActividadSiAplica(connection, actividadPrevia);
  }

  return {
    auxiliarCumplida,
    fechaCompletada,
    expBase,
    expGanada,
    bonoPorcentaje: bonos.porcentaje_total,
    bonos,
    multiplicador,
    monedasGanadas: MONEDAS_POR_MISION,
    metaDia: metaParaRespuesta(metaDia),
    desglose: armarDesglose({
      lineas: desgloseMision(expBase, bonos, multiplicador),
      monedasMision: MONEDAS_POR_MISION,
      meta: metaDia,
      tipo: 'mision',
    }),
    siguienteActividadId,
    ...progreso,
  };
}

async function compactarOrdenPrioridad(connection, usuario_id) {
  const [priorizadas] = await connection.query(
    `
      SELECT id, orden_prioridad
      FROM actividades
      WHERE usuario_id = ?
        AND estatus = 'pendiente'
        AND orden_prioridad IS NOT NULL
      ORDER BY orden_prioridad ASC, fecha_fin ASC, id ASC
      FOR UPDATE
    `,
    [Number(usuario_id)]
  );

  for (let index = 0; index < priorizadas.length; index += 1) {
    const posicionCorrecta = index + 1;
    const actividad = priorizadas[index];

    if (Number(actividad.orden_prioridad) === posicionCorrecta) {
      continue;
    }

    await connection.query(
      `
        UPDATE actividades
        SET orden_prioridad = ?
        WHERE id = ?
          AND usuario_id = ?
      `,
      [posicionCorrecta, Number(actividad.id), Number(usuario_id)]
    );
  }
}

exports.verTiposDelUsuario = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;

    if (!usuario_id) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const sql = `
      SELECT DISTINCT tipo
      FROM actividades
      WHERE usuario_id = ?
        AND tipo IS NOT NULL
        AND tipo <> ''
      ORDER BY tipo ASC
    `;

    const [resultados] = await db.query(sql, [Number(usuario_id)]);

    const tipos = resultados.map((item, index) => ({
      id: index + 1,
      nombre: item.tipo,
    }));

    return res.status(200).json({
      status: 'ok',
      total: tipos.length,
      tipos,
    });
  } catch (error) {
    console.error('Error al consultar tipos:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar tipos',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

const COLUMNAS_ACTIVIDAD = `
  id,
  usuario_id,
  nombre,
  descripcion,
  tipo,
  prioridad,
  orden_prioridad,
  valor_exp,
  duracion_horas,
  fecha_inicio,
  fecha_fin,
  actividad_autoacompletable,
  plantilla_id,
  repetecion,
  estatus,
  auxiliar,
  DATE_FORMAT(fecha_completada, '%Y-%m-%d %H:%i:%s') AS fecha_completada,
  exp_ganada,
  multiplicador,
  monedas_ganadas
`;

function fechaCompletadaDeActividad(actividad) {
  if (actividad.fecha_completada) return String(actividad.fecha_completada);

  // Misiones viejas: la fecha de cumplimiento vivía dentro de "auxiliar".
  const aux = leerAuxiliar(actividad.auxiliar);
  return aux.fecha_cumplimiento ? String(aux.fecha_cumplimiento) : null;
}

function enriquecerActividad(actividad, hoy, submisionesPorActividad) {
  const fechaCompletada = fechaCompletadaDeActividad(actividad);
  const submisiones = submisionesPorActividad.get(Number(actividad.id)) || [];
  const completadas = submisiones.filter((s) => s.completada).length;

  return {
    ...actividad,
    fecha_completada: fechaCompletada,
    terminada_hoy:
      String(actividad.estatus || '').toLowerCase() === 'completada' &&
      !!fechaCompletada &&
      fechaCompletada.slice(0, 10) === hoy,
    submisiones,
    submisiones_total: submisiones.length,
    submisiones_completadas: completadas,
  };
}

async function mapaSubactividadesUsuario(usuarioId) {
  const [rows] = await db.query(
    `
      SELECT
        id,
        actividad_id,
        nombre,
        completada,
        orden,
        DATE_FORMAT(fecha_completada, '%Y-%m-%d %H:%i:%s') AS fecha_completada
      FROM subactividades
      WHERE usuario_id = ?
      ORDER BY actividad_id ASC, orden ASC, id ASC
    `,
    [Number(usuarioId)]
  );

  const mapa = new Map();

  for (const row of rows) {
    const sub = formatearSubactividad(row);
    if (!mapa.has(sub.actividad_id)) mapa.set(sub.actividad_id, []);
    mapa.get(sub.actividad_id).push(sub);
  }

  return mapa;
}

exports.verActividadesDelUsuario = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;

    if (!usuario_id) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [resultados] = await db.query(
      `
        SELECT ${COLUMNAS_ACTIVIDAD}
        FROM actividades
        WHERE usuario_id = ?
        ORDER BY fecha_inicio ASC, id DESC
      `,
      [Number(usuario_id)]
    );

    const hoy = fechaHoyMexico();
    const submisiones = await mapaSubactividadesUsuario(usuario_id);
    const actividades = resultados.map((a) => enriquecerActividad(a, hoy, submisiones));

    return res.status(200).json({
      status: 'ok',
      total: actividades.length,
      fecha_hoy: hoy,
      server_time: fechaHoraMexico(),
      server_timezone: ZONA_HORARIA_APP,
      actividades,
    });
  } catch (error) {
    console.error('Error al consultar actividades:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar actividades',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.verActividadPorId = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    if (!usuario_id) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const sql = `
      SELECT ${COLUMNAS_ACTIVIDAD}
      FROM actividades
      WHERE id = ?
        AND usuario_id = ?
      LIMIT 1
    `;

    const [resultados] = await db.query(sql, [Number(id), Number(usuario_id)]);

    if (!resultados || resultados.length === 0) {
      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    const subs = await obtenerSubactividades(db, id, usuario_id);
    const mapa = new Map([[Number(id), subs]]);

    return res.status(200).json({
      status: 'ok',
      actividad: enriquecerActividad(resultados[0], fechaHoyMexico(), mapa),
    });
  } catch (error) {
    console.error('Error al consultar actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al consultar la actividad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.agregarActividad = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;

    const {
      nombre,
      descripcion,
      tipo,
      prioridad,
      valor_exp,
      duracion_horas,
      fecha_inicio,
      actividad_autoacompletable,
      repetecion,
      estatus,
      auxiliar,
    } = req.body;

    if (!usuario_id) {
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    if (!nombre || !String(nombre).trim()) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta el nombre de la actividad',
      });
    }

    if (valor_exp === undefined || valor_exp === null || Number.isNaN(Number(valor_exp))) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta valor_exp o no es numérico',
      });
    }

    if (!fecha_inicio) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta fecha_inicio',
      });
    }

    const fechaInicioMysql = calcularFechaInicioSegura(fecha_inicio, repetecion);

    if (!fechaInicioMysql) {
      return res.status(400).json({
        status: 'error',
        mensaje: 'No se pudo calcular una fecha_inicio válida',
        body_recibido: req.body,
      });
    }

    const fechaFinMysql = sumarHoras(fechaInicioMysql, duracion_horas);

    const actividadParaAuxiliar = {
      valor_exp,
      actividad_autoacompletable,
    };

    const auxiliarFinal =
      auxiliar && String(auxiliar).trim()
        ? String(auxiliar).trim()
        : crearAuxiliarPendiente(actividadParaAuxiliar, fechaFinMysql);

    const sql = `
      INSERT INTO actividades (
        usuario_id,
        nombre,
        descripcion,
        tipo,
        prioridad,
        valor_exp,
        duracion_horas,
        fecha_inicio,
        fecha_fin,
        actividad_autoacompletable,
        plantilla_id,
        repetecion,
        estatus,
        auxiliar
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const valores = [
      Number(usuario_id),
      String(nombre).trim(),
      descripcion && String(descripcion).trim() ? String(descripcion).trim() : null,
      tipo && String(tipo).trim() ? String(tipo).trim() : null,
      prioridad && String(prioridad).trim() ? String(prioridad).trim() : null,
      Number(valor_exp),
      duracion_horas === undefined ||
      duracion_horas === null ||
      duracion_horas === ''
        ? null
        : Number(duracion_horas),
      fechaInicioMysql,
      fechaFinMysql,
      Number(actividad_autoacompletable || 0),
      null,
      repetecion && String(repetecion).trim() ? String(repetecion).trim() : null,
      estatus && String(estatus).trim() ? String(estatus).trim() : 'pendiente',
      auxiliarFinal,
    ];

    const [resultado] = await db.query(sql, valores);
    await marcarCreadaEn(db, resultado.insertId);

    const listaSubmisiones = limpiarListaSubmisiones(req.body.submisiones);

    for (let i = 0; i < listaSubmisiones.length; i += 1) {
      await db.query(
        `
          INSERT INTO subactividades (actividad_id, usuario_id, nombre, completada, orden)
          VALUES (?, ?, ?, 0, ?)
        `,
        [resultado.insertId, Number(usuario_id), listaSubmisiones[i], i + 1]
      );
    }

    const actividadCreada = {
      id: resultado.insertId,
      usuario_id: Number(usuario_id),
      nombre: String(nombre).trim(),
      descripcion: descripcion || null,
      tipo: tipo || null,
      prioridad: prioridad || null,
      valor_exp: Number(valor_exp),
      duracion_horas:
        duracion_horas === undefined ||
        duracion_horas === null ||
        duracion_horas === ''
          ? null
          : Number(duracion_horas),
      fecha_inicio: fechaInicioMysql,
      fecha_fin: fechaFinMysql,
      actividad_autoacompletable: Number(actividad_autoacompletable || 0),
      plantilla_id: null,
      repetecion: repetecion || null,
      estatus: estatus || 'pendiente',
      auxiliar: auxiliarFinal,
      submisiones_total: listaSubmisiones.length,
      submisiones_completadas: 0,
    };

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_creada', actividadCreada);
    }

    return res.status(201).json({
      status: 'ok',
      mensaje: 'Actividad agregada correctamente',
      id: resultado.insertId,
      actividad: actividadCreada,
    });
  } catch (error) {
    console.error('Error al agregar actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al agregar la actividad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  }
};

exports.completarActividad = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    if (!usuario_id) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [actividadesPrevias] = await connection.query(
      `
        SELECT *
        FROM actividades
        WHERE id = ?
          AND usuario_id = ?
        LIMIT 1
      `,
      [Number(id), Number(usuario_id)]
    );

    if (!actividadesPrevias || actividadesPrevias.length === 0) {
      await connection.rollback();

      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    const actividadPrevia = actividadesPrevias[0];

    if (actividadPrevia.estatus === 'completada') {
      await connection.commit();

      return res.status(200).json({
        status: 'ok',
        mensaje: 'La actividad ya estaba completada',
        actividad: actividadPrevia,
        siguiente_actividad_id: null,
      });
    }

    if (!estatusEsPendiente(actividadPrevia.estatus)) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Solo se pueden completar misiones pendientes',
      });
    }

    const resultado = await completarActividadInterna(connection, usuario_id, actividadPrevia);

    await connection.commit();

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_completada', {
        id: Number(id),
        usuario_id: Number(usuario_id),
        siguiente_actividad_id: resultado.siguienteActividadId,
      });
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividad completada correctamente',
      actividad_completada: {
        id: Number(actividadPrevia.id),
        usuario_id: Number(actividadPrevia.usuario_id),
        nombre: actividadPrevia.nombre,
        fecha_inicio: actividadPrevia.fecha_inicio,
        fecha_fin: actividadPrevia.fecha_fin,
        estatus: 'completada',
        fecha_completada: resultado.fechaCompletada,
        auxiliar: resultado.auxiliarCumplida,
      },
      exp_base: resultado.expBase,
      exp_ganada: resultado.expGanada,
      bono_mascota_porcentaje: resultado.bonoPorcentaje,
      bono_extra_fijo: resultado.bonos.extra_fijo,
      bonos_detalle: resultado.bonos.detalle,
      multiplicador: resultado.multiplicador,
      monedas_ganadas: resultado.monedasGanadas,
      meta_dia: resultado.metaDia,
      desglose: resultado.desglose,
      usuario: resultado.usuario,
      nivel_info: resultado.nivelInfo,
      subio_nivel: resultado.subioNivel,
      siguiente_actividad_id: resultado.siguienteActividadId,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al completar actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al completar actividad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.actualizarOrdenPrioridad = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { id } = req.params;
    const valorRecibido = req.body?.orden_prioridad;

    if (!usuario_id) {
      await connection.rollback();
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [actividades] = await connection.query(
      `
        SELECT id, estatus, orden_prioridad
        FROM actividades
        WHERE id = ?
          AND usuario_id = ?
        LIMIT 1
        FOR UPDATE
      `,
      [Number(id), Number(usuario_id)]
    );

    if (!actividades || actividades.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    let actividad = actividades[0];

    if (String(actividad.estatus || '').trim().toLowerCase() !== 'pendiente') {
      await connection.rollback();
      return res.status(400).json({
        status: 'error',
        mensaje: 'Solo se puede asignar orden de prioridad a actividades pendientes',
      });
    }

    await compactarOrdenPrioridad(connection, usuario_id);

    const [actividadNormalizadaRows] = await connection.query(
      `
        SELECT id, estatus, orden_prioridad
        FROM actividades
        WHERE id = ?
          AND usuario_id = ?
        LIMIT 1
      `,
      [Number(id), Number(usuario_id)]
    );

    actividad = actividadNormalizadaRows[0] || actividad;

    const ordenAnterior =
      actividad.orden_prioridad === null || actividad.orden_prioridad === undefined
        ? null
        : Number(actividad.orden_prioridad);

    const quitarPrioridad =
      valorRecibido === null ||
      valorRecibido === undefined ||
      String(valorRecibido).trim() === '' ||
      Number(valorRecibido) === 0;

    // Sacamos temporalmente la actividad de la cola y cerramos el hueco anterior.
    await connection.query(
      `
        UPDATE actividades
        SET orden_prioridad = NULL
        WHERE id = ?
          AND usuario_id = ?
      `,
      [Number(id), Number(usuario_id)]
    );

    if (ordenAnterior !== null && Number.isInteger(ordenAnterior) && ordenAnterior > 0) {
      await connection.query(
        `
          UPDATE actividades
          SET orden_prioridad = orden_prioridad - 1
          WHERE usuario_id = ?
            AND estatus = 'pendiente'
            AND orden_prioridad > ?
        `,
        [Number(usuario_id), ordenAnterior]
      );
    }

    if (quitarPrioridad) {
      await connection.commit();

      return res.status(200).json({
        status: 'ok',
        mensaje: 'Prioridad de ejecución eliminada',
        actividad: {
          id: Number(id),
          orden_prioridad: null,
        },
      });
    }

    const ordenSolicitado = Number(valorRecibido);

    if (!Number.isInteger(ordenSolicitado) || ordenSolicitado < 1) {
      await connection.rollback();
      return res.status(400).json({
        status: 'error',
        mensaje: 'La prioridad debe ser un número entero mayor o igual a 1',
      });
    }

    const [conteoRows] = await connection.query(
      `
        SELECT COUNT(*) AS total
        FROM actividades
        WHERE usuario_id = ?
          AND estatus = 'pendiente'
          AND orden_prioridad IS NOT NULL
      `,
      [Number(usuario_id)]
    );

    const totalPriorizadas = Number(conteoRows?.[0]?.total || 0);
    const nuevaPosicion = Math.min(ordenSolicitado, totalPriorizadas + 1);

    // Abrimos espacio para la nueva posición. Así nunca quedan dos tareas con el mismo número.
    await connection.query(
      `
        UPDATE actividades
        SET orden_prioridad = orden_prioridad + 1
        WHERE usuario_id = ?
          AND estatus = 'pendiente'
          AND orden_prioridad >= ?
      `,
      [Number(usuario_id), nuevaPosicion]
    );

    await connection.query(
      `
        UPDATE actividades
        SET orden_prioridad = ?
        WHERE id = ?
          AND usuario_id = ?
      `,
      [nuevaPosicion, Number(id), Number(usuario_id)]
    );

    await connection.commit();

    const io = req.app.get('socketio');
    if (io) {
      io.emit('actividad_actualizada', {
        id: Number(id),
        usuario_id: Number(usuario_id),
        orden_prioridad: nuevaPosicion,
      });
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Prioridad de ejecución actualizada',
      actividad: {
        id: Number(id),
        orden_prioridad: nuevaPosicion,
      },
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al actualizar orden de prioridad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al actualizar el orden de prioridad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.editarActividad = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    const {
      nombre,
      descripcion,
      tipo,
      prioridad,
      valor_exp,
      duracion_horas,
      fecha_inicio,
      actividad_autoacompletable,
      repetecion,
      estatus,
      auxiliar,
    } = req.body;

    if (!usuario_id) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [actividadesPrevias] = await connection.query(
      `
        SELECT *
        FROM actividades
        WHERE id = ?
          AND usuario_id = ?
        LIMIT 1
      `,
      [Number(id), Number(usuario_id)]
    );

    if (!actividadesPrevias || actividadesPrevias.length === 0) {
      await connection.rollback();

      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    const actividadPrevia = actividadesPrevias[0];

    if (!nombre || !String(nombre).trim()) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta el nombre de la actividad',
      });
    }

    if (valor_exp === undefined || valor_exp === null || Number.isNaN(Number(valor_exp))) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta valor_exp o no es numérico',
      });
    }

    const nuevoEstatus =
      estatus && String(estatus).trim()
        ? String(estatus).trim()
        : actividadPrevia.estatus || 'pendiente';

    const cambioACompletada =
      actividadPrevia.estatus === 'pendiente' &&
      nuevoEstatus === 'completada';

    let fechaInicioMysql = normalizarFechaMysql(actividadPrevia.fecha_inicio);

    const seMandoFechaNueva =
      fecha_inicio !== undefined &&
      fecha_inicio !== null &&
      String(fecha_inicio).trim() !== '';

    if (seMandoFechaNueva && !cambioACompletada) {
      fechaInicioMysql = calcularFechaInicioSegura(fecha_inicio, repetecion);
    }

    if (!fechaInicioMysql) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'No se pudo calcular una fecha_inicio válida',
      });
    }

    const duracionFinal =
      duracion_horas === undefined ||
      duracion_horas === null ||
      duracion_horas === ''
        ? null
        : Number(duracion_horas);

    const fechaFinMysql = sumarHoras(fechaInicioMysql, duracionFinal);

    const actividadParaAuxiliar = {
      ...actividadPrevia,
      valor_exp,
      fecha_fin: fechaFinMysql,
      actividad_autoacompletable:
        actividad_autoacompletable === undefined ||
        actividad_autoacompletable === null
          ? actividadPrevia.actividad_autoacompletable
          : actividad_autoacompletable,
    };

    let auxiliarFinal =
      auxiliar && String(auxiliar).trim() ? String(auxiliar).trim() : null;

    if (nuevoEstatus === 'pendiente' && !auxiliarFinal) {
      auxiliarFinal = crearAuxiliarPendiente(actividadParaAuxiliar, fechaFinMysql);
    }

    if (nuevoEstatus === 'completada') {
      auxiliarFinal = crearAuxiliarCumplida(
        actividadParaAuxiliar,
        leerAuxiliar(auxiliarFinal || actividadPrevia.auxiliar)
      );
    }

    const sql = `
      UPDATE actividades
      SET
        nombre = ?,
        descripcion = ?,
        tipo = ?,
        prioridad = ?,
        valor_exp = ?,
        duracion_horas = ?,
        fecha_inicio = ?,
        fecha_fin = ?,
        actividad_autoacompletable = ?,
        repetecion = ?,
        estatus = ?,
        auxiliar = ?
      WHERE id = ?
        AND usuario_id = ?
    `;

    const valores = [
      String(nombre).trim(),
      descripcion && String(descripcion).trim() ? String(descripcion).trim() : null,
      tipo && String(tipo).trim() ? String(tipo).trim() : null,
      prioridad && String(prioridad).trim() ? String(prioridad).trim() : null,
      Number(valor_exp),
      duracionFinal,
      fechaInicioMysql,
      fechaFinMysql,
      Number(actividad_autoacompletable || 0),
      repetecion && String(repetecion).trim() ? String(repetecion).trim() : null,
      nuevoEstatus,
      auxiliarFinal,
      Number(id),
      Number(usuario_id),
    ];

    const [resultado] = await connection.query(sql, valores);

    // Mantener la fecha de terminado en sincronía con el estatus.
    const estatusPrevioNormal = String(actividadPrevia.estatus || '').trim().toLowerCase();
    const estatusNuevoNormal = String(nuevoEstatus || '').trim().toLowerCase();

    if (estatusNuevoNormal === 'completada' && estatusPrevioNormal !== 'completada') {
      await connection.query(
        `
          UPDATE actividades
          SET fecha_completada = ?
          WHERE id = ?
            AND usuario_id = ?
        `,
        [fechaHoraMexico(), Number(id), Number(usuario_id)]
      );
    } else if (estatusNuevoNormal !== 'completada' && estatusPrevioNormal === 'completada') {
      await connection.query(
        `
          UPDATE actividades
          SET fecha_completada = NULL,
              exp_ganada = NULL
          WHERE id = ?
            AND usuario_id = ?
        `,
        [Number(id), Number(usuario_id)]
      );
    }

    if (
      String(actividadPrevia.estatus || '').trim().toLowerCase() === 'pendiente' &&
      String(nuevoEstatus || '').trim().toLowerCase() !== 'pendiente'
    ) {
      await connection.query(
        `
          UPDATE actividades
          SET orden_prioridad = NULL
          WHERE id = ?
            AND usuario_id = ?
        `,
        [Number(id), Number(usuario_id)]
      );

      await compactarOrdenPrioridad(connection, usuario_id);
    }

    const actividadActualizada = {
      ...actividadPrevia,
      id: Number(id),
      usuario_id: Number(usuario_id),
      nombre: String(nombre).trim(),
      descripcion: descripcion || null,
      tipo: tipo || null,
      prioridad: prioridad || null,
      valor_exp: Number(valor_exp),
      duracion_horas: duracionFinal,
      fecha_inicio: fechaInicioMysql,
      fecha_fin: fechaFinMysql,
      actividad_autoacompletable: Number(actividad_autoacompletable || 0),
      repetecion: repetecion || null,
      estatus: nuevoEstatus,
      auxiliar: auxiliarFinal,
    };

    let siguienteActividadId = null;

    if (cambioACompletada) {
      siguienteActividadId = await crearSiguienteActividadSiAplica(
        connection,
        {
          ...actividadActualizada,
          fecha_inicio: actividadPrevia.fecha_inicio,
          fecha_fin: actividadPrevia.fecha_fin,
        }
      );
    }

    await connection.commit();

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_editada', actividadActualizada);
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividad editada correctamente',
      actividad: actividadActualizada,
      siguiente_actividad_id: siguienteActividadId,
      affectedRows: resultado.affectedRows,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al editar actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al editar la actividad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.eliminarActividad = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    if (!usuario_id) {
      await connection.rollback();
      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [resultado] = await connection.query(
      `
        DELETE FROM actividades
        WHERE id = ?
          AND usuario_id = ?
      `,
      [Number(id), Number(usuario_id)]
    );

    if (resultado.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    await compactarOrdenPrioridad(connection, usuario_id);
    await connection.commit();

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_eliminada', {
        id: Number(id),
        usuario_id: Number(usuario_id),
      });
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividad eliminada correctamente',
      id: Number(id),
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al eliminar actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al eliminar la actividad',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.procesarVencidas = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;

    if (!usuario_id) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    const [vencidas] = await connection.query(
      `
        SELECT *
        FROM actividades
        WHERE usuario_id = ?
          AND estatus = 'pendiente'
          AND actividad_autoacompletable = 1
          AND fecha_fin IS NOT NULL
          AND DATE_ADD(fecha_fin, INTERVAL 1 HOUR) < NOW()
      `,
      [Number(usuario_id)]
    );

    let penalizacionTotal = 0;
    const procesadas = [];

    for (const actividad of vencidas) {
      const auxiliarActual = leerAuxiliar(actividad.auxiliar);

      if (auxiliarActual.cumplida === true) {
        continue;
      }

      const penalizacion = Math.ceil(Number(actividad.valor_exp || 0) / 2);
      const limiteAutoacompletado = sumarUnaHora(actividad.fecha_fin);

      const nuevoAuxiliar = {
        ...auxiliarActual,
        autoacompletada: true,
        cumplida: false,
        fecha_autoacompletado: normalizarFechaMysql(new Date()),
        penalizacion_xp: penalizacion,
        limite_autoacompletado: limiteAutoacompletado,
      };

      await connection.query(
        `
          UPDATE actividades
          SET estatus = 'no_cumplida',
              auxiliar = ?,
              orden_prioridad = NULL
          WHERE id = ?
            AND usuario_id = ?
        `,
        [
          JSON.stringify(nuevoAuxiliar),
          Number(actividad.id),
          Number(usuario_id),
        ]
      );

      await connection.query(
        `
          UPDATE usuario
          SET exp = GREATEST(exp - ?, 0)
          WHERE id = ?
        `,
        [penalizacion, Number(usuario_id)]
      );

      const siguienteActividadId = await crearSiguienteActividadSiAplica(
        connection,
        {
          ...actividad,
          estatus: 'no_cumplida',
        }
      );

      penalizacionTotal += penalizacion;

      procesadas.push({
        id: actividad.id,
        nombre: actividad.nombre,
        fecha_inicio: actividad.fecha_inicio,
        fecha_fin: actividad.fecha_fin,
        limite_autoacompletado: limiteAutoacompletado,
        penalizacion,
        siguiente_actividad_id: siguienteActividadId,
      });
    }

    if (procesadas.length > 0) {
      await compactarOrdenPrioridad(connection, usuario_id);
    }

    const [usuarioActualizadoRows] = await connection.query(
      `
        SELECT id, nombre_usuario, correo, exp, status, alta, nivel
        FROM usuario
        WHERE id = ?
        LIMIT 1
      `,
      [Number(usuario_id)]
    );

    await connection.commit();

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Actividades vencidas procesadas correctamente',
      total_procesadas: procesadas.length,
      penalizacion_total: penalizacionTotal,
      procesadas,
      usuario: usuarioActualizadoRows[0] || null,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al procesar vencidas:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al procesar actividades vencidas',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};

exports.editarCierreActividad = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    const fechaCierreRecibida =
      req.body.fecha_fin ??
      req.body.fecha_cierre ??
      req.body.fechaFin ??
      req.body.fechaCierre ??
      req.body.cierre;

    if (!usuario_id) {
      await connection.rollback();

      return res.status(401).json({
        status: 'error',
        mensaje: 'No hay usuario en sesión',
      });
    }

    if (
      fechaCierreRecibida === undefined ||
      fechaCierreRecibida === null ||
      String(fechaCierreRecibida).trim() === ''
    ) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'Falta fecha_fin para actualizar el cierre',
      });
    }

    const fechaFinMysql = normalizarFechaMysql(fechaCierreRecibida);

    if (!fechaFinMysql) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'La fecha de cierre no es válida',
        fecha_recibida: fechaCierreRecibida,
      });
    }

    const [actividadesPrevias] = await connection.query(
      `
        SELECT *
        FROM actividades
        WHERE id = ?
          AND usuario_id = ?
        LIMIT 1
      `,
      [Number(id), Number(usuario_id)]
    );

    if (!actividadesPrevias || actividadesPrevias.length === 0) {
      await connection.rollback();

      return res.status(404).json({
        status: 'error',
        mensaje: 'Actividad no encontrada',
      });
    }

    const actividadPrevia = actividadesPrevias[0];

    const fechaInicioDate = fechaMysqlADate(actividadPrevia.fecha_inicio);
    const fechaFinDate = fechaMysqlADate(fechaFinMysql);

    if (!fechaFinDate) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'No se pudo interpretar la fecha de cierre',
      });
    }

    if (fechaInicioDate && fechaFinDate < fechaInicioDate) {
      await connection.rollback();

      return res.status(400).json({
        status: 'error',
        mensaje: 'La fecha de cierre no puede ser menor que la fecha de inicio',
      });
    }

    let auxiliarFinal = actividadPrevia.auxiliar || null;

    const esAutoacompletable =
      Number(actividadPrevia.actividad_autoacompletable || 0) === 1;

    const estatusActual = String(actividadPrevia.estatus || '').trim().toLowerCase();

    if (esAutoacompletable && estatusActual !== 'completada') {
      const auxiliarActual = leerAuxiliar(actividadPrevia.auxiliar);
      const penalizacion = Math.ceil(Number(actividadPrevia.valor_exp || 0) / 2);
      const limiteAutoacompletado = sumarUnaHora(fechaFinMysql);

      auxiliarFinal = JSON.stringify({
        ...auxiliarActual,
        autoacompletada: true,
        cumplida:
          auxiliarActual.cumplida === undefined
            ? null
            : auxiliarActual.cumplida,
        fecha_autoacompletado:
          auxiliarActual.fecha_autoacompletado === undefined
            ? null
            : auxiliarActual.fecha_autoacompletado,
        fecha_cumplimiento:
          auxiliarActual.fecha_cumplimiento === undefined
            ? null
            : auxiliarActual.fecha_cumplimiento,
        penalizacion_xp: auxiliarActual.penalizacion_xp || penalizacion,
        limite_autoacompletado: limiteAutoacompletado,
      });
    }

    const [resultado] = await connection.query(
      `
        UPDATE actividades
        SET fecha_fin = ?,
            auxiliar = ?
        WHERE id = ?
          AND usuario_id = ?
      `,
      [
        fechaFinMysql,
        auxiliarFinal,
        Number(id),
        Number(usuario_id),
      ]
    );

    const actividadActualizada = {
      ...actividadPrevia,
      id: Number(id),
      usuario_id: Number(usuario_id),
      fecha_fin: fechaFinMysql,
      auxiliar: auxiliarFinal,
    };

    await connection.commit();

    const io = req.app.get('socketio');

    if (io) {
      io.emit('actividad_cierre_editado', actividadActualizada);
      io.emit('actividad_editada', actividadActualizada);
    }

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Fecha de cierre actualizada correctamente',
      actividad: actividadActualizada,
      affectedRows: resultado.affectedRows,
    });
  } catch (error) {
    await connection.rollback();

    console.error('Error al editar cierre de actividad:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al editar la fecha de cierre',
      detalle: error.message,
      codigo: error.code,
      sqlMessage: error.sqlMessage,
    });
  } finally {
    connection.release();
  }
};


// ===============================
// PRIORIDADES: reordenar toda la lista de una vez (arrastrar y soltar)
// Body: { ids: [12, 5, 9] }  -> 12 queda #1, 5 queda #2, 9 queda #3
// ===============================
exports.reordenarPrioridades = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];

    if (!usuario_id) {
      await connection.rollback();
      return res.status(401).json({ status: 'error', mensaje: 'No hay usuario en sesión' });
    }

    if (ids.length === 0) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'Envía la lista de ids en el nuevo orden' });
    }

    const unicos = [...new Set(ids)];

    const [validas] = await connection.query(
      `
        SELECT id
        FROM actividades
        WHERE usuario_id = ?
          AND estatus = 'pendiente'
          AND id IN (?)
        FOR UPDATE
      `,
      [Number(usuario_id), unicos]
    );

    const setValidas = new Set(validas.map((v) => Number(v.id)));
    const ordenFinal = unicos.filter((idActividad) => setValidas.has(idActividad));

    for (let i = 0; i < ordenFinal.length; i += 1) {
      await connection.query(
        'UPDATE actividades SET orden_prioridad = ? WHERE id = ? AND usuario_id = ?',
        [i + 1, ordenFinal[i], Number(usuario_id)]
      );
    }

    // Las priorizadas que no venían en la lista quedan después, en su orden anterior.
    const [restantes] = await connection.query(
      `
        SELECT id
        FROM actividades
        WHERE usuario_id = ?
          AND estatus = 'pendiente'
          AND orden_prioridad IS NOT NULL
          ${ordenFinal.length ? 'AND id NOT IN (?)' : ''}
        ORDER BY orden_prioridad ASC, fecha_fin ASC, id ASC
      `,
      ordenFinal.length ? [Number(usuario_id), ordenFinal] : [Number(usuario_id)]
    );

    for (let i = 0; i < restantes.length; i += 1) {
      await connection.query(
        'UPDATE actividades SET orden_prioridad = ? WHERE id = ? AND usuario_id = ?',
        [ordenFinal.length + i + 1, Number(restantes[i].id), Number(usuario_id)]
      );
    }

    await connection.commit();

    return res.status(200).json({
      status: 'ok',
      mensaje: 'Orden de prioridades actualizado',
      orden: ordenFinal,
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error al reordenar prioridades:', error);

    return res.status(500).json({
      status: 'error',
      mensaje: 'Error al reordenar prioridades',
      detalle: error.message,
    });
  } finally {
    connection.release();
  }
};

// ===============================
// SUBMISIONES
// ===============================
async function buscarActividadDelUsuario(conexion, id, usuarioId, bloquear = false) {
  const [rows] = await conexion.query(
    `
      SELECT *
      FROM actividades
      WHERE id = ?
        AND usuario_id = ?
      LIMIT 1
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(id), Number(usuarioId)]
  );

  return rows && rows.length ? rows[0] : null;
}

// Si todas las submisiones están hechas y la misión sigue pendiente, se completa sola.
async function revisarAutoCompletado(connection, usuarioId, actividadId) {
  const actividad = await buscarActividadDelUsuario(connection, actividadId, usuarioId, true);

  if (!actividad || !estatusEsPendiente(actividad.estatus)) return null;

  const [conteo] = await connection.query(
    `
      SELECT COUNT(*) AS total, COALESCE(SUM(completada), 0) AS hechas
      FROM subactividades
      WHERE actividad_id = ?
        AND usuario_id = ?
    `,
    [Number(actividadId), Number(usuarioId)]
  );

  const total = Number(conteo?.[0]?.total || 0);
  const hechas = Number(conteo?.[0]?.hechas || 0);

  if (total === 0 || hechas < total) return null;

  return completarActividadInterna(connection, usuarioId, actividad);
}

function respuestaSubmisiones(res, mensaje, actividadId, submisiones, autoCompletado) {
  return res.status(200).json({
    status: 'ok',
    mensaje: autoCompletado ? '¡Completaste todas las submisiones! La misión quedó terminada.' : mensaje,
    actividad_id: Number(actividadId),
    submisiones,
    submisiones_total: submisiones.length,
    submisiones_completadas: submisiones.filter((s) => s.completada).length,
    mision_completada: !!autoCompletado,
    exp_ganada: autoCompletado ? autoCompletado.expGanada : 0,
    bono_mascota_porcentaje: autoCompletado ? autoCompletado.bonoPorcentaje : 0,
    monedas_ganadas: autoCompletado ? autoCompletado.monedasGanadas : 0,
    multiplicador: autoCompletado ? autoCompletado.multiplicador : 1,
    meta_dia: autoCompletado ? autoCompletado.metaDia : null,
    desglose: autoCompletado ? autoCompletado.desglose : null,
    usuario: autoCompletado ? autoCompletado.usuario : null,
    subio_nivel: autoCompletado ? autoCompletado.subioNivel : false,
  });
}

exports.verSubmisiones = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;
    const { id } = req.params;

    const actividad = await buscarActividadDelUsuario(db, id, usuario_id);

    if (!actividad) {
      return res.status(404).json({ status: 'error', mensaje: 'Misión no encontrada' });
    }

    const submisiones = await obtenerSubactividades(db, id, usuario_id);

    return respuestaSubmisiones(res, 'ok', id, submisiones, null);
  } catch (error) {
    console.error('Error al consultar submisiones:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al consultar submisiones', detalle: error.message });
  }
};

exports.agregarSubmision = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;
    const { id } = req.params;
    const nombres = limpiarListaSubmisiones(
      Array.isArray(req.body?.submisiones) ? req.body.submisiones : [req.body?.nombre]
    );

    if (nombres.length === 0) {
      return res.status(400).json({ status: 'error', mensaje: 'Escribe el nombre de la submisión' });
    }

    const actividad = await buscarActividadDelUsuario(db, id, usuario_id);

    if (!actividad) {
      return res.status(404).json({ status: 'error', mensaje: 'Misión no encontrada' });
    }

    if (!estatusEsPendiente(actividad.estatus)) {
      return res.status(400).json({ status: 'error', mensaje: 'Solo puedes agregar submisiones a misiones pendientes' });
    }

    const [maxRows] = await db.query(
      'SELECT COALESCE(MAX(orden), 0) AS maximo FROM subactividades WHERE actividad_id = ?',
      [Number(id)]
    );
    let orden = Number(maxRows?.[0]?.maximo || 0);

    for (const nombre of nombres) {
      orden += 1;
      await db.query(
        `
          INSERT INTO subactividades (actividad_id, usuario_id, nombre, completada, orden)
          VALUES (?, ?, ?, 0, ?)
        `,
        [Number(id), Number(usuario_id), nombre, orden]
      );
    }

    const submisiones = await obtenerSubactividades(db, id, usuario_id);

    return respuestaSubmisiones(res, 'Submisión agregada', id, submisiones, null);
  } catch (error) {
    console.error('Error al agregar submisión:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al agregar submisión', detalle: error.message });
  }
};

exports.editarSubmision = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { subId } = req.params;

    const [subs] = await connection.query(
      'SELECT * FROM subactividades WHERE id = ? AND usuario_id = ? LIMIT 1 FOR UPDATE',
      [Number(subId), Number(usuario_id)]
    );

    if (!subs || subs.length === 0) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', mensaje: 'Submisión no encontrada' });
    }

    const sub = subs[0];
    const actividad = await buscarActividadDelUsuario(connection, sub.actividad_id, usuario_id, true);

    if (!actividad || !estatusEsPendiente(actividad.estatus)) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'La misión ya no está pendiente' });
    }

    const nombre = req.body?.nombre === undefined ? sub.nombre : String(req.body.nombre || '').trim().slice(0, 200);

    if (!nombre) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'El nombre no puede quedar vacío' });
    }

    const completada =
      req.body?.completada === undefined
        ? Number(sub.completada || 0) === 1
        : req.body.completada === true || req.body.completada === 1 || req.body.completada === '1' || req.body.completada === 'true';

    await connection.query(
      `
        UPDATE subactividades
        SET nombre = ?,
            completada = ?,
            fecha_completada = ?
        WHERE id = ?
          AND usuario_id = ?
      `,
      [nombre, completada ? 1 : 0, completada ? fechaHoraMexico() : null, Number(subId), Number(usuario_id)]
    );

    const autoCompletado = completada
      ? await revisarAutoCompletado(connection, usuario_id, sub.actividad_id)
      : null;

    await connection.commit();

    const submisiones = await obtenerSubactividades(db, sub.actividad_id, usuario_id);

    return respuestaSubmisiones(res, 'Submisión actualizada', sub.actividad_id, submisiones, autoCompletado);
  } catch (error) {
    await connection.rollback();
    console.error('Error al editar submisión:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al editar submisión', detalle: error.message });
  } finally {
    connection.release();
  }
};

exports.eliminarSubmision = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = req.usuario?.id;
    const { subId } = req.params;

    const [subs] = await connection.query(
      'SELECT * FROM subactividades WHERE id = ? AND usuario_id = ? LIMIT 1 FOR UPDATE',
      [Number(subId), Number(usuario_id)]
    );

    if (!subs || subs.length === 0) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', mensaje: 'Submisión no encontrada' });
    }

    const sub = subs[0];
    const actividad = await buscarActividadDelUsuario(connection, sub.actividad_id, usuario_id, true);

    if (!actividad || !estatusEsPendiente(actividad.estatus)) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'La misión ya no está pendiente' });
    }

    await connection.query('DELETE FROM subactividades WHERE id = ? AND usuario_id = ?', [Number(subId), Number(usuario_id)]);

    const autoCompletado = await revisarAutoCompletado(connection, usuario_id, sub.actividad_id);

    await connection.commit();

    const submisiones = await obtenerSubactividades(db, sub.actividad_id, usuario_id);

    return respuestaSubmisiones(res, 'Submisión eliminada', sub.actividad_id, submisiones, autoCompletado);
  } catch (error) {
    await connection.rollback();
    console.error('Error al eliminar submisión:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar submisión', detalle: error.message });
  } finally {
    connection.release();
  }
};

// ===============================
// RESUMEN DEL TABLERO: progreso, racha, XP de la semana y metas del día
// ===============================
exports.verResumen = async (req, res) => {
  try {
    const usuario_id = Number(req.usuario?.id);

    if (!usuario_id) {
      return res.status(401).json({ status: 'error', mensaje: 'No hay usuario en sesión' });
    }

    // Abrir el inicio cuenta como "estuve en la app" (para los avisos de la mascota).
    await registrarActividad(db, usuario_id);

    const hoy = fechaHoyMexico();
    const hace7 = sumarDiasAFechaTexto(hoy, -6);
    const hace120 = sumarDiasAFechaTexto(hoy, -120);

    const [conteos] = await db.query(
      `
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN estatus = 'completada' THEN 1 ELSE 0 END), 0) AS terminadas,
          COALESCE(SUM(CASE WHEN estatus IN ('no_cumplida', 'fallida', 'vencida') THEN 1 ELSE 0 END), 0) AS vencidas,
          COALESCE(SUM(CASE WHEN estatus = 'pendiente' AND fecha_inicio <= ? THEN 1 ELSE 0 END), 0) AS en_proceso
        FROM actividades
        WHERE usuario_id = ?
      `,
      [fechaHoraMexico(), usuario_id]
    );

    // XP ganada por día (misiones + vida diaria)
    const [expMisiones] = await db.query(
      `
        SELECT DATE_FORMAT(fecha_completada, '%Y-%m-%d') AS dia,
               COALESCE(SUM(COALESCE(exp_ganada, valor_exp)), 0) AS exp
        FROM actividades
        WHERE usuario_id = ?
          AND estatus = 'completada'
          AND fecha_completada IS NOT NULL
          AND fecha_completada >= ?
        GROUP BY dia
      `,
      [usuario_id, `${hace120} 00:00:00`]
    );

    const [expDiarias] = await db.query(
      `
        SELECT DATE_FORMAT(completed_date, '%Y-%m-%d') AS dia,
               COALESCE(SUM(exp_awarded), 0) AS exp
        FROM daily_activity_logs
        WHERE user_id = ?
          AND completed_date >= ?
        GROUP BY dia
      `,
      [usuario_id, hace120]
    );

    const expPorDia = new Map();
    for (const row of [...expMisiones, ...expDiarias]) {
      expPorDia.set(row.dia, (expPorDia.get(row.dia) || 0) + Number(row.exp || 0));
    }

    const semana = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dia = sumarDiasAFechaTexto(hoy, -i);
      semana.push({ dia, exp: expPorDia.get(dia) || 0 });
    }
    const expSemana = semana.reduce((acc, d) => acc + d.exp, 0);

    // Racha: días seguidos con al menos una misión o actividad diaria cumplida.
    let racha = 0;
    let cursor = expPorDia.has(hoy) ? hoy : sumarDiasAFechaTexto(hoy, -1);
    while (expPorDia.has(cursor) && racha < 120) {
      racha += 1;
      cursor = sumarDiasAFechaTexto(cursor, -1);
    }

    // Meta de misiones: cada 15 completadas (misiones + vida diaria), no se reinicia por día.
    const metaDia = await estadoMetaDiaria(db, usuario_id);

    const [diariasHoy] = await db.query(
      `
        SELECT COUNT(*) AS total, COUNT(dal.id) AS hechas
        FROM daily_activities da
        LEFT JOIN daily_activity_logs dal
          ON dal.daily_activity_id = da.id
          AND dal.user_id = da.user_id
          AND dal.completed_date = ?
        WHERE da.user_id = ?
          AND da.deleted_at IS NULL
          AND da.is_active = 1
          AND JSON_CONTAINS(da.repeat_days, JSON_QUOTE(?))
      `,
      [hoy, usuario_id, codigoDiaMexico()]
    );

    const [misionesHoy] = await db.query(
      `
        SELECT COUNT(*) AS total,
               COALESCE(SUM(CASE WHEN estatus = 'completada' THEN 1 ELSE 0 END), 0) AS hechas
        FROM actividades
        WHERE usuario_id = ?
          AND fecha_fin >= ?
          AND fecha_fin <= ?
      `,
      [usuario_id, `${hoy} 00:00:00`, `${hoy} 23:59:59`]
    );

    const c = conteos[0] || {};
    const terminadas = Number(c.terminadas || 0);
    const vencidas = Number(c.vencidas || 0);
    const cerradas = terminadas + vencidas;
    const metasTotal = Number(diariasHoy[0]?.total || 0) + Number(misionesHoy[0]?.total || 0);
    const metasHechas = Number(diariasHoy[0]?.hechas || 0) + Number(misionesHoy[0]?.hechas || 0);

    return res.status(200).json({
      status: 'ok',
      fecha_hoy: hoy,
      server_time: fechaHoraMexico(),
      server_timezone: ZONA_HORARIA_APP,
      progreso: {
        total: Number(c.total || 0),
        terminadas,
        en_proceso: Number(c.en_proceso || 0),
        vencidas,
        porcentaje: cerradas === 0 ? 0 : Math.round((terminadas / cerradas) * 100),
      },
      racha_dias: racha,
      exp_semana: expSemana,
      exp_por_dia: semana,
      // total/completadas/porcentaje se quedan para apps viejas, pero ahora significan la meta de 10.
      metas_dia: {
        ...metaDia,
        total: metaDia.meta,
        completadas: metaDia.progreso,
        programadas_hoy: metasTotal,
        programadas_hechas: metasHechas,
      },
    });
  } catch (error) {
    console.error('Error al consultar resumen:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al consultar el resumen', detalle: error.message });
  }
};

// Guarda solo las notas/descripcion (sin recalcular fechas).
exports.editarDescripcion = async (req, res) => {
  try {
    const usuario_id = req.usuario?.id;
    const { id } = req.params;
    const descripcion = String(req.body?.descripcion ?? '').trim();

    const [resultado] = await db.query(
      'UPDATE actividades SET descripcion = ? WHERE id = ? AND usuario_id = ?',
      [descripcion || null, Number(id), Number(usuario_id)]
    );

    if (!resultado.affectedRows) {
      return res.status(404).json({ status: 'error', mensaje: 'Misión no encontrada' });
    }

    return res.status(200).json({ status: 'ok', mensaje: 'Notas guardadas', id: Number(id), descripcion: descripcion || null });
  } catch (error) {
    console.error('Error al guardar notas:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al guardar las notas', detalle: error.message });
  }
};


// ===============================
// MULTIPLICADOR x2 (premio de la ruleta de la tortuga)
// PUT  /actividades/:id/multiplicador  -> usa uno en esta misión
// DELETE /actividades/:id/multiplicador -> lo regresa al inventario
// ===============================
exports.usarMultiplicador = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = Number(req.usuario?.id);
    const { id } = req.params;
    const actividad = await buscarActividadDelUsuario(connection, id, usuario_id, true);

    if (!actividad) {
      await connection.rollback();
      return res.status(404).json({ status: 'error', mensaje: 'Misión no encontrada' });
    }

    if (!estatusEsPendiente(actividad.estatus)) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'Solo puedes usarlo en misiones pendientes' });
    }

    if (Number(actividad.multiplicador || 1) >= 2) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'Esta misión ya tiene el x2' });
    }

    const juego = await obtenerJuego(connection, usuario_id, true);

    if (juego.multiplicadores < 1) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'No tienes multiplicadores. Gánalos en la ruleta de la tortuga.' });
    }

    await connection.query(
      'UPDATE usuario_juego SET multiplicadores = multiplicadores - 1 WHERE usuario_id = ?',
      [usuario_id]
    );
    await connection.query(
      'UPDATE actividades SET multiplicador = 2 WHERE id = ? AND usuario_id = ?',
      [Number(id), usuario_id]
    );

    await connection.commit();

    return res.status(200).json({
      status: 'ok',
      mensaje: '¡x2 activado! Esta misión dará el doble de XP al completarla.',
      multiplicadores: juego.multiplicadores - 1,
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error al usar multiplicador:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al usar el multiplicador', detalle: error.message });
  } finally {
    connection.release();
  }
};

exports.quitarMultiplicador = async (req, res) => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const usuario_id = Number(req.usuario?.id);
    const { id } = req.params;
    const actividad = await buscarActividadDelUsuario(connection, id, usuario_id, true);

    if (!actividad || !estatusEsPendiente(actividad.estatus) || Number(actividad.multiplicador || 1) < 2) {
      await connection.rollback();
      return res.status(400).json({ status: 'error', mensaje: 'Esta misión no tiene un x2 que quitar' });
    }

    await obtenerJuego(connection, usuario_id, true);
    await connection.query('UPDATE actividades SET multiplicador = 1 WHERE id = ? AND usuario_id = ?', [Number(id), usuario_id]);
    await connection.query('UPDATE usuario_juego SET multiplicadores = multiplicadores + 1 WHERE usuario_id = ?', [usuario_id]);

    await connection.commit();

    return res.status(200).json({ status: 'ok', mensaje: 'Se regresó el x2 a tu inventario.' });
  } catch (error) {
    await connection.rollback();
    console.error('Error al quitar multiplicador:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al quitar el multiplicador', detalle: error.message });
  } finally {
    connection.release();
  }
};
