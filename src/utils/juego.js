// Reglas del juego de mascotas (versión 2.1.0): especies, objetos, tienda, ruleta y bonos.
const { fechaHoyMexico, fechaHoraMexico } = require('./tiempo');

// Día en que se desbloquean la tortuga, la tienda y la ruleta (hora de México).
const FECHA_LANZAMIENTO = process.env.FECHA_LANZAMIENTO_MASCOTAS || '2026-12-20';

const ESPECIES = {
  lobo: { nombre: 'Lunita', disponible_desde: null },
  tortuga: { nombre: 'Tortuguita', disponible_desde: FECHA_LANZAMIENTO },
};

const ITEMS = {
  panuelo: {
    nombre: 'Pañuelo amarillo',
    descripcion: '+10% de XP en tus misiones si lo lleva la mascota de la posición 1.',
    precio: 50,
  },
  collar: {
    nombre: 'Collar con garra',
    descripcion: '+500 XP por cada misión que completes si lo lleva la mascota de la posición 1.',
    precio: 50,
  },
  pelota: {
    nombre: 'Pelota',
    descripcion: '+200 XP por misión si lo lleva cualquier mascota de tu equipo (posiciones 1 a 3).',
    precio: 50,
  },
};

const MAX_OBJETOS_POR_MASCOTA = 2;
const POSICIONES = [1, 2, 3];
const COSTO_RECUPERAR_EXP = 5;
const MONEDAS_POR_MISION = 1;

// Costo para subir una mascota desde `nivelActual` al siguiente.
// 0–19: 7,500 · 20–39: 10,000 · 40–59: 12,500 … (+2,500 cada 20 niveles)
function costoNivelMascota(nivelActual) {
  const nivel = Math.max(0, Math.floor(Number(nivelActual) || 0));
  return 7500 + 2500 * Math.floor(nivel / 20);
}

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

function yaDisponible(fecha, hoy = fechaHoyMexico()) {
  return !fecha || hoy >= fecha;
}

// Segundos que faltan para la medianoche (hora de México) de `fecha`.
function segundosHasta(fecha) {
  if (!fecha) return 0;
  const ahora = Date.parse(fechaHoraMexico().replace(' ', 'T') + 'Z');
  const objetivo = Date.parse(`${fecha}T00:00:00Z`);
  return Math.max(0, Math.floor((objetivo - ahora) / 1000));
}

// ---------------- Ruleta de la tortuga ----------------
// Nivel 1:  100 XP 90% · 500 XP 5% · 1000 XP 4.9% · 5000 XP 0.1%
// Nivel 50: 100 XP 5% · 500 XP 10% · 1000 XP 20% · 5000 XP 40% · Multiplicador x2 25%
// En medio se reparte de forma pareja. El multiplicador aparece desde el nivel 5 (0.1%).
const PREMIOS_RULETA = [
  { id: 'exp100', tipo: 'exp', exp: 100, nombre: '100 XP', n1: 90, n50: 5 },
  { id: 'exp500', tipo: 'exp', exp: 500, nombre: '500 XP', n1: 5, n50: 10 },
  { id: 'exp1000', tipo: 'exp', exp: 1000, nombre: '1,000 XP', n1: 4.9, n50: 20 },
  { id: 'exp5000', tipo: 'exp', exp: 5000, nombre: '5,000 XP', n1: 0.1, n50: 40 },
  { id: 'x2', tipo: 'multiplicador', exp: 0, nombre: 'Multiplicador x2', n1: 0, n50: 25 },
];

function probabilidadesRuleta(nivelTortuga) {
  const nivel = Math.min(50, Math.max(1, Math.floor(Number(nivelTortuga) || 0)));
  const t = (nivel - 1) / 49;

  const pesos = PREMIOS_RULETA.map((p) => {
    if (p.id === 'x2') {
      if (nivel < 5) return 0;
      return 0.1 + (25 - 0.1) * ((nivel - 5) / 45);
    }
    return p.n1 + (p.n50 - p.n1) * t;
  });

  const suma = pesos.reduce((a, b) => a + b, 0);

  return PREMIOS_RULETA.map((p, i) => ({
    id: p.id,
    tipo: p.tipo,
    exp: p.exp,
    nombre: p.nombre,
    probabilidad: Math.round((pesos[i] / suma) * 100 * 1000) / 1000,
    peso: pesos[i] / suma,
  }));
}

