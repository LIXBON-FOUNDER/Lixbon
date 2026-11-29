// useContextPackage.js — el último paquete de contexto GUARDADO de un intento (`context_package_get`,
// solo lectura): objetivo, decisiones, restricciones, lo relevante de la conversación, pruebas y
// secretos ocultados. Si el intento no tiene paquete, `missing` es true y la vista no inventa nada.
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { validateContextPreview } from './contextPreviewContract';

const EMPTY = { pkg: null, summary: null, missing: false, error: null, loading: false };

export function useContextPackage(attemptId, { enabled = true } = {}) {
  const [state, setState] = useState(EMPTY);
  useEffect(() => {
    if (!enabled || !attemptId) { setState(EMPTY); return undefined; }
    let live = true;
    setState((s) => (s.pkg?.source?.attempt_id === attemptId ? s : { ...EMPTY, loading: true }));
    invoke('orch_call', { cmd: 'context_package_get', args: { attempt_id: attemptId } })
      .then((response) => {
        const view = validateContextPreview(response);
        if (!live) return;
        if (view.status !== 'valid' || view.package.source.attempt_id !== attemptId) setState({ ...EMPTY, missing: true });
        else setState({ pkg: view.package, summary: view.summary, missing: false, error: null, loading: false });
      })
      .catch((e) => {
        if (!live) return;
        const text = String(e?.message ?? e);
        // Sin paquete guardado, o con un Core anterior: no es un error que haya que enseñar.
        if (/context_store_not_found|core_model_inactive/.test(text)) setState({ ...EMPTY, missing: true });
        else setState({ ...EMPTY, error: text });
      });
    return () => { live = false; };
  }, [attemptId, enabled]);
  return state;
}
