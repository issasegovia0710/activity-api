// Redacción con IA: corrige ortografía y da coherencia a las notas de una misión.
// Gratis, con cualquiera de estas dos llaves (en Vercel: Settings → Environment Variables):
//   GEMINI_API_KEY -> Google AI Studio (https://aistudio.google.com/apikey)  [se usa primero]
//   GROQ_API_KEY   -> Groq (https://console.groq.com/keys)

// Se prueban en orden: si uno falla (modelo retirado, límite gratis agotado, etc.) se usa el siguiente.
const MODELOS_GEMINI = [
  process.env.IA_MODEL_GEMINI,
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
].filter((m, i, lista) => m && lista.indexOf(m) === i);
const MODELO_GROQ = process.env.IA_MODEL_GROQ || 'llama-3.3-70b-versatile';
const TIEMPO_LIMITE_MS = 25000;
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

async function llamar(url, opciones) {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIEMPO_LIMITE_MS);

  try {
    const respuesta = await fetch(url, { ...opciones, signal: control.signal });
    const data = await respuesta.json().catch(() => ({}));
    return { respuesta, data };
  } finally {
    clearTimeout(temporizador);
  }
}

async function redactarConGeminiModelo(apiKey, modelo, contenido) {
  const generationConfig = { temperature: 0.3, maxOutputTokens: 4000 };

  // Solo los modelos 2.5 aceptan apagar el "pensamiento"; así responden más rápido.
  if (modelo.startsWith('gemini-2.5')) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const { respuesta, data } = await llamar(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCCIONES }] },
        contents: [{ role: 'user', parts: [{ text: contenido }] }],
        generationConfig,
      }),
    }
  );

  if (!respuesta.ok) {
    return { ok: false, status: respuesta.status, error: data?.error?.message || `HTTP ${respuesta.status}` };
  }

  const candidato = data?.candidates?.[0];
  const partes = candidato?.content?.parts;
  const texto = (Array.isArray(partes) ? partes : [])
    .filter((p) => !p.thought)
    .map((p) => p.text || '')
    .join('')
    .trim();

  if (!texto) {
    const razon = candidato?.finishReason || data?.promptFeedback?.blockReason || 'sin texto';
    return { ok: false, status: 502, error: `Respuesta vacía (${razon})` };
  }

  return { ok: true, texto, modelo };
}

async function redactarConGemini(apiKey, contenido) {
  const errores = [];

  for (const modelo of MODELOS_GEMINI) {
    try {
      const r = await redactarConGeminiModelo(apiKey, modelo, contenido);
      if (r.ok) return r;

      errores.push(`${modelo}: ${r.error}`);

      // Llave inválida o sin permiso: no tiene caso probar otro modelo.
      if (r.status === 401 || r.status === 403 || /API key/i.test(r.error || '')) {
        return { ok: false, status: r.status, error: r.error, errores };
      }
    } catch (error) {
      errores.push(`${modelo}: ${error.name === 'AbortError' ? 'tardó demasiado' : error.message}`);
    }
  }

  return { ok: false, status: 502, error: errores[errores.length - 1] || 'Sin respuesta', errores };
}

async function redactarConGroq(apiKey, contenido) {
  const { respuesta, data } = await llamar('https://api.groq.com/openai/v1/chat/completions', {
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

  if (!respuesta.ok) {
    return { ok: false, status: respuesta.status, error: data?.error?.message || `HTTP ${respuesta.status}` };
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
      console.error('Error de la IA:', resultado.status, resultado.errores || resultado.error);

      let mensaje = `La IA no pudo redactar: ${resultado.error}`;
      if (resultado.status === 429) mensaje = 'La IA gratuita llegó a su límite por ahora. Intenta en un minuto.';
      if (resultado.status === 401 || resultado.status === 403 || /API key/i.test(resultado.error || '')) {
        mensaje = 'La llave de la IA no es válida. Revisa GEMINI_API_KEY en Vercel y vuelve a desplegar.';
      }

      return res.status(502).json({
        status: 'error',
        mensaje,
        detalle: resultado.error,
        intentos: resultado.errores || [],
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

// Diagnóstico sin datos sensibles: GET /api/ia/estado
exports.estado = (req, res) => {
  return res.status(200).json({
    status: 'ok',
    gemini_configurada: !!process.env.GEMINI_API_KEY,
    groq_configurada: !!process.env.GROQ_API_KEY,
    modelos_gemini: MODELOS_GEMINI,
    fetch_disponible: typeof fetch === 'function',
    node: process.version,
  });
};