function girosPorDia(nivelTortuga) {
  return Number(nivelTortuga) >= 50 ? 2 : 1;
}

function elegirPremio(probabilidades, aleatorio = Math.random()) {
  let acumulado = 0;
  for (const premio of probabilidades) {
    acumulado += premio.peso;
    if (aleatorio < acumulado) return premio;
  }
  return probabilidades[probabilidades.length - 1];
}

// ---------------- Bonos de equipo ----------------
// Recibe las mascotas del usuario (con `posicion`) y los objetos equipados.
function calcularBonos(mascotas, objetos) {
  const equipo = mascotas.filter((m) => POSICIONES.includes(Number(m.posicion)));
  const lider = equipo.find((m) => Number(m.posicion) === 1) || null;
  const idsEquipo = new Set(equipo.map((m) => Number(m.id)));

  const equipadoEn = (item) => objetos.find((o) => o.item === item && o.mascota_id != null);
  const panuelo = equipadoEn('panuelo');
  const collar = equipadoEn('collar');
  const pelota = equipadoEn('pelota');

  const porcentajeNivel = equipo.reduce((acc, m) => acc + Math.max(0, Number(m.nivel) || 0), 0);
  const porcentajeObjetos = lider && panuelo && Number(panuelo.mascota_id) === Number(lider.id) ? 10 : 0;
  const extraCollar = lider && collar && Number(collar.mascota_id) === Number(lider.id) ? 500 : 0;
  const extraPelota = pelota && idsEquipo.has(Number(pelota.mascota_id)) ? 200 : 0;

  const detalle = [];
  if (porcentajeNivel > 0) detalle.push(`+${porcentajeNivel}% por nivel de tu equipo`);
  if (porcentajeObjetos) detalle.push('+10% Pañuelo amarillo');
  if (extraCollar) detalle.push('+500 XP Collar con garra');
  if (extraPelota) detalle.push('+200 XP Pelota');

  return {
    porcentaje_nivel: porcentajeNivel,
    porcentaje_objetos: porcentajeObjetos,
    porcentaje_total: porcentajeNivel + porcentajeObjetos,
    extra_fijo: extraCollar + extraPelota,
    extra_collar: extraCollar,
    extra_pelota: extraPelota,
    detalle,
  };
}

// XP de una misión normal: (base + %) + XP fija de objetos, todo por el multiplicador.
function expMision(base, bonos, multiplicador = 1) {
  const conPorcentaje = Math.round(Math.max(0, Number(base) || 0) * (1 + bonos.porcentaje_total / 100));
  const mult = Number(multiplicador) >= 2 ? 2 : 1;
  return (conPorcentaje + bonos.extra_fijo) * mult;
}

// XP de vida diaria: solo el bono por nivel del equipo (los objetos son para misiones).
function expDiaria(base, bonos) {
  return Math.round(Math.max(0, Number(base) || 0) * (1 + bonos.porcentaje_nivel / 100));
}

// ------------------------------------------------------------
// Desglose de la XP ganada: de dónde sale cada punto.
// Las líneas siempre suman exactamente lo mismo que expMision / expDiaria.
// ------------------------------------------------------------

function linea(id, concepto, exp, nota = null) {
  return { id, concepto, exp: Math.round(Number(exp) || 0), nota };
}

