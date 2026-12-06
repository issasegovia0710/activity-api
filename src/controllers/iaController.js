// Redacción con IA: corrige ortografía y da coherencia a las notas de una misión.
// Usa Groq (plan gratis, sin tarjeta). Llave en https://console.groq.com/keys
// Variable de entorno: GROQ_API_KEY (en Vercel: Settings → Environment Variables).

const MODELO = process.env.IA_MODEL || 'llama-3.3-70b-versatile';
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

    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        status: 'error',
        mensaje: 'La IA de redacción no está configurada. Falta GROQ_API_KEY en el servidor.',
      });
    }

    const contenido = titulo
      ? `Misión: ${titulo}\n\nNotas:\n${texto}`
      : `Notas:\n${texto}`;

    const respuesta = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODELO,
        temperature: 0.3,
        max_tokens: 2000,
        messages: [
          { role: 'system', content: INSTRUCCIONES },
          { role: 'user', content: contenido },
        ],
      }),
    });

    const data = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      console.error('Error de la IA:', respuesta.status, data?.error?.message);
      return res.status(502).json({
        status: 'error',
        mensaje:
          respuesta.status === 429
            ? 'La IA gratuita llegó a su límite por ahora. Intenta en un minuto.'
            : 'La IA no pudo redactar el texto en este momento. Intenta de nuevo.',
        detalle: data?.error?.message,
      });
    }

    const redactado = String(data?.choices?.[0]?.message?.content || '').trim();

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
