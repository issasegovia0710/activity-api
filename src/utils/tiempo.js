// Fechas siempre en hora de la Ciudad de México, sin depender de la zona del servidor (Vercel corre en UTC).
const ZONA_HORARIA_APP = 'America/Mexico_City';

function partesFechaMexico(fecha = new Date()) {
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
    if (parte.type !== 'literal') mapa[parte.type] = parte.value;
  }
  return mapa;
}

function fechaHoraMexico(fecha = new Date()) {
  const p = partesFechaMexico(fecha);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

function fechaHoyMexico(fecha = new Date()) {
  const p = partesFechaMexico(fecha);
  return `${p.year}-${p.month}-${p.day}`;
}

// Suma días a una fecha 'YYYY-MM-DD' sin problemas de zona horaria.
function sumarDiasAFechaTexto(fechaTexto, dias) {
  const [y, m, d] = String(fechaTexto).split('-').map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

module.exports = {
  ZONA_HORARIA_APP,
  partesFechaMexico,
  fechaHoraMexico,
  fechaHoyMexico,
  sumarDiasAFechaTexto,
};
