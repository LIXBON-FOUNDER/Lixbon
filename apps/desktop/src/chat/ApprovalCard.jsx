// ApprovalCard.jsx — «Te pide permiso» (tableros 05 y 06): qué quiere hacer el agente,
// el comando o el cambio exacto y tres respuestas: Permitir, Siempre en esta
// conversación y Rechazar. Aparece sobre la caja de entrada mientras el turno espera.
import { useChatStore } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { StatusLabel } from '../components/StatusIcon';
import { FileIcon } from '../editor/FileIcon';

const WHAT = {
  create: 'Quiere crear un archivo',
  update: 'Quiere modificar un archivo',
  delete: 'Quiere eliminar',
  rename: 'Quiere mover o renombrar',
  mkdir: 'Quiere crear una carpeta',
  command: 'Quiere ejecutar un comando',
};

const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();

export function ApprovalCard() {
  const pending = useChatStore((s) => s.pendingApproval);
  const resolveApproval = useChatStore((s) => s.resolveApproval);
  const root = useAppStore((s) => s.workspaceRoot);
  if (!pending) return null;

  const { tool, args, change } = pending;
  const isCommand = tool === 'run_command';
  const what = (change && WHAT[change.kind]) || (isCommand ? WHAT.command : `Quiere usar ${tool}`);
  const path = change?.path || args?.path || '';
  const command = isCommand ? (args?.command || change?.path || '') : '';
  const hasDiff = change && (change.sampleOld?.length > 0 || change.sampleNew?.length > 0);
  const hiddenLines = change
    ? Math.max(0, change.removed - (change.sampleOld?.length || 0)) + Math.max(0, change.added - (change.sampleNew?.length || 0))
    : 0;

  return (
    <div className="x-need x-need--dock" role="alertdialog" aria-label="El agente te pide permiso">
      <StatusLabel status="permission">Te pide permiso</StatusLabel>
      <span className="x-need-t">
        {what}
        {!isCommand && path && <span className="x-chf x-need-file"><FileIcon name={baseName(path)} size={16} />{path}</span>}
        {change && (change.added > 0 || change.removed > 0) && (
          <span className="x-need-counts">
            {change.added > 0 && <span className="x-add">+{change.added}</span>}
            {change.removed > 0 && <span className="x-del">−{change.removed}</span>}
          </span>
        )}
      </span>
      {isCommand && <span className="x-cmd">{command}</span>}
      {hasDiff && (
        <div className="x-code x-need-diff">
          {change.sampleOld.map((line, i) => <div key={`o${i}`} className="x-ln x-del"><span>−</span><span>{line}</span></div>)}
          {change.sampleNew.map((line, i) => <div key={`n${i}`} className="x-ln x-add"><span>+</span><span>{line}</span></div>)}
          {hiddenLines > 0 && <div className="x-ln"><span /><span className="x-need-more">… {hiddenLines} líneas más</span></div>}
        </div>
      )}
      <span className="x-need-actions">
        <button type="button" className="x-btn x-pri x-sm" onClick={() => resolveApproval('yes')}>Permitir</button>
        <button
          type="button"
          className="x-btn x-sm"
          onClick={() => resolveApproval('always')}
          title={isCommand ? 'No vuelve a preguntar por comandos en esta conversación' : 'Aplica sin preguntar el resto de cambios de esta conversación'}
        >
          Siempre en esta conversación
        </button>
        {isCommand && root && command && (
          <button type="button" className="x-btn x-sm" onClick={() => resolveApproval('project')}>
            Permitir en este proyecto
          </button>
        )}
        <button type="button" className="x-btn x-gho x-sm" onClick={() => resolveApproval('no')}>Rechazar</button>
      </span>
    </div>
  );
}
