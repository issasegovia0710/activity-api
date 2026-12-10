// Mascotas (versión 2.1.0): varias mascotas, equipo de 3, estancia, objetos, tienda, ruleta y recuperar XP.
const crypto = require('crypto');
const db = require('../config/db');
const { fechaHoraMexico, fechaHoyMexico, partesFechaMexico } = require('../utils/tiempo');
const { sumarExpUsuario } = require('../utils/progreso');
const {
  FECHA_LANZAMIENTO,
  ESPECIES,
  ITEMS,
  MAX_OBJETOS_POR_MASCOTA,
  POSICIONES,
  COSTO_RECUPERAR_EXP,
  costoNivelMascota,
  invertirEnMascota,
  yaDisponible,
  segundosHasta,
  probabilidadesRuleta,
  girosPorDia,
  elegirPremio,
  calcularBonos,
} = require('../utils/juego');
const {
  obtenerMascotas,
  obtenerObjetos,
  obtenerJuego,
  asegurarMascotas,
} = require('../utils/datosJuego');

const ACCIONES = {
  acariciar: { animo: 6, mensaje: '¡Le encantan las caricias!', reaccion: 'feliz' },
  jugar: { animo: 12, mensaje: '¡Jugaron a la pelota y está emocionada!', reaccion: 'sorpresa' },
  premio: { animo: 18, mensaje: '¡Ñam! Se comió su premio con gusto.', reaccion: 'feliz' },
  explorar: { animo: 10, mensaje: 'Salieron a explorar el bosque. ¡Se ve decidida!', reaccion: 'decidida' },
};

const HABILIDADES = {
  lobo: 'Compañera fiel: +1% de XP por cada nivel mientras está en tu equipo.',
  tortuga: 'Ruleta diaria: gira una vez al día para ganar XP o un multiplicador x2 (2 giros al nivel 50). Debe estar en tu equipo.',
};

// ---------------- Utilidades ----------------