function desgloseMision(base, bonos, multiplicador = 1) {
  const b = Math.max(0, Number(base) || 0);
  const conPorcentaje = Math.round(b * (1 + bonos.porcentaje_total / 100));
  const porcentajeTotal = conPorcentaje - b;
  const deNivel = Math.min(porcentajeTotal, Math.round((b * bonos.porcentaje_nivel) / 100));
  const dePanuelo = porcentajeTotal - deNivel;
  const collar = Number(bonos.extra_collar || 0);
  const pelota = Number(bonos.extra_pelota || 0);
  // Por si llega un objeto de XP fija que no sea collar ni pelota.
  const otrosFijos = Math.max(0, Number(bonos.extra_fijo || 0) - collar - pelota);

  const lineas = [linea('base', 'Misión', b, 'XP de la misión (prioridad, duración y repetición)')];

  if (deNivel > 0) lineas.push(linea('mascotas', 'Mascotas del equipo', deNivel, `+${bonos.porcentaje_nivel}% por sus niveles`));
  if (dePanuelo > 0) lineas.push(linea('panuelo', 'Pañuelo amarillo', dePanuelo, '+10% (mascota líder)'));
  if (collar > 0) lineas.push(linea('collar', 'Collar con garra', collar, 'XP fija (mascota líder)'));
  if (pelota > 0) lineas.push(linea('pelota', 'Pelota', pelota, 'XP fija (mascota del equipo)'));
  if (otrosFijos > 0) lineas.push(linea('objetos', 'Objetos', otrosFijos));

  const subtotal = conPorcentaje + Number(bonos.extra_fijo || 0);

  if (Number(multiplicador) >= 2) {
    lineas.push(linea('x2', 'Multiplicador x2', subtotal, 'Ruleta de la tortuga: dobla todo lo anterior'));
  }

  return lineas;
}

function desgloseDiaria(base, bonos) {
  const b = Math.max(0, Number(base) || 0);
  const total = expDiaria(b, bonos);
  const lineas = [linea('base', 'Vida diaria', b, 'XP de la misión diaria')];
  if (total - b > 0) {
    lineas.push(linea('mascotas', 'Mascotas del equipo', total - b, `+${bonos.porcentaje_nivel}% por sus niveles`));
  }
  return lineas;
}

/**
 * Arma el desglose completo que se manda a la app.
 * - lineas: XP de la misión (suman exp_mision)
 * - meta: XP extra por la meta del día (si se ganó)
 * - monedas: de dónde salen las monedas
 */
function armarDesglose({ lineas, monedasMision = 0, meta = null, tipo = 'mision' }) {
  const expMisionTotal = lineas.reduce((acc, l) => acc + l.exp, 0);
  const extras = [];
  const monedas = [];

  if (monedasMision > 0) {
    monedas.push({ id: 'mision', concepto: tipo === 'diaria' ? 'Vida diaria completada' : 'Misión completada', monedas: monedasMision });
  }

  if (meta && Number(meta.bonos_nuevos) > 0) {
    extras.push(linea('meta_dia', 'Meta de misiones', meta.exp_bono_ganada, `Completaste ${meta.meta} misiones`));
    monedas.push({ id: 'meta_dia', concepto: 'Meta de misiones', monedas: Number(meta.monedas_bono_ganadas) || 0 });
  }

  const expExtras = extras.reduce((acc, l) => acc + l.exp, 0);

  return {
    tipo,
    lineas,
    exp_mision: expMisionTotal,
    extras,
    exp_total: expMisionTotal + expExtras,
    monedas,
    monedas_total: monedas.reduce((acc, m) => acc + m.monedas, 0),
  };
}

module.exports = {
  FECHA_LANZAMIENTO,
  ESPECIES,
  ITEMS,
  MAX_OBJETOS_POR_MASCOTA,
  POSICIONES,
  COSTO_RECUPERAR_EXP,
  MONEDAS_POR_MISION,
  costoNivelMascota,
  invertirEnMascota,
  yaDisponible,
  segundosHasta,
  probabilidadesRuleta,
  girosPorDia,
  elegirPremio,
  calcularBonos,
  expMision,
  expDiaria,
  desgloseMision,
  desgloseDiaria,
  armarDesglose,
};
