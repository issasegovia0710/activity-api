const { partesFechaMexico } = require('./tiempo');

const MAPA_DIAS = { Sun: 'D', Mon: 'L', Tue: 'M', Wed: 'MI', Thu: 'J', Fri: 'V', Sat: 'S' };

// Código del día de hoy en México: L, M, MI, J, V, S, D
function codigoDiaMexico(fecha = new Date()) {
  return MAPA_DIAS[partesFechaMexico(fecha).weekday] || 'L';
}

module.exports = { codigoDiaMexico };
