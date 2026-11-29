// stream.js — cliente SSE del chat (POST /v1/chat/completions con stream:true).
// Adaptación de apps/web/src/lib/stream.js: URL absoluta del gateway y
// Authorization: Bearer <apiKey> en lugar de la cookie de sesión.
// Usa el fetch del WebView (necesario para res.body.getReader(); plugin-http no sirve).
import { useAppStore } from '../store/appStore';

/** Convierte el detail estructurado de cuota (F5) en un mensaje en español. */
export function quotaMessage(detail) {
  if (!detail || typeof detail === 'string') return detail || null;
  const { code, message, reset_at: resetAt } = detail;
  const when = resetAt
    ? new Date(resetAt).toLocaleString('es', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : null;
  switch (code) {
    case 'messages_quota':
      return `Alcanzaste el límite de mensajes de tu plan.${when ? ` Se restablece el ${when}.` : ''}`;
    case 'tokens_quota':
      return `Alcanzaste el límite de tokens de tu plan.${when ? ` Se restablece el ${when}.` : ''}`;
    case 'model_not_allowed':
      return 'Tu plan no incluye este modelo. Elige otro o mejora tu plan en la web.';
    default:
      return message || null;
  }
}

export async function streamChatCompletion({
  serverUrl,
  apiKey,
  model,
  messages,
  conversationId,
  signal,
  onDelta,
  onSources,
  onReasoning,
  onToolCalls,
  onUsage,
  tools = null,
  numCtx = null,
  think = null,
  webSearch = false,
  noPersist = false,
}) {
  const abrir = (token) => fetch(`${serverUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      model,
      messages,
      conversation_id: conversationId,
      stream: true,
      web_search: webSearch,
      source: 'ide', // historial independiente del de la web/CLI
      ...(numCtx ? { num_ctx: numCtx } : {}),
      ...(think !== null ? { think } : {}),
      ...(tools ? { tools } : {}),
      ...(noPersist ? { no_persist: true } : {}),
    }),
    signal,
  });

  let res = await abrir(apiKey);
  if (res.status === 401) {
    const renovado = await useAppStore.getState().renovarToken(apiKey);
    if (renovado) res = await abrir(renovado);
  }

  if (!res.ok) {
    let detail = `Error del servidor (${res.status})`;
    try {
      const body = await res.json();
      // F5: los 429/403 de cuota traen detail estructurado {code, message, ...}
      if (typeof body.detail === 'string') detail = body.detail;
      else if (body.detail) detail = quotaMessage(body.detail) || detail;
    } catch { /* cuerpo no-JSON */ }
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const toolCalls = []; // tool_calls nativos acumulados (Ollama los da completos)

  const flush = () => {
    if (toolCalls.length && onToolCalls) onToolCalls(toolCalls);
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop(); // el último puede venir incompleto

    for (const event of events) {
      const line = event.trim();
      if (!line.startsWith('data:')) continue; // ignora keep-alives
      const data = line.slice(5).trim();
      if (data === '[DONE]') { flush(); return; }
      try {
        const chunk = JSON.parse(data);
        if (chunk.lixbon_sources && onSources) { onSources(chunk.lixbon_sources); continue; }
        // Uso real del turno y reparto del contexto (sistema, herramientas, resumen, mensajes).
        if (chunk.usage && onUsage) onUsage(chunk.usage, chunk.lixbon_context || null);
        const delta = chunk.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.reasoning_content && onReasoning) onReasoning(delta.reasoning_content);
        if (delta.tool_calls) toolCalls.push(...delta.tool_calls);
        if (delta.content) onDelta(delta.content);
      } catch { /* chunk malformado: se ignora */ }
    }
  }
  flush();
}
