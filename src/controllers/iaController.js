// Redacción con IA: corrige ortografía y da coherencia a las notas de una misión.
// Gratis, con cualquiera de estas dos llaves (en Vercel: Settings → Environment Variables):
//   GEMINI_API_KEY -> Google AI Studio (https://aistudio.google.com/apikey)  [se usa primero]
//   GROQ_API_KEY   -> Groq (https://console.groq.com/keys)

const MODELO_GEMINI = process.env.IA_MODEL_GEMINI || 'gemini-2.5-flash';
const MODELO_GROQ = process.env.IA_MODEL_GROQ || 'llama-3.3-70b-versatile';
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

async function redactarConGemini(apiKey, contenido) {
  const respuesta = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODELO_GEMINI}:generateContent`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: INSTRUCCIONES }] },
        contents: [{ role: 'user', parts: [{ text: contenido }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 4000,
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    }
  );

  const data = await respuesta.json().catch(() => ({}));

  if (!respuesta.ok) {
    return { ok: false, status: respuesta.status, error: data?.error?.message };
  }

  const partes = data?.candidates?.[0]?.content?.parts;
  const texto = (Array.isArray(partes) ? partes : [])
    .map((p) => p.text || '')
    .join('')
    .trim();

  return { ok: true, texto, modelo: MODELO_GEMINI };
}

async function redactarConGroq(apiKey, contenido) {
  const respuesta = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODELO_GROQ,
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
    return { ok: false, status: respuesta.status, error: data?.error?.message };
  }

  return {
    ok: true,
    texto: String(data?.choices?.[0]?.message?.content || '').trim(),
    modelo: MODELO_GROQ,
  };
}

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

    const contenido = titulo
      ? `Misión: ${titulo}\n\nNotas:\n${texto}`
      : `Notas:\n${texto}`;

    let resultado;

    if (process.env.GEMINI_API_KEY) {
      resultado = await redactarConGemini(process.env.GEMINI_API_KEY, contenido);
    } else if (process.env.GROQ_API_KEY) {
      resultado = await redactarConGroq(process.env.GROQ_API_KEY, contenido);
    } else {
      return res.status(503).json({
        status: 'error',
        mensaje: 'La IA de redacción no está configurada. Falta GEMINI_API_KEY en el servidor.',
      });
    }

    if (!resultado.ok) {
      console.error('Error de la IA:', resultado.status, resultado.error);
      return res.status(502).json({
        status: 'error',
        mensaje:
          resultado.status === 429
            ? 'La IA gratuita llegó a su límite por ahora. Intenta en un minuto.'
            : 'La IA no pudo redactar el texto en este momento. Intenta de nuevo.',
        detalle: resultado.error,
      });
    }

    const redactado = resultado.texto;
    const MODELO = resultado.modelo;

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
