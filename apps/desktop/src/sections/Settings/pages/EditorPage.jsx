// EditorPage.jsx — Ajustes → Interfaz y editor: tamaño del IDE, cómo se ve el
// código y el terminal por defecto.
import { useEffect, useState } from 'react';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import { useTerminalStore, SHELL_OPTIONS } from '../../../store/terminalStore';
import { Segmented } from '../../../components/Segmented';
import { Switch } from '../../../components/Switch';
import { Select } from '../../../components/Select';

import { useTheme } from '../../../lib/theme';
import { UI_SCALES, readUiScale, setUiScale } from '../../../lib/uiScale';
import { PageHead, SectionHead } from '../SettingsParts';

const THEMES = [
  { value: 'system', label: 'Sistema' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
];

export function EditorPage() {
  const editor = useWorkbenchStore((s) => s.editor);
  const setOption = useWorkbenchStore((s) => s.setEditorOption);
  const { defaultShell, setDefaultShell } = useTerminalStore();
  const [theme, setTheme] = useTheme();
  const [scale, setScale] = useState(readUiScale);

  useEffect(() => {
    const onScale = (e) => setScale(e.detail);
    window.addEventListener('lixbon:ui-scale', onScale);
    return () => window.removeEventListener('lixbon:ui-scale', onScale);
  }, []);

  return (
    <div className="spage">
      <PageHead title="Apariencia y editor" sub="Tema, tamaños, editor y terminal" />

      <section className="ssec rise rise--1">
        <SectionHead label="Tema" />
        <div className="sthemes" role="radiogroup" aria-label="Tema">
          {THEMES.map((th) => (
            <button key={th.value} type="button" role="radio" aria-checked={theme === th.value} className={`sthemes__opt ${theme === th.value ? 'on' : ''}`} onClick={() => setTheme(th.value)}>
              <span className={`sthemes__mini sthemes__mini--${th.value}`} aria-hidden="true"><i /><i /><i /></span>
              <span className="sthemes__name"><span className="sthemes__dot" />{th.label}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="ssec rise rise--1">
        <SectionHead label="Interfaz" />
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Tamaño de la interfaz</span>
              <span className="srow__hint">También con Ctrl + y Ctrl −. Ctrl 0 lo restablece.</span>
            </div>
            <Segmented size="sm" width={48} value={scale} onChange={setUiScale} options={UI_SCALES.map((n) => ({ value: n, label: `${Math.round(n * 100)}%` }))} />
          </div>
        </div>
      </section>

      <div className="spage__cols">
      <section className="ssec rise rise--2">
        <SectionHead label="Editor" />
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Tamaño de fuente</span>
              <span className="srow__hint">Del código, de 10 a 22 px.</span>
            </div>
            <span className="stepper">
              <button className="ic" onClick={() => setOption('fontSize', Math.max(10, editor.fontSize - 1))} aria-label="Reducir">−</button>
              <span className="mono stepper__value" key={editor.fontSize}>{editor.fontSize}</span>
              <button className="ic" onClick={() => setOption('fontSize', Math.min(22, editor.fontSize + 1))} aria-label="Aumentar">+</button>
            </span>
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Tabulación</span>
              <span className="srow__hint">Espacios por nivel.</span>
            </div>
            <Segmented size="sm" width={44} value={editor.tabSize} onChange={(v) => setOption('tabSize', v)} options={[2, 4, 8].map((n) => ({ value: n, label: String(n) }))} />
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Ajuste de línea</span>
              <span className="srow__hint">Parte las líneas largas.</span>
            </div>
            <Switch checked={editor.wordWrap} onChange={(v) => setOption('wordWrap', v)} label="Ajuste de línea" />
          </div>
        </div>
      </section>

      <section className="ssec rise rise--3">
        <SectionHead label="Terminal" />
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Shell</span>
              <span className="srow__hint">La que abre cada terminal nueva.</span>
            </div>
            <Select value={defaultShell} onChange={setDefaultShell} options={SHELL_OPTIONS.map((s) => ({ value: s.id, label: s.label }))} />
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}
