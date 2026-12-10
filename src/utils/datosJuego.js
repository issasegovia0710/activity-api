// Acceso a datos del juego: mascotas del usuario, objetos, monedas y bonos.
const { fechaHoyMexico } = require('./tiempo');
const { ESPECIES, POSICIONES, yaDisponible, calcularBonos } = require('./juego');

const COLUMNAS_MASCOTA = `
  id,
  usuario_id,
  especie,
  nombre,
  nivel,
  exp_progreso,
  exp_invertida_total,
  animo,
  DATE_FORMAT(ultima_interaccion, '%Y-%m-%d %H:%i:%s') AS ultima_interaccion,
  posicion
`;

async function obtenerMascotas(conexion, usuarioId, bloquear = false) {
  const [rows] = await conexion.query(
    `
      SELECT ${COLUMNAS_MASCOTA}
      FROM mascotas_usuario
      WHERE usuario_id = ?
      ORDER BY (posicion IS NULL) ASC, posicion ASC, id ASC
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(usuarioId)]
  );

  return rows.map((m) => ({
    ...m,
    id: Number(m.id),
    nivel: Number(m.nivel || 0),
    exp_progreso: Number(m.exp_progreso || 0),
    exp_invertida_total: Number(m.exp_invertida_total || 0),
    animo: Number(m.animo ?? 80),
    posicion: m.posicion == null ? null : Number(m.posicion),
  }));
}

async function obtenerObjetos(conexion, usuarioId, bloquear = false) {
  const [rows] = await conexion.query(
    `
      SELECT id, item, mascota_id, DATE_FORMAT(comprado_at, '%Y-%m-%d %H:%i:%s') AS comprado_at
      FROM inventario_items
      WHERE usuario_id = ?
      ORDER BY id ASC
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(usuarioId)]
  );

  return rows.map((o) => ({
    ...o,
    id: Number(o.id),
    mascota_id: o.mascota_id == null ? null : Number(o.mascota_id),
  }));
}

async function obtenerJuego(conexion, usuarioId, bloquear = false) {
  await conexion.query('INSERT IGNORE INTO usuario_juego (usuario_id) VALUES (?)', [Number(usuarioId)]);

  const [rows] = await conexion.query(
    `
      SELECT usuario_id, monedas, multiplicadores, recuperacion_gratis
      FROM usuario_juego
      WHERE usuario_id = ?
      LIMIT 1
      ${bloquear ? 'FOR UPDATE' : ''}
    `,
    [Number(usuarioId)]
  );

  const fila = rows[0] || {};

  return {
    monedas: Number(fila.monedas || 0),
    multiplicadores: Number(fila.multiplicadores || 0),
    recuperacion_gratis: Number(fila.recuperacion_gratis ?? 1) === 1,
  };
}

// Crea las mascotas que falten:
// - El lobo (pasando nivel, nombre y XP de la tabla vieja `mascota`).
// - La tortuga, a partir del día de lanzamiento, en el primer lugar libre del equipo.
async function asegurarMascotas(conexion, usuarioId) {
  const uid = Number(usuarioId);
  const existentes = await obtenerMascotas(conexion, uid);
  const especies = new Set(existentes.map((m) => m.especie));

  if (!especies.has('lobo')) {
    let vieja = null;

    try {
      const [rows] = await conexion.query(
        `
          SELECT nombre, nivel, exp_progreso, exp_invertida_total, animo,
                 DATE_FORMAT(ultima_interaccion, '%Y-%m-%d %H:%i:%s') AS ultima_interaccion
          FROM mascota
          WHERE usuario_id = ?
          LIMIT 1
        `,
        [uid]
      );
      vieja = rows[0] || null;
    } catch (_) {
      vieja = null;
    }

    const ocupadas = new Set(existentes.map((m) => m.posicion).filter((p) => p != null));
    const libre = POSICIONES.find((p) => !ocupadas.has(p)) ?? null;

    await conexion.query(
      `
        INSERT IGNORE INTO mascotas_usuario
          (usuario_id, especie, nombre, nivel, exp_progreso, exp_invertida_total, animo, ultima_interaccion, posicion)
        VALUES (?, 'lobo', ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        uid,
        vieja?.nombre || ESPECIES.lobo.nombre,
        Number(vieja?.nivel || 0),
        Number(vieja?.exp_progreso || 0),
        Number(vieja?.exp_invertida_total || 0),
        Number(vieja?.animo ?? 80),
        vieja?.ultima_interaccion || null,
        libre,
      ]
    );
  }

  if (!especies.has('tortuga') && yaDisponible(ESPECIES.tortuga.disponible_desde, fechaHoyMexico())) {
    const actuales = await obtenerMascotas(conexion, uid);
    const ocupadas = new Set(actuales.map((m) => m.posicion).filter((p) => p != null));
    const libre = POSICIONES.find((p) => !ocupadas.has(p)) ?? null;

    await conexion.query(
      `
        INSERT IGNORE INTO mascotas_usuario (usuario_id, especie, nombre, posicion)
        VALUES (?, 'tortuga', ?, ?)
      `,
      [uid, ESPECIES.tortuga.nombre, libre]
    );
  }
}

async function obtenerBonosUsuario(conexion, usuarioId) {
  await asegurarMascotas(conexion, usuarioId);
  const mascotas = await obtenerMascotas(conexion, usuarioId);
  const objetos = await obtenerObjetos(conexion, usuarioId);
  return calcularBonos(mascotas, objetos);
}

async function sumarMonedas(conexion, usuarioId, cantidad) {
  await conexion.query('INSERT IGNORE INTO usuario_juego (usuario_id) VALUES (?)', [Number(usuarioId)]);
  await conexion.query(
    'UPDATE usuario_juego SET monedas = GREATEST(monedas + ?, 0) WHERE usuario_id = ?',
    [Number(cantidad) || 0, Number(usuarioId)]
  );
}

module.exports = {
  obtenerMascotas,
  obtenerObjetos,
  obtenerJuego,
  asegurarMascotas,
  obtenerBonosUsuario,
  sumarMonedas,
};