function horasEntre(desdeTexto, hastaTexto) {
  if (!desdeTexto) return 0;
  const a = Date.parse(String(desdeTexto).replace(' ', 'T') + 'Z');
  const b = Date.parse(String(hastaTexto).replace(' ', 'T') + 'Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, (b - a) / 3600000);
}

function animoActual(m, ahora) {
  const base = Number(m.animo ?? 80);
  return Math.max(10, Math.min(100, Math.round(base - horasEntre(m.ultima_interaccion, ahora) * 2)));
}

function estadoMascota(animo) {
  const hora = Number(partesFechaMexico().hour);
  if (hora >= 23 || hora < 7) return 'dormida';
  if (animo >= 70) return 'feliz';
  if (animo >= 40) return 'tranquila';
  return 'aburrida';
}

function formatearMascota(m, objetos, ahora) {
  const costo = costoNivelMascota(m.nivel);
  const animo = animoActual(m, ahora);

  return {
    id: m.id,
    especie: m.especie,
    nombre: m.nombre,
    nivel: m.nivel,
    exp_progreso: m.exp_progreso,
    costo_siguiente_nivel: costo,
    falta_siguiente_nivel: Math.max(0, costo - m.exp_progreso),
    porcentaje_nivel: Math.floor((m.exp_progreso / costo) * 100),
    exp_invertida_total: m.exp_invertida_total,
    bono_porcentaje: m.nivel,
    animo,
    estado: estadoMascota(animo),
    posicion: m.posicion,
    en_equipo: m.posicion != null,
    objetos: objetos.filter((o) => o.mascota_id === m.id).map((o) => o.item),
    habilidad: HABILIDADES[m.especie] || null,
  };
}

async function obtenerExpUsuario(conexion, usuarioId) {
  const [rows] = await conexion.query('SELECT exp FROM usuario WHERE id = ? LIMIT 1', [Number(usuarioId)]);
  return rows.length ? Number(rows[0].exp || 0) : 0;
}

async function estadoRuleta(conexion, usuarioId, mascotas, hoy) {
  const tortuga = mascotas.find((m) => m.especie === 'tortuga') || null;
  const lanzada = yaDisponible(FECHA_LANZAMIENTO, hoy);
  const nivel = tortuga ? tortuga.nivel : 0;
  const porDia = girosPorDia(nivel);

  const [rows] = await conexion.query(
    'SELECT COUNT(*) AS total FROM ruleta_giros WHERE usuario_id = ? AND fecha = ?',
    [Number(usuarioId), hoy]
  );
  const hoyGirados = Number(rows?.[0]?.total || 0);

  let motivo = null;
  if (!lanzada) motivo = `Se desbloquea el ${FECHA_LANZAMIENTO.split('-').reverse().join('/')}`;
  else if (!tortuga) motivo = 'Necesitas a la tortuga';
  else if (tortuga.posicion == null) motivo = 'Pon a la tortuga en tu equipo (posición 1 a 3) para activar la ruleta';

  return {
    disponible: !motivo,
    motivo,
    nivel_tortuga: nivel,
    giros_por_dia: porDia,
    giros_hoy: hoyGirados,
    giros_restantes: motivo ? 0 : Math.max(0, porDia - hoyGirados),
    segundos_para_desbloqueo: lanzada ? 0 : segundosHasta(FECHA_LANZAMIENTO),
    premios: probabilidadesRuleta(nivel).map(({ peso, ...resto }) => resto),
  };
}

async function construirEstado(conexion, usuarioId) {
  await asegurarMascotas(conexion, usuarioId);

  const hoy = fechaHoyMexico();
  const ahora = fechaHoraMexico();
  const mascotas = await obtenerMascotas(conexion, usuarioId);
  const objetos = await obtenerObjetos(conexion, usuarioId);
  const juego = await obtenerJuego(conexion, usuarioId);
  const expTotal = await obtenerExpUsuario(conexion, usuarioId);
  const invertida = mascotas.reduce((acc, m) => acc + m.exp_invertida_total, 0);
  const bonos = calcularBonos(mascotas, objetos);
  const lanzado = yaDisponible(FECHA_LANZAMIENTO, hoy);

  const bloqueadas = Object.entries(ESPECIES)
    .filter(([especie, info]) => !mascotas.some((m) => m.especie === especie) && !yaDisponible(info.disponible_desde, hoy))
    .map(([especie, info]) => ({
      especie,
      nombre: info.nombre,
      disponible_desde: info.disponible_desde,
      segundos_restantes: segundosHasta(info.disponible_desde),
      habilidad: HABILIDADES[especie] || null,
    }));

  const formateadas = mascotas.map((m) => formatearMascota(m, objetos, ahora));

  return {
    status: 'ok',
    mascotas: formateadas,
    lider: formateadas.find((m) => m.posicion === 1) || null,
    equipo: POSICIONES.map((p) => {
      const m = formateadas.find((x) => x.posicion === p);
      return m ? m.id : null;
    }),
    bloqueadas,
    monedas: juego.monedas,
    multiplicadores: juego.multiplicadores,
    recuperacion_gratis: juego.recuperacion_gratis,
    costo_recuperar: COSTO_RECUPERAR_EXP,
    exp_total: expTotal,
    exp_invertida_total: invertida,
    // Tu XP total y tu nivel no bajan: las mascotas usan la XP que aún no has invertido.
    saldo_exp: Math.max(0, expTotal - invertida),
    bonos,
    max_objetos_por_mascota: MAX_OBJETOS_POR_MASCOTA,
    objetos: Object.entries(ITEMS).map(([id, item]) => {
      const propio = objetos.find((o) => o.item === id);
      return {
        id,
        ...item,
        comprado: !!propio,
        mascota_id: propio ? propio.mascota_id : null,
      };
    }),
    tienda: {
      abierta: lanzado,
      abre: FECHA_LANZAMIENTO,
      segundos_restantes: lanzado ? 0 : segundosHasta(FECHA_LANZAMIENTO),
    },
    fecha_lanzamiento: FECHA_LANZAMIENTO,
    ruleta: await estadoRuleta(conexion, usuarioId, mascotas, hoy),
    server_time: ahora,
  };
}

function manejarError(res, error, mensaje) {
  console.error(mensaje, error);
  return res.status(500).json({ status: 'error', mensaje, detalle: error.message });
}

async function buscarMascota(conexion, usuarioId, id, bloquear = false) {
  const mascotas = await obtenerMascotas(conexion, usuarioId, bloquear);
  return { mascota: mascotas.find((m) => m.id === Number(id)) || null, mascotas };
}

// Ejecuta `trabajo` en una transacción y responde con el estado completo.
async function enTransaccion(req, res, mensajeError, trabajo) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();
    const usuarioId = Number(req.usuario?.id);
    await asegurarMascotas(connection, usuarioId);

    const resultado = await trabajo(connection, usuarioId);

    if (resultado && resultado.error) {
      await connection.rollback();
      return res.status(resultado.codigo || 400).json({ status: 'error', mensaje: resultado.error });
    }

    const estado = await construirEstado(connection, usuarioId);
    await connection.commit();

    return res.status(200).json({ ...estado, ...(resultado || {}) });
  } catch (error) {
    await connection.rollback();
    return manejarError(res, error, mensajeError);
  } finally {
    connection.release();
  }
}

