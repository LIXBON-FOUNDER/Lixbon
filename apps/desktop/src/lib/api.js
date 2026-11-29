import { useAppStore } from '../store/appStore';

const OFFLINE = 'No pudimos conectar con Lixbon. Revisa tu conexión y prueba otra vez.';
const SLOW = 'Lixbon está tardando en responder. Prueba otra vez en unos segundos.';

/** Texto para la persona de un fallo de red (fetch lanza mensajes en inglés y sin pista de qué hacer). */
export function networkText(error) {
  const text = String(error?.message || error || '');
  if (error?.name === 'TimeoutError' || /timed? ?out/i.test(text)) return SLOW;
  if (error?.name === 'AbortError') return 'Se canceló la petición.';
  if (/failed to fetch|networkerror|load failed|network request failed|ECONNREFUSED/i.test(text)) return OFFLINE;
  return text || 'Algo salió mal. Prueba otra vez.';
}

async function request(endpoint, options = {}, reintentar = true) {
  const { serverUrl, apiKey } = useAppStore.getState();
  
  if (!serverUrl) {
    throw new Error('Falta la dirección del servidor. Revísala en Ajustes → Conexión y versión.');
  }

  const url = `${serverUrl}${endpoint}`;
  
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const fetchOptions = {
    ...options,
    headers,
    // Timeout real (la opción { timeout } no existe en fetch)
    signal: options.signal || AbortSignal.timeout(options.timeout || 15000),
  };

  if (options.body && typeof options.body === 'object') {
    fetchOptions.body = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(url, fetchOptions);
    
    if (response.status === 401 && reintentar && (await useAppStore.getState().renovarToken(apiKey))) {
      return request(endpoint, options, false);
    }

    // Si la respuesta no es exitosa, arrojar error con el detalle del backend
    if (!response.ok) {
      let errorDetail = `El servidor respondió con un error (${response.status}). Prueba otra vez.`;
      try {
        const errorJson = await response.json();
        const d = errorJson.detail;
        errorDetail = (d && typeof d === 'object' ? d.message : d) || errorDetail;
      } catch (e) {
        // No es JSON
      }
      throw new Error(errorDetail);
    }

    // Para respuestas vacías/no content
    if (response.status === 204) {
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`API Error on ${endpoint}:`, error);
    // Los fallos de red llegan como TypeError/DOMException en inglés: se traducen aquí, una vez.
    if (error instanceof TypeError || error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error(networkText(error), { cause: error });
    throw error;
  }
}

export const api = {
  get: (endpoint, options = {}) => request(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'POST', body }),
  put: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'PUT', body }),
  patch: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'PATCH', body }),
  delete: (endpoint, options = {}) => request(endpoint, { ...options, method: 'DELETE' }),
};
