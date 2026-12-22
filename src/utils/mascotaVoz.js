// Textos de las notificaciones con la "voz" de tu mascota líder.
const EMOJI = { lobo: '🐺', tortuga: '🐢' };
const NOMBRE_DEFAULT = { lobo: 'Lunita', tortuga: 'Tortuguita' };

function elegir(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

/** Mascota líder (posición 1) y nombre del usuario, para firmar los avisos. */
async function datosMascota(conexion, usuarioId) {
  let mascota = null;
  let usuario = '';

  try {
    const [rows] = await conexion.query(
      `
        SELECT nombre, especie
        FROM mascotas_usuario
        WHERE usuario_id = ?
        ORDER BY (posicion = 1) DESC, posicion IS NULL, posicion ASC, id ASC
        LIMIT 1
      `,
      [Number(usuarioId)]
    );
    mascota = rows?.[0] || null;
  } catch (_) {
    mascota = null;
  }

  try {
    const [rows] = await conexion.query('SELECT nombre_usuario FROM usuario WHERE id = ? LIMIT 1', [Number(usuarioId)]);
    usuario = String(rows?.[0]?.nombre_usuario || '').trim();
  } catch (_) {
    usuario = '';
  }

  const especie = mascota?.especie || 'lobo';

  return {
    especie,
    nombre: mascota?.nombre || NOMBRE_DEFAULT[especie] || 'Tu mascota',
    emoji: EMOJI[especie] || '🐾',
    usuario,
  };
}

/**
 * Arma { titulo, cuerpo } para cada tipo de aviso.
 * tipo: prueba | inicio | vencer | vencida | diaria | ausencia | pendientes
 * datos: { mision, hora, horas, pendientes }
 */
function textoMascota(m, tipo, datos = {}) {
  const titulo = `${m.emoji} ${m.nombre}`;
  const tu = m.usuario ? `${m.usuario}, ` : '';
  const Tu = m.usuario ? `${m.usuario}, ` : '';
  const mision = datos.mision ? `«${datos.mision}»` : 'tu misión';

  const textos = {
    prueba: [
      `¡Hola ${m.usuario || ''}! Soy ${m.nombre} y así te voy a avisar de tus misiones 🐾`,
      `${Tu}¡ya puedo mandarte mensajitos! Aquí estaré cuidando tus misiones 💜`,
    ],
    inicio: [
      `${Tu}¡ya empezó ${mision}! Vamos juntos 💪`,
      `¡Arranca ${mision}! Yo te echo porras desde aquí 📣`,
      `${tu}es hora de ${mision}. ¡Tú puedes! ✨`,
    ],
    vencer: [
      `¡Corre! ${mision} vence en 10 minutos ⏳`,
      `${Tu}faltan 10 minutos para que se acabe ${mision}. ¡Aún llegas! 🏃`,
      `Psst… ${mision} está por vencer (${datos.hora || 'en 10 min'}). ¿La terminamos? ⏰`,
    ],
    vencida: [
      `Ups… ${mision} se venció 😢 ¡La próxima la sacamos!`,
      `${mision} ya venció. No pasa nada, mañana lo intentamos otra vez 💜`,
    ],
    diaria: [
      `Es hora de ${mision} 🌙 ¿Me ayudas a cumplirla?`,
      `${Tu}toca ${mision} hoy. ¡Una más para la racha! 🔥`,
    ],
    ausencia: datos.horas >= 72
      ? [
          `${Tu}ya van días sin verte 🥺 Te guardé tus misiones, ¿vienes?`,
          'Me quedé solita en la app… ¿regresas a jugar conmigo? 🥺💜',
        ]
      : datos.horas >= 24
        ? [
            `${Tu}¡hace un día que no vienes! Te extraño 🥺`,
            '¿Dónde andas? Ya no me has dado ni una caricia hoy 🥺🐾',
          ]
        : [
            `${Tu}hace rato no vienes… ¿cumplimos una misión? 🐾`,
            'Te extraño un poquito 🥺 ¿Pasas a verme?',
          ],
    pendientes: [
      `${Tu}tienes ${datos.pendientes} ${datos.pendientes === 1 ? 'pendiente' : 'pendientes'} 📋 ¿Empezamos con una?`,
      `Llevas ${datos.pendientes} ${datos.pendientes === 1 ? 'misión pendiente' : 'misiones pendientes'}. ¡Vamos por ellas! 💪`,
      `Te recuerdo: ${datos.pendientes} ${datos.pendientes === 1 ? 'cosa' : 'cosas'} por hacer hoy. Yo te acompaño 🐾`,
    ],
  };

  return { titulo, cuerpo: elegir(textos[tipo] || textos.prueba) };
}

module.exports = { datosMascota, textoMascota };