// ---------------- Endpoints ----------------

exports.verEstado = async (req, res) => {
  try {
    const estado = await construirEstado(db, Number(req.usuario?.id));
    return res.status(200).json(estado);
  } catch (error) {
    return manejarError(res, error, 'Error al consultar tus mascotas');
  }
};

// Compatibilidad con la app anterior: GET /api/mascota devuelve la mascota líder.
exports.verMascotaLider = async (req, res) => {
  try {
    const estado = await construirEstado(db, Number(req.usuario?.id));
    return res.status(200).json({ ...estado, mascota: estado.lider || estado.mascotas[0] || null });
  } catch (error) {
    return manejarError(res, error, 'Error al consultar la mascota');
  }
};

exports.invertirExp = (req, res) =>
  enTransaccion(req, res, 'Error al invertir XP en la mascota', async (conn, uid) => {
    const { mascota, mascotas } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const expTotal = await obtenerExpUsuario(conn, uid);
    const invertida = mascotas.reduce((acc, m) => acc + m.exp_invertida_total, 0);
    const saldo = Math.max(0, expTotal - invertida);

    const cantidad =
      req.body?.subir_nivel === true || req.body?.subir_nivel === 'true'
        ? costoNivelMascota(mascota.nivel) - mascota.exp_progreso
        : Math.floor(Number(req.body?.cantidad));

    if (!Number.isFinite(cantidad) || cantidad <= 0) return { error: 'Escribe una cantidad de XP mayor a 0' };
    if (cantidad > saldo) return { error: `No te alcanza: necesitas ${cantidad} XP y tienes ${saldo} XP disponibles` };

    const r = invertirEnMascota(mascota.nivel, mascota.exp_progreso, cantidad);

    await conn.query(
      `
        UPDATE mascotas_usuario
        SET nivel = ?, exp_progreso = ?, exp_invertida_total = exp_invertida_total + ?,
            animo = LEAST(100, animo + ?), ultima_interaccion = ?
        WHERE id = ? AND usuario_id = ?
      `,
      [r.nivel, r.progreso, cantidad, r.nivelesSubidos > 0 ? 25 : 5, fechaHoraMexico(), mascota.id, uid]
    );

    return {
      mensaje:
        r.nivelesSubidos > 0
          ? `¡${mascota.nombre} subió al nivel ${r.nivel}!`
          : `Invertiste ${cantidad} XP en ${mascota.nombre}.`,
      mascota_id: mascota.id,
      exp_invertida: cantidad,
      niveles_subidos: r.nivelesSubidos,
    };
  });

exports.interactuar = (req, res) =>
  enTransaccion(req, res, 'Error al interactuar con la mascota', async (conn, uid) => {
    const { mascota } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const accion = String(req.body?.accion || '').trim().toLowerCase();
    const config = ACCIONES[accion];
    if (!config) return { error: 'Acción no válida' };

    const ahora = fechaHoraMexico();
    const nuevo = Math.min(100, animoActual(mascota, ahora) + config.animo);

    await conn.query(
      'UPDATE mascotas_usuario SET animo = ?, ultima_interaccion = ? WHERE id = ? AND usuario_id = ?',
      [nuevo, ahora, mascota.id, uid]
    );

    return { mensaje: config.mensaje, reaccion: config.reaccion, mascota_id: mascota.id };
  });

exports.cambiarNombre = (req, res) =>
  enTransaccion(req, res, 'Error al cambiar el nombre', async (conn, uid) => {
    const { mascota } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const nombre = String(req.body?.nombre || '').trim().slice(0, 60);
    if (!nombre) return { error: 'Escribe un nombre' };

    await conn.query('UPDATE mascotas_usuario SET nombre = ? WHERE id = ? AND usuario_id = ?', [nombre, mascota.id, uid]);
    return { mensaje: 'Nombre actualizado', mascota_id: mascota.id };
  });

