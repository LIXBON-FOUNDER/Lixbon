// ChatHeads.jsx — los chats de Lixbon Team en la barra inferior, en cualquier modo (como los chats
// de Facebook): cada conversación fijada es una pestaña con su cara o su #, y un clic la despliega
// en una ventanita encima de la barra para leer y contestar sin dejar lo que estás haciendo.
// El «+» elige qué conversaciones se fijan (la lista se comparte con la ventana de Team).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { useTeamStore } from '../store/teamStore';
import { useAcopladosStore } from '../store/acopladosStore';
import { Mensajes, Escribiendo, useSoltarArchivos } from '../chat/ChannelView';
import { HiloPanel } from '../chat/HiloPanel';
import { Composer } from '../chat/Composer';
import { Visor } from '../chat/Adjunto';
import { Cara, nombreDe } from '../ui/Panel';
import { IconHash, IconLock } from '../ui/icons';
import { Icono } from '@lixbon/icons';
import { useChatHeads } from './chatHeadsStore';
import '../styles/team.css';

function conversaciones(proyectos, directos) {
  return [
    ...proyectos.flatMap((p) => p.canales.map((c) => ({ id: c.id, nombre: `#${c.nombre}`, corto: c.nombre, sub: p.nombre, canal: c }))),
    ...directos.map((d) => ({ id: d.id, nombre: nombreDe(d.con), corto: nombreDe(d.con), sub: 'Directo', canal: d })),
  ];
}

const Marca = ({ canal, size }) => (canal.tipo === 'directo'
  ? <Cara usuario={canal.con} estado={canal.estado} size={size} />
  : canal.tipo === 'privado' ? <IconLock size={size - 6} /> : <IconHash size={size - 6} />);

/** Mantiene montado lo que se cierra el tiempo de su animación de salida: `[valor mostrado, cerrando]`. */
function usePresence(value, ms = 180) {
  const [shown, setShown] = useState(value);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (value) { setShown(value); setClosing(false); return undefined; }
    if (!shown) return undefined;
    setClosing(true);
    const t = setTimeout(() => { setShown(null); setClosing(false); }, ms);
    return () => clearTimeout(t);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return [value || shown, closing && !value];
}

/** Para cerrar al pulsar fuera (sin contar la barra, donde está su pestaña). */
function useFuera(ref, onFuera) {
  useEffect(() => {
    const fuera = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('.chead, .chead-add')) onFuera(); };
    window.addEventListener('pointerdown', fuera);
    return () => window.removeEventListener('pointerdown', fuera);
  }, [ref, onFuera]);
}

function Elegir({ todas, closing }) {
  const { ids, alternar } = useAcopladosStore();
  const ref = useRef(null);
  useFuera(ref, () => useChatHeads.getState().elegir(false));
  return (
    <div className={`chead-win chead-win--pick ${closing ? 'is-closing' : ''}`} ref={ref} role="dialog" aria-label="Chats en la barra">
      <div className="chead-win__head"><b>Chats en la barra</b></div>
      <div className="chead-pick">
        {todas.length === 0 && <p className="tvacio">Aún no tienes conversaciones en Team.</p>}
        {todas.map((c) => {
          const on = (ids || []).includes(c.id);
          return (
            <button key={c.id} type="button" className={`chead-pick__row ${on ? 'on' : ''}`} onClick={() => alternar(c.id)} aria-pressed={on}>
              <span className="chead-pick__mark"><Marca canal={c.canal} size={20} /></span>
              <span className="chead-pick__t"><span>{c.nombre}</span><span>{c.sub}</span></span>
              {on && <Icono nombre="hecho" size={16} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Ventana({ c, closing }) {
  const { hiloId, conexion, canalId, abrirCanal } = useTeamStore();
  const quitar = useAcopladosStore((s) => s.alternar);
  const ref = useRef(null);
  useEffect(() => { if (canalId !== c.id) abrirCanal(c.id); }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const canal = canalId === c.id ? useTeamStore.getState().canalActivo() : null;
  const soltar = useSoltarArchivos(c.id, c.id);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) useChatHeads.getState().cerrar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  return (
    <div className={`chead-win ${closing ? 'is-closing' : ''}`} ref={ref} role="dialog" aria-label={c.nombre} {...soltar.props}>
      {soltar.encima && <div className="tsoltar">Suelta para adjuntar</div>}
      <div className="chead-win__head">
        <span className="chead-win__mark"><Marca canal={c.canal} size={22} /></span>
        <span className="chead-win__t"><b>{c.nombre}</b><span>{c.sub}</span></span>
        <button type="button" className="x-ib" onClick={() => invoke('team_abrir').catch(() => {})} title="Abrir en Lixbon Team" aria-label="Abrir en Lixbon Team"><Icono nombre="externo" size={15} /></button>
        <button type="button" className="x-ib" onClick={() => useChatHeads.getState().cerrar()} title="Minimizar (Esc)" aria-label="Minimizar"><Icono nombre="minimizar" size={15} /></button>
        <button type="button" className="x-ib" onClick={() => { useChatHeads.getState().cerrar(); quitar(c.id); }} title="Quitar de la barra" aria-label="Quitar de la barra"><Icono nombre="cerrar" size={15} /></button>
      </div>
      {!canal ? <p className="tvacio">Cargando…</p> : hiloId ? <HiloPanel canal={canal} raizId={hiloId} /> : (
        <>
          <Mensajes canal={canal} compacto />
          <Escribiendo canalId={canal.id} />
          <Composer canal={canal} desconectado={conexion !== 'conectado'} compacto />
        </>
      )}
      <Visor />
    </div>
  );
}

export default function ChatHeads() {
  const { sesion, proyectos, directos, noLeidos } = useTeamStore();
  const { ids, cargar } = useAcopladosStore();
  const { open, choosing, alternar, elegir } = useChatHeads();
  const [shownId, closingWin] = usePresence(open);
  const [picking, closingPick] = usePresence(choosing);
  useEffect(() => { cargar(); }, [cargar]);
  if (sesion !== 'ok') return null;

  const todas = conversaciones(proyectos, directos);
  const fijadas = (ids || []).map((id) => todas.find((c) => c.id === id)).filter(Boolean);
  const abierta = shownId ? fijadas.find((c) => c.id === shownId) || todas.find((c) => c.id === shownId) || null : null;

  return (
    <div className="cheads" role="group" aria-label="Chats de Team">
      {fijadas.map((c) => (
        <button key={c.id} type="button" className={`chead ${open === c.id ? 'on' : ''}`} onClick={() => alternar(c.id)} title={`${c.nombre} · ${c.sub}`} aria-expanded={open === c.id}>
          <Marca canal={c.canal} size={16} />
          <span className="chead__t">{c.corto}</span>
          {open !== c.id && noLeidos[c.id] > 0 && <span className="chead__n">{noLeidos[c.id]}</span>}
        </button>
      ))}
      <button type="button" className="chead-add" onClick={() => elegir(!choosing)} title="Elegir chats para la barra" aria-label="Elegir chats para la barra" aria-expanded={choosing}>
        <Icono nombre={fijadas.length ? 'mas' : 'chat'} size={15} />{fijadas.length ? null : <span>Chats</span>}
      </button>
      {/* Las ventanitas van fuera de la barra (portal): no heredan sus estilos ni su altura. */}
      {picking && createPortal(<Elegir todas={todas} closing={closingPick} />, document.body)}
      {abierta && createPortal(<Ventana key={abierta.id} c={abierta} closing={closingWin} />, document.body)}
    </div>
  );
}
