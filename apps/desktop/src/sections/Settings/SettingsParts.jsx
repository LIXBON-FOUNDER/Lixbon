// SettingsParts.jsx — piezas comunes de las páginas de Ajustes (tablero «IDE · Ajustes»): el
// título de la página con su frase y la cabecera de cada grupo de filas.

export function PageHead({ title, sub, children }) {
  return (
    <div className="spage__head">
      <div className="spage__title">
        <span className="spage__h1">{title}</span>
        {sub && <span className="ds-cap">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

export function SectionHead({ label, hint, children }) {
  return (
    <div className="ssec__head">
      <div className="ssec__headtext">
        <span className="ssec__label">{label}</span>
        {hint && <span className="ssec__hint">{hint}</span>}
      </div>
      {children && <div className="ssec__headactions">{children}</div>}
    </div>
  );
}