// Pone la mascota en una posición del equipo (1, 2 o 3) o la manda a la estancia (null).
// Si la posición estaba ocupada, intercambian lugares.
exports.cambiarPosicion = (req, res) =>
  enTransaccion(req, res, 'Error al cambiar de posición', async (conn, uid) => {
    const { mascota, mascotas } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const valor = req.body?.posicion;
    const nueva = valor === null || valor === undefined || valor === '' ? null : Number(valor);

    if (nueva !== null && !POSICIONES.includes(nueva)) return { error: 'La posición debe ser 1, 2 o 3' };
    if (nueva === mascota.posicion) return { mensaje: 'Sin cambios', mascota_id: mascota.id };

    const otra = nueva === null ? null : mascotas.find((m) => m.posicion === nueva && m.id !== mascota.id);

    if (otra) {
      await conn.query('UPDATE mascotas_usuario SET posicion = ? WHERE id = ? AND usuario_id = ?', [mascota.posicion, otra.id, uid]);
    }

    await conn.query('UPDATE mascotas_usuario SET posicion = ? WHERE id = ? AND usuario_id = ?', [nueva, mascota.id, uid]);

    return {
      mensaje:
        nueva === null
          ? `${mascota.nombre} se fue a descansar a la estancia.`
          : `${mascota.nombre} ahora va en la posición ${nueva}.`,
      mascota_id: mascota.id,
    };
  });

// Regresa toda la XP invertida en una mascota (vuelve a nivel 0).
// Cuesta 5 monedas; la primera vez es gratis.
exports.recuperarExp = (req, res) =>
  enTransaccion(req, res, 'Error al recuperar la XP', async (conn, uid) => {
    const { mascota } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };
    if (mascota.exp_invertida_total <= 0) return { error: `${mascota.nombre} no tiene XP invertida que recuperar` };

    const juego = await obtenerJuego(conn, uid, true);
    let gratis = false;

    if (juego.recuperacion_gratis) {
      gratis = true;
      await conn.query('UPDATE usuario_juego SET recuperacion_gratis = 0 WHERE usuario_id = ?', [uid]);
    } else if (juego.monedas >= COSTO_RECUPERAR_EXP) {
      await conn.query('UPDATE usuario_juego SET monedas = monedas - ? WHERE usuario_id = ?', [COSTO_RECUPERAR_EXP, uid]);
    } else {
      return { error: `Necesitas ${COSTO_RECUPERAR_EXP} monedas para recuperar la XP (tienes ${juego.monedas})` };
    }

    await conn.query(
      'UPDATE mascotas_usuario SET nivel = 0, exp_progreso = 0, exp_invertida_total = 0 WHERE id = ? AND usuario_id = ?',
      [mascota.id, uid]
    );

    return {
      mensaje: `Recuperaste ${mascota.exp_invertida_total} XP de ${mascota.nombre}${gratis ? ' (gratis)' : ` por ${COSTO_RECUPERAR_EXP} monedas`}. Ya puedes volver a invertirla.`,
      mascota_id: mascota.id,
      exp_recuperada: mascota.exp_invertida_total,
      fue_gratis: gratis,
    };
  });

exports.equipar = (req, res) =>
  enTransaccion(req, res, 'Error al equipar el objeto', async (conn, uid) => {
    const { mascota } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const item = String(req.body?.item || '').trim().toLowerCase();
    if (!ITEMS[item]) return { error: 'Ese objeto no existe' };

    const objetos = await obtenerObjetos(conn, uid, true);
    const propio = objetos.find((o) => o.item === item);
    if (!propio) return { error: 'Primero compra ese objeto en la tienda' };
    if (propio.mascota_id === mascota.id) return { mensaje: 'Ya lo tiene puesto', mascota_id: mascota.id };

    const puestos = objetos.filter((o) => o.mascota_id === mascota.id).length;
    if (puestos >= MAX_OBJETOS_POR_MASCOTA) {
      return { error: `${mascota.nombre} ya tiene ${MAX_OBJETOS_POR_MASCOTA} objetos. Quítale uno primero.` };
    }

    await conn.query('UPDATE inventario_items SET mascota_id = ? WHERE id = ? AND usuario_id = ?', [mascota.id, propio.id, uid]);

    return { mensaje: `${mascota.nombre} ahora lleva ${ITEMS[item].nombre}.`, mascota_id: mascota.id };
  });

