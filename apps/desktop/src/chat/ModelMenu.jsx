// ModelMenu.jsx — selector de texto «lixbon-coder  Medio» bajo el compositor y su menú compacto:
// una línea por modelo (check y atajo 1..n) y una fila «Esfuerzo ›» que abre un submenú con los
// niveles de razonamiento. Sirve al agente de Lixbon (modelos del
// gateway y `think`) y a Claude Code (sus modelos y su effort).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useViewActive } from '../layout/ViewActive';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { useChatStore } from '../store/chatStore';
import { api } from '../lib/api';
import { fetchModelRoles, roleModel, usableModels } from '../lib/modelRoles';
import { claudeModelOptions } from '../lib/claudeCode';
import { runCommand } from '../lib/commands';
import { chordForCommand, prettyChord } from '../lib/keymap';
import { useAnchoredAbove } from '../lib/useAnchoredPopover';
import { LogoMark, ClaudeMark } from '../components/Logo';
import { IconCheck, IconChevronRight } from '../components/Icons';

// Niveles del agente de Lixbon: lo que el gateway entiende como `think`.
export const LIXBON_LEVELS = {
  auto: { label: 'Auto', desc: 'Lixbon decide cuánto pensar según lo que le pidas.' },
  off: { label: 'Apagado', desc: 'Responde directo, sin pensar antes: lo más rápido.' },
  low: { label: 'Bajo', desc: 'Piensa un poco antes de responder.' },
  medium: { label: 'Medio', desc: 'Piensa antes de responder: mejor en lo difícil, tarda un poco más.' },
  high: { label: 'Alto', desc: 'Piensa a fondo: lo mejor para problemas difíciles, más lento.' },
  on: { label: 'Encendido', desc: 'Piensa antes de responder.' },
};

// Niveles de Claude Code (su effort).
const CLAUDE_LEVELS = {
  auto: { label: 'Auto', desc: 'Claude decide cuánto pensar en cada respuesta.' },
  low: { label: 'Bajo', desc: 'Respuestas rápidas, poco razonamiento.' },
  medium: { label: 'Medio', desc: 'Equilibrio entre velocidad y calidad.' },
  high: { label: 'Alto', desc: 'Piensa más antes de actuar.' },
  xhigh: { label: 'Muy alto', desc: 'Razonamiento profundo para problemas difíciles.' },
  max: { label: 'Máximo', desc: 'Todo el razonamiento posible; más lento y gasta más cupo.' },
};

const kTokens = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n || ''));

/** «Recomendado · código y herramientas · 256k» a partir de lo que declara el modelo. */
function capabilityLine(entry, recommended) {
  const caps = entry?.capabilities || [];
  const parts = [];
  if (recommended) parts.push('Recomendado');
  if (entry?.reasoning === 'toggle') parts.push('Siempre razona');
  else if (caps.includes('thinking')) parts.push('Razona');
  if (caps.includes('vision')) parts.push('Ve imágenes');
  if (caps.includes('tools')) parts.push('Herramientas');
  const ctx = Number(entry?.num_ctx || entry?.context_length);
  if (ctx > 0) parts.push(kTokens(ctx));
  return parts.join(' · ');
}

/** Carga una vez el catálogo de modelos y el reparto por roles del gateway. */
function useModelCatalog() {
  const { currentModel, setCurrentModel, availableModels, setAvailableModels, setModelRoles, connectionStatus } = useAppStore();
  useEffect(() => {
    if (connectionStatus !== 'connected' || availableModels.length > 0) return undefined;
    let cancelled = false;
    // /api/model-roles ya trae el catálogo; /v1/models solo es el respaldo de un gateway antiguo.
    (async () => {
      const roles = await fetchModelRoles();
      if (cancelled) return;
      let catalogo = roles?.models;
      if (roles) setModelRoles(roles);
      const conDetalle = await api.get('/v1/models').catch(() => null);
      if (cancelled) return;
      // /v1/models añade num_ctx y el tipo de razonamiento a cada modelo.
      if (Array.isArray(conDetalle?.data) && conDetalle.data.length) catalogo = usableModels(conDetalle.data);
      if (!Array.isArray(catalogo) || catalogo.length === 0) return;
      setAvailableModels(catalogo);
      const ids = catalogo.map((m) => m.id);
      if (!ids.includes(currentModel)) {
        // Una instalación nueva arranca en el modelo del rol `chat`, no en el primero de la lista.
        const delRol = roleModel(roles, 'chat');
        setCurrentModel(ids.includes(delRol) ? delRol : ids[0]);
      }
    })();
    return () => { cancelled = true; };
  }, [connectionStatus]); // eslint-disable-line react-hooks/exhaustive-deps
}

