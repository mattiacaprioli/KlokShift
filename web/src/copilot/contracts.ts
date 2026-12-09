// Gli eventi SSE sono definiti una volta sola, nel servizio del Copilot
// (copilot/packages/contracts). La dashboard li importa da lì: se il server
// cambia un evento, qui se ne accorge il typecheck, non un utente.
export { encodeSseEvent, sseEventSchema } from "../../../copilot/packages/contracts/src/index.js";
export type {
  ApproveResult,
  ProposalAssignment,
  ProposalConflict,
  ProposalShift,
  ProposalStatus,
  ProposalSummary,
  ProposalUncovered,
  ProposalView,
  SseEvent,
} from "../../../copilot/packages/contracts/src/index.js";
