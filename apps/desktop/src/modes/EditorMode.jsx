// EditorMode.jsx — archivos, editor, panel inferior y agente lado a lado (tablero
// «IDE · Editor con agente»). Se mantiene montado aunque se cambie de modo: los PTY
// del terminal y el estado del editor viven aquí. Los paneles se pliegan animados
// sin desmontarse (Collapse). La barra de actividad vive en el marco (AppShell).
import { useState } from 'react';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useAppStore } from '../store/appStore';
import { Panel } from '../layout/Panel';
import { Gutter } from '../layout/Gutter';
import { Collapse } from '../layout/Collapse';
import { RightDock } from '../layout/RightDock';
import { EditorArea } from '../editor/EditorArea';
import { BottomDock } from '../editor/BottomDock';
import { AgentPanel } from '../chat/AgentPanel';
import { FileTree } from '../sections/Workspace/FileTree';
import { SearchPanel } from '../sections/Search/SearchPanel';
import { McpList } from '../sections/Extensions/McpList';
import { IdeOwnershipBanner, IdeAgentSidecars } from '../ade/IdeAgentWork';


const GAP = 8;

export function EditorMode({ active }) {
  const [ideTarget, setIdeTarget] = useState(null);
  const { sideOpen, sideView, agentOpen, sizes, toggleAgent, toggleSide, setSize, persistSizes } = useWorkbenchStore();
  const terminalOpen = useAppStore((s) => s.panels.terminal);
  const toggleTerminal = useAppStore((s) => s.toggleTerminal);

  return (
    <div className="wb wb--editor">
      <Collapse open={sideOpen} size={sizes.side + GAP}>
        <Panel id="side" className="sidepanel">
          {sideView === 'files' && <FileTree />}
          {sideView === 'search' && <SearchPanel />}
          {sideView === 'extensions' && <McpList />}
        </Panel>
        <Gutter sizeKey="side" onDoubleClick={toggleSide} />
      </Collapse>

      <div className="wb__col">
        <Panel id="code" className="wb__grow">
          <IdeOwnershipBanner active={active} onSelect={setIdeTarget} />
          <EditorArea />
        </Panel>
        <Collapse axis="y" open={terminalOpen} size={sizes.terminal + GAP}>
          <Gutter dir="y" sizeKey="terminal" invert onDoubleClick={() => { setSize('terminal', sizes.terminal > 300 ? 190 : 420); persistSizes(); }} />
          <Panel id="term" className="termdock">
            <BottomDock onClose={toggleTerminal} />
          </Panel>
        </Collapse>
      </div>

      <IdeAgentSidecars target={ideTarget} active={active} onClose={() => setIdeTarget(null)} />
      {active && (
        <RightDock open={agentOpen}>
          <AgentPanel onClose={toggleAgent} />
        </RightDock>
      )}
    </div>
  );
}