exports.desequipar = (req, res) =>
  enTransaccion(req, res, 'Error al quitar el objeto', async (conn, uid) => {
    const { mascota } = await buscarMascota(conn, uid, req.params.id, true);
    if (!mascota) return { error: 'Mascota no encontrada', codigo: 404 };

    const item = String(req.body?.item || '').trim().toLowerCase();
    if (!ITEMS[item]) return { error: 'Ese objeto no existe' };

    await conn.query(
      'UPDATE inventario_items SET mascota_id = NULL WHERE usuario_id = ? AND item = ? AND mascota_id = ?',
      [uid, item, mascota.id]
    );

    return { mensaje: `Le quitaste ${ITEMS[item].nombre} a ${mascota.nombre}.`, mascota_id: mascota.id };
  });

exports.comprar = (req, res) =>
  enTransaccion(req, res, 'Error al comprar', async (conn, uid) => {
    if (!yaDisponible(FECHA_LANZAMIENTO)) {
      return { error: `La tienda abre el ${FECHA_LANZAMIENTO.split('-').reverse().join('/')}` };
    }

    const item = String(req.body?.item || '').trim().toLowerCase();
    const info = ITEMS[item];
    if (!info) return { error: 'Ese objeto no existe' };

    const objetos = await obtenerObjetos(conn, uid, true);
    if (objetos.some((o) => o.item === item)) return { error: 'Ya tienes este objeto' };

    const juego = await obtenerJuego(conn, uid, true);
    if (juego.monedas < info.precio) {
      return { error: `Te faltan ${info.precio - juego.monedas} monedas (cuesta ${info.precio})` };
    }

    await conn.query('UPDATE usuario_juego SET monedas = monedas - ? WHERE usuario_id = ?', [info.precio, uid]);
    await conn.query(
      'INSERT INTO inventario_items (usuario_id, item, mascota_id, comprado_at) VALUES (?, ?, NULL, ?)',
      [uid, item, fechaHoraMexico()]
    );

    return { mensaje: `¡Compraste ${info.nombre}! Equípalo a una mascota.`, item };
  });

exports.verRuleta = async (req, res) => {
  try {
    const uid = Number(req.usuario?.id);
    await asegurarMascotas(db, uid);
    const mascotas = await obtenerMascotas(db, uid);
    const ruleta = await estadoRuleta(db, uid, mascotas, fechaHoyMexico());
    return res.status(200).json({ status: 'ok', ruleta, server_time: fechaHoraMexico() });
  } catch (error) {
    return manejarError(res, error, 'Error al consultar la ruleta');
  }
};

exports.girarRuleta = (req, res) =>
  enTransaccion(req, res, 'Error al girar la ruleta', async (conn, uid) => {
    // Bloquea la fila del juego para que no se pueda girar dos veces al mismo tiempo.
    await obtenerJuego(conn, uid, true);

    const hoy = fechaHoyMexico();
    const mascotas = await obtenerMascotas(conn, uid);
    const estado = await estadoRuleta(conn, uid, mascotas, hoy);

    if (!estado.disponible) return { error: estado.motivo };
    if (estado.giros_restantes <= 0) return { error: 'Ya usaste tus giros de hoy. Vuelve mañana.' };

    const probabilidades = probabilidadesRuleta(estado.nivel_tortuga);
    const aleatorio = crypto.randomInt(0, 1000000) / 1000000;
    const premio = elegirPremio(probabilidades, aleatorio);
    const indice = probabilidades.findIndex((p) => p.id === premio.id);

    await conn.query(
      'INSERT INTO ruleta_giros (usuario_id, fecha, premio, exp, created_at) VALUES (?, ?, ?, ?, ?)',
      [uid, hoy, premio.id, premio.exp, fechaHoraMexico()]
    );

    let progreso = null;

    if (premio.tipo === 'exp') {
      progreso = await sumarExpUsuario(conn, uid, premio.exp);
    } else {
      await conn.query('UPDATE usuario_juego SET multiplicadores = multiplicadores + 1 WHERE usuario_id = ?', [uid]);
    }

    return {
      mensaje:
        premio.tipo === 'exp'
          ? `¡Ganaste ${premio.nombre}!`
          : '¡Ganaste un multiplicador x2! Úsalo en una misión para ganar el doble de XP.',
      premio: { id: premio.id, tipo: premio.tipo, exp: premio.exp, nombre: premio.nombre, indice },
      usuario: progreso ? progreso.usuario : null,
      nivel_info: progreso ? progreso.nivelInfo : null,
      subio_nivel: progreso ? progreso.subioNivel : false,
    };
  });
