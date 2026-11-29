// WorkingLine.jsx — la línea «trabajando» junto al título del intento. Lleva la nube detrás de
// la frase (el único sitio, con los turnos de Lixbon, donde va la nube).
// Con Lixbon la frase dice qué hace y dónde, y va cambiando con lo que el Core sabe: los archivos
// que ya tocó (escribiendo) y, antes de tocar nada, explorar y planear la tarea; cada frase con su
// movimiento del rombo. Con Claude Code o Codex, su propio logo animado y «Trabajando».
import { useEffect, useState } from 'react';
import { ProviderMark, isLixbon } from '../orch/agent/ProviderMark';

const base = (p) => String(p ?? '').split(/[\\/]/).pop();
const pathOf = (f) => (typeof f === 'string' ? f : f?.path);

/** Las frases que puede decir Lixbon con lo que se sabe del intento. Puras, para probarlas. */
export function lixbonPhrases({ files = [], where, title }) {
  const at = where ? ` en ${where}` : '';
  const touched = [...new Set(files.map(pathOf).filter(Boolean))].slice(-4);
  if (touched.length) {
    return touched.flatMap((p) => [
      { text: `Escribiendo ${base(p)}${at}`, mode: 'escribir' },
      { text: `Leyendo ${base(p)} y lo que lo usa`, mode: 'lineas' },
    ]);
  }
  return [
    { text: `Explorando el proyecto${at}`, mode: 'ondas' },
    { text: title ? `Planeando «${title}»` : 'Planeando la tarea', mode: 'prisma' },
    { text: `Pensando el primer cambio${at}`, mode: 'destellos' },
  ];
}

export function WorkingLine({ provider, files, where, title, time }) {
  const lixbon = isLixbon(provider);
  const phrases = lixbon ? lixbonPhrases({ files, where, title }) : null;
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!phrases || phrases.length < 2) return undefined;
    const t = setInterval(() => setI((n) => n + 1), 4800);
    return () => clearInterval(t);
  }, [phrases?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = phrases ? phrases[i % phrases.length] : { text: 'Trabajando', mode: 'contorno' };

  return (
    <span className="x-work" role="status">
      <ProviderMark provider={provider} size={lixbon ? 27 : 18} working mode={now.mode} />
      <span className="lx-nube">{now.text}</span>
      {time && <span className="t">{time}</span>}
    </span>
  );
}
