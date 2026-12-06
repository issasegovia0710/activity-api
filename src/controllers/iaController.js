// Redacción con IA: corrige ortografía y da coherencia a las notas de una misión.
// Requiere la variable de entorno ANTHROPIC_API_KEY (en Vercel: Settings → Environment Variables).

const MODELO = process.env.IA_MODEL || 'claude-haiku-5-5';
const LIMITE_CARACTERES = 6000;

const INSTRUCCIONES = `Eres un corrector y redactor en español de México.
Recibes notas rápidas que una persona escribió para una tarea o misión.
Tu trabajo:
- Corregir ortografía, acentos, puntuación y mayúsculas.
- Redactar con claridad y coherencia, en oraciones completas y ordenadas.
- Conservar TODO el significado, los datos, nombres, cifras y fechas. No inventes nada.
- Si las notas son una lista de pasos o pendientes, mantenlas como lista con guiones.
- Mantén un tono natural y breve; no agregues saludos, títulos ni explicaciones.
Responde únicamente con el texto final redactado.`;

exports.redactar = async (req, res) => {
  try {
    const texto = String(req.body?.texto || '').trim();
    const titulo = String(req.body?.titulo || '').trim().slice(0, 200);

    if (!texto) {
      return res.status(400).json({ status: 'error', mensaje: 'Escribe primero tus notas' });
    }

    if (texto.length > LIMITE_CARACTERES) {
      return res.status(400).json({
        status: 'error',
        mensaje: `El texto es muy largo (máximo ${LIMITE_CARACTERES} caracteres)`,
      });
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        status: 'error',
        mensaje: 'La IA de redacción no está configurada. Falta ANTHROPIC_API_KEY en el servidor.',
      });
    }

    const contenido = titulo
      ? `Misión: ${titulo}\n\nNotas:\n${texto}`
      : `Notas:\n${texto}`;

    const respuesta = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 2000,
        system: INSTRUCCIONES,
        messages: [{ role: 'user', content: contenido }],
      }),
    });

    const data = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      console.error('Error de la IA:', respuesta.status, data?.error?.message);
      return res.status(502).json({
        status: 'error',
        mensaje: 'La IA no pudo redactar el texto en este momento. Intenta de nuevo.',
        detalle: data?.error?.message,
      });
    }

    const redactado = (Array.isArray(data.content) ? data.content : [])
      .filter((bloque) => bloque.type === 'text')
      .map((bloque) => bloque.text)
      .join('')
      .trim();

    if (!redactado) {
      return res.status(502).json({ status: 'error', mensaje: 'La IA regresó una respuesta vacía' });
    }

    return res.status(200).json({
      status: 'ok',
      texto_original: texto,
      texto_redactado: redactado,
      modelo: MODELO,
    });
  } catch (error) {
    console.error('Error al redactar con IA:', error);
    return res.status(500).json({ status: 'error', mensaje: 'Error al redactar con IA', detalle: error.message });
  }
};