function useEngineModels() {
  const engine = useChatStore((s) => s.engine);
  const { currentModel, setCurrentModel, availableModels, modelRoles, reasoning, setReasoning } = useAppStore();
  const ccModel = useChatStore((s) => s.ccModel);
  const ccModels = useChatStore((s) => s.ccModels);
  const ccEffort = useChatStore((s) => s.ccEffort);
  const setCcModel = useChatStore((s) => s.setCcModel);
  const setCcEffort = useChatStore((s) => s.setCcEffort);

  return useMemo(() => {
    if (engine === 'claude') {
      const byValue = new Map((ccModels || []).map((m) => [m.value === 'default' ? '' : m.value, m]));
      const models = claudeModelOptions(ccModels, ccModel).map((o) => {
        const porDefecto = /^Predeterminado · /.test(o.label);
        return { id: o.value, name: o.label.replace(/^Predeterminado · /, ''), badge: porDefecto ? 'Predeterminado' : '', desc: byValue.get(o.value)?.description || '' };
      });
      const info = (ccModels || []).find((x) => (ccModel ? x.value === ccModel : x.value === 'default'));
      const levels = info?.supportsEffort && Array.isArray(info.supportedEffortLevels) ? ['auto', ...info.supportedEffortLevels] : [];
      const current = models.find((m) => m.id === (ccModel || '')) || models[0];
      return {
        Mark: ClaudeMark, models, current: current?.id ?? '', currentName: current?.name?.replace(/^Predeterminado · /, '') || 'Claude Code',
        pick: setCcModel, levels, level: levels.includes(ccEffort) ? ccEffort : 'auto', setLevel: setCcEffort, LEVELS: CLAUDE_LEVELS,
      };
    }
    const chatModels = availableModels.filter((m) => {
      const caps = m.capabilities || [];
      return !(caps.includes('embedding') && !caps.includes('completion'));
    });
    const recommended = roleModel(modelRoles, 'chat');
    const models = chatModels.map((m) => ({ id: m.id, name: m.id, badge: m.id === recommended ? 'Recomendado' : '', desc: capabilityLine(m, m.id === recommended) }));
    const entry = chatModels.find((m) => m.id === currentModel);
    const levels = entry?.reasoning === 'levels' ? ['auto', 'off', 'low', 'medium', 'high']
      : entry?.reasoning === 'toggle' || (entry?.capabilities || []).includes('thinking') ? ['auto', 'off', 'on'] : [];
    return {
      Mark: LogoMark, models, current: currentModel, currentName: currentModel || 'Sin modelos',
      pick: setCurrentModel, levels, level: levels.includes(reasoning) ? reasoning : 'auto', setLevel: setReasoning, LEVELS: LIXBON_LEVELS,
    };
  }, [engine, currentModel, availableModels, modelRoles, reasoning, ccModel, ccModels, ccEffort, setCurrentModel, setReasoning, setCcModel, setCcEffort]);
}

