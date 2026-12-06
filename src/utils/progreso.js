// Reglas de experiencia: niveles del usuario, bono de la mascota y costos de nivel de la mascota.

// Costo para subir la mascota desde `nivelActual` al siguiente.
// Nivel 0 -> 1 ... 19 -> 20: 15000. Desde el nivel 20: 17500. Desde el 40: 20000. Cada 20 niveles +2500.
function costoNivelMascota(nivelActual) {
  const nivel = Math.max(0, Math.floor(Number(nivelActual) || 0));
  return 15000 + 2500 * Math.floor(nivel / 20);
}

// Cada nivel de la mascota da +1% de XP en las misiones.
function porcentajeBonoMascota(nivelMascota) {
  return Math.max(0, Math.floor(Number(nivelMascota) || 0));
}

function aplicarBonoMascota(expBase, nivelMascota) {
  const base = Math.max(0, Number(expBase) || 0);
  const porcentaje = porcentajeBonoMascota(nivelMascota);
  return Math.round(base * (1 + porcentaje / 100));
}

// Aplica una inversión de XP: devuelve el nuevo nivel y el progreso restante.
function invertirEnMascota(nivelActual, progresoActual, cantidad) {
  let nivel = Math.max(0, Math.floor(Number(nivelActual) || 0));
  let progreso = Math.max(0, Math.floor(Number(progresoActual) || 0)) + Math.max(0, Math.floor(Number(cantidad) || 0));
  let nivelesSubidos = 0;

  while (progreso >= costoNivelMascota(nivel)) {
    progreso -= costoNivelMascota(nivel);
    nivel += 1;
    nivelesSubidos += 1;
  }

  return { nivel, progreso, nivelesSubidos };
}

function rangoPorNivel(nivel) {
  const n = Number(nivel) || 0;
  if (n >= 50) return 'Leyenda';
  if (n >= 40) return 'Héroe';
  if (n >= 30) return 'Guardián';
  if (n >= 20) return 'Explorador';
  if (n >= 10) return 'Aventurero';
  return 'Novato';
}

async function calcularNivelPorExp(conexion, exp) {
  const expNumerica = Number(exp || 0);

  const [nivelRows] = await conexion.query(
    `
      SELECT id, nivel, exp_necesario
      FROM nivel
      WHERE exp_necesario <= ?
      ORDER BY exp_necesario DESC
      LIMIT 1
    `,
    [expNumerica]
  );

  const nivelActual = nivelRows[0] || { id: 1, nivel: 1, exp_necesario: 0 };

  const [siguienteRows] = await conexion.query(
    `
      SELECT id, nivel, exp_necesario
      FROM nivel
      WHERE exp_necesario > ?
      ORDER BY exp_necesario ASC
      LIMIT 1
    `,
    [Number(nivelActual.exp_necesario)]
  );

  const siguienteNivel = siguienteRows[0] || null;
  const expNivelActual = Number(nivelActual.exp_necesario || 0);
  const expSiguienteNivel = siguienteNivel ? Number(siguienteNivel.exp_necesario || 0) : expNivelActual;
  const expEnNivel = expNumerica - expNivelActual;
  const expParaSubir = siguienteNivel ? expSiguienteNivel - expNumerica : 0;
  const rangoNivel = siguienteNivel ? expSiguienteNivel - expNivelActual : 1;
  const porcentaje = siguienteNivel
    ? Math.max(0, Math.min(100, Math.floor((expEnNivel / rangoNivel) * 100)))
    : 100;

  return {
    nivel: Number(nivelActual.nivel || 1),
    rango: rangoPorNivel(nivelActual.nivel || 1),
    exp_actual: expNumerica,
    exp_nivel_actual: expNivelActual,
    siguiente_nivel: siguienteNivel ? Number(siguienteNivel.nivel) : null,
    exp_siguiente_nivel: siguienteNivel ? expSiguienteNivel : null,
    exp_en_nivel: expEnNivel,
    exp_para_subir: expParaSubir,
    porcentaje,
  };
}

async function obtenerNivelMascota(conexion, usuarioId) {
  const [rows] = await conexion.query(
    'SELECT nivel FROM mascota WHERE usuario_id = ? LIMIT 1',
    [Number(usuarioId)]
  );
  return rows && rows.length ? Number(rows[0].nivel || 0) : 0;
}

// Suma XP al usuario, actualiza su nivel y devuelve el usuario actualizado.
async function sumarExpUsuario(conexion, usuarioId, cantidad) {
  const [previos] = await conexion.query(
    'SELECT id, nivel FROM usuario WHERE id = ? LIMIT 1 FOR UPDATE',
    [Number(usuarioId)]
  );
  const nivelAnterior = previos.length ? Number(previos[0].nivel || 1) : 1;

  await conexion.query(
    'UPDATE usuario SET exp = GREATEST(exp + ?, 0) WHERE id = ?',
    [Number(cantidad) || 0, Number(usuarioId)]
  );

  const [rows] = await conexion.query(
    'SELECT id, nombre_usuario, correo, exp, nivel, status, alta FROM usuario WHERE id = ? LIMIT 1',
    [Number(usuarioId)]
  );
  const usuario = rows[0] || null;
  if (!usuario) return { usuario: null, nivelInfo: null, subioNivel: false };

  const nivelInfo = await calcularNivelPorExp(conexion, usuario.exp);
  if (Number(usuario.nivel || 1) !== Number(nivelInfo.nivel)) {
    await conexion.query('UPDATE usuario SET nivel = ? WHERE id = ?', [nivelInfo.nivel, Number(usuarioId)]);
    usuario.nivel = nivelInfo.nivel;
  }

  return {
    usuario: { ...usuario, exp: Number(usuario.exp || 0), nivel: Number(usuario.nivel || 1) },
    nivelInfo,
    subioNivel: Number(nivelInfo.nivel) > nivelAnterior,
  };
}

module.exports = {
  costoNivelMascota,
  porcentajeBonoMascota,
  aplicarBonoMascota,
  invertirEnMascota,
  rangoPorNivel,
  calcularNivelPorExp,
  obtenerNivelMascota,
  sumarExpUsuario,
};
