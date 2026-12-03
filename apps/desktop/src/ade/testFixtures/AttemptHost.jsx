// AttemptHost.jsx — solo para pruebas: monta las acciones de un intento (aprobar, responder,
// detener, reintentar, continuar, cola, bifurcar, compartir, evidencia, integración, cambios y
// autonomía) con el mismo `attempt_detail` que lee el ADE. Las pruebas de cada acción la usan
// como anfitrión; la composición visual de verdad está en AdeAttemptView e AdeInspector.
import { AttemptAnswer } from '../AttemptAnswer';
import { AttemptApproval } from '../AttemptApproval';
import { AttemptChanges } from '../AttemptChanges';
import { AttemptIntegration } from '../AttemptIntegration';
import { AttemptOwnership } from '../AttemptOwnership';
import { AttemptProofPack } from '../AttemptProofPack';
import { AttemptQueue } from '../AttemptQueue';
import { AttemptLineage } from '../AttemptLineage';
import { AttemptResume } from '../AttemptResume';
import { AttemptRetry } from '../AttemptRetry';
import { AttemptShareWorktree } from '../AttemptShareWorktree';
import { AttemptStop } from '../AttemptStop';
import { AttemptTransfer } from '../AttemptTransfer';
import { AutonomyEditor } from '../AutonomyEditor';
import { CoreModelNotice } from '../CoreModelNotice';
import { ATTEMPT_DETAIL_V2 } from '../coreModelContract';
import { useCoreQuery } from '../useCoreQuery';

export function AttemptHost({ attemptId, projectId = null, coreModel, onOpenAttempt, active = true }) {
  const enabled = Boolean(active && attemptId && coreModel?.vNext);
  const v2 = Array.isArray(coreModel?.queries) && coreModel.queries.includes(ATTEMPT_DETAIL_V2);
  const state = useCoreQuery(v2 ? ATTEMPT_DETAIL_V2 : 'attempt_detail', { attempt_id: attemptId }, { enabled });
  const attempt = state.data?.attempt ?? null;
  if (!enabled) return null;
  if (!attempt) return state.error ? <CoreModelNotice error={state.error} onRetry={state.retry} /> : <p role="status">Cargando el intento.</p>;
  return (
    <section data-testid="attempt-detail">
      <AttemptOwnership key={`owner-${attempt.id}`} attempt={attempt} active={active} onChanged={state.retry} />
      <AttemptTransfer key={`transfer-${attempt.id}`} attempt={attempt} projectId={projectId} active={active} />
      {attempt.status === 'pending_approval' && <AttemptApproval attemptId={attempt.id} onDecided={state.retry} />}
      <AttemptShareWorktree attempt={attempt} onShared={state.retry} />
      {attempt.status === 'awaiting_terminal_approval' && <AttemptAnswer attemptId={attempt.id} onAnswered={state.retry} />}
      <AttemptStop taskId={attempt.task_id} status={attempt.status} onStopped={state.retry} />
      <AttemptRetry attempt={attempt} onRetried={state.retry} />
      <AttemptResume attempt={attempt} onResumed={state.retry} />
      <AttemptQueue attempt={attempt} />
      <AttemptLineage attempt={attempt} onOpenAttempt={onOpenAttempt} active={active} />
      <AttemptProofPack attempt={attempt} onDecided={state.retry} active={active} />
      <AttemptIntegration attempt={attempt} onDone={state.retry} active={active} />
      <AttemptChanges taskId={attempt.task_id} status={attempt.status} worktree={attempt.worktree} onReviewed={state.retry} />
      <AutonomyEditor attemptId={attempt.id} />
    </section>
  );
}