export function ModelMenu({ contextPct, contextWindow }) {
  useModelCatalog();
  const [open, setOpen] = useState(false);
  // Al ocultarse el modo (otra sección), el menú no se queda flotando encima.
  const viewActive = useViewActive();
  useEffect(() => { if (!viewActive) setOpen(false); }, [viewActive]);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const m = useEngineModels();
  const [subOpen, setSubOpen] = useState(false);
  const subTimer = useRef(null);
  useEffect(() => () => clearTimeout(subTimer.current), []);
  useEffect(() => { if (!open) { clearTimeout(subTimer.current); setSubOpen(false); } }, [open]);
  const anchored = useAnchoredAbove(btnRef, open, { align: 'right', gap: 6 });
  const pos = anchored ? { ...anchored, right: Math.max(8, anchored.right) } : null;
  const close = useCallback(() => { setOpen(false); setSubOpen(false); }, []);
  const levelLabel = m.levels.length ? m.LEVELS[m.level]?.label : null;

  // /model y el comando «Cambiar de modelo» abren este menú.
  useEffect(() => {
    const onRequest = () => { if (!btnRef.current?.closest('[inert]')) setOpen(true); }; // no en un modo retenido e inerte
    window.addEventListener('lixbon:focus-model-picker', onRequest);
    return () => window.removeEventListener('lixbon:focus-model-picker', onRequest);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!btnRef.current?.contains(e.target) && !popRef.current?.contains(e.target)) close(); };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (subOpen) setSubOpen(false); else close();
        return;
      }
      // 1..n eligen el modelo de esa fila.
      if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = m.models[Number(e.key) - 1];
        if (target) { e.preventDefault(); e.stopPropagation(); m.pick(target.id); close(); }
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open, close, subOpen, m]);

  const settingsChord = prettyChord(chordForCommand('workbench.openSettings'));

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`cs-sel cs-sel--model ${open ? 'on' : ''}`}
        onClick={() => { setSubOpen(false); setOpen((v) => !v); }}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${m.currentName}${levelLabel ? ` · ${levelLabel}` : ''} — modelo y esfuerzo`}
      >
        <span className="cs-sel-t">{m.currentName}</span>
        {levelLabel && <span className="cs-sel-m">{levelLabel}</span>}
      </button>
      {open && pos && createPortal(
        <div ref={popRef} className="cs-menu cs-model-menu" role="menu" aria-label="Modelo y esfuerzo" style={pos}>
          {m.models.length === 0 && <div className="cs-mi cs-mi--info">No hay modelos disponibles</div>}
          {m.models.map((model, i) => (
            <button
              key={model.id || 'default'}
              type="button"
              role="menuitemradio"
              aria-checked={model.id === m.current}
              className={`cs-mi ${model.id === m.current ? 'on' : ''}`}
              title={model.desc || undefined}
              onPointerEnter={() => setSubOpen(false)}
              onClick={() => { m.pick(model.id); close(); }}
            >
              <span className="cs-mi-t">
                <b>{model.name}</b>
                {model.badge && <span className="cs-mi-badge">{model.badge}</span>}
              </span>
              <span className="cs-mi-ck">{model.id === m.current && <IconCheck size={16} />}</span>
              {i < 9 && <span className="cs-mi-n" aria-hidden="true">{i + 1}</span>}
            </button>
          ))}
          {m.levels.length > 0 && (
            <>
              <div className="cs-sep" role="separator" />
              <div
                className="cs-sub-wrap"
                onPointerEnter={() => clearTimeout(subTimer.current)}
                onPointerLeave={() => { clearTimeout(subTimer.current); subTimer.current = setTimeout(() => setSubOpen(false), 180); }}
              >
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={subOpen}
                  className="cs-mi"
                  onClick={() => setSubOpen((v) => !v)}
                  onPointerEnter={() => setSubOpen(true)}
                  onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setSubOpen(true); } }}
                >
                  <span className="cs-mi-t"><b>Esfuerzo</b></span>
                  <span className="cs-mi-v">{levelLabel}</span>
                  <IconChevronRight size={15} />
                </button>
                {subOpen && (
                  <div className="cs-sub" role="menu" aria-label="Esfuerzo">
                    {m.levels.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        role="menuitemradio"
                        aria-checked={lv === m.level}
                        className={`cs-mi ${lv === m.level ? 'on' : ''}`}
                        title={m.LEVELS[lv]?.desc}
                        onClick={() => { m.setLevel(lv); close(); }}
                      >
                        <span className="cs-mi-t"><b>{m.LEVELS[lv]?.label || lv}</b></span>
                        <span className="cs-mi-ck">{lv === m.level && <IconCheck size={16} />}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
          <div className="cs-sep" role="separator" />
          {contextPct != null && (
            <div className="cs-mi cs-mi--info" aria-label={`Contexto usado: ${contextPct} %`}>
              <span className="cs-mi-t"><b>Contexto</b></span>
              <span className="cs-mi-v">{contextPct} % de {kTokens(contextWindow)}</span>
            </div>
          )}
          <button type="button" className="cs-mi" onClick={() => { close(); runCommand('workbench.openSettings'); }}>
            <span className="cs-mi-t"><b>Más modelos en Ajustes</b></span>
            {settingsChord && <span className="cs-mi-v">{settingsChord}</span>}
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}
