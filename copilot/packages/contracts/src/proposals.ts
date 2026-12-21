// Le bozze dei turni come le restituisce l'API (GET/POST /copilot/proposals).
// Definite una volta: le usano lo store (packages/db) e la dashboard (web/src/copilot).

export type ProposalStatus = "pending" | "approved" | "partially_approved" | "rejected" | "superseded" | "expired";

export interface ProposalWarning {
  rule: string;
  message: string;
}

/** Il turno come lo vede il manager. null se nel frattempo è stato cancellato. */
export interface ProposalShift {
  date: string;
  startTime: string;
  endTime: string;
  title: string;
}

export interface ProposalAssignment {
  /** Posizione nella bozza (0-based): è quella che si passa per approvare solo una parte. */
  index: number;
  shiftId: string;
  shift: ProposalShift | null;
  venueMemberId: string;
  person: string | null;
  roleId: string | null;
  role: string | null;
  reason: string;
  warnings: ProposalWarning[];
  /** Il turno nasce con la bozza (da un modello), all'approvazione. */
  newShift: boolean;
  /** Dopo l'approvazione: true se è entrata nei turni, false se il manager l'ha tolta. null finché la bozza è da decidere. */
  applied: boolean | null;
}

export interface ProposalUncovered {
  shiftId: string;
  shift: ProposalShift | null;
  roleId: string | null;
  role: string | null;
  missing: number;
  reason: string;
  newShift: boolean;
}

export interface ProposalSummary {
  id: string;
  venueId: string;
  weekStart: string;
  version: number;
  status: ProposalStatus;
  source: "chat" | "button";
  createdAt: string;
  decidedAt: string | null;
  covered: number;
  uncoveredPositions: number;
  warnings: number;
  /** Turni che la bozza crea dai modelli. */
  newShifts: number;
}

export interface ProposalView extends ProposalSummary {
  conversationId: string | null;
  decisionNote: string | null;
  assignments: ProposalAssignment[];
  uncovered: ProposalUncovered[];
}

/** Un'assegnazione che non passa più le regole, al momento dell'approvazione. */
export interface ProposalConflict {
  rule: string;
  message: string;
  shiftId: string;
  venueMemberId: string;
  /** La riga della bozza (0-based). Per un turno nuovo `shiftId` è la sua chiave. */
  index?: number;
}

export interface ApproveResult {
  status: "approved" | "partially_approved" | "expired";
  applied: { shiftId: string; venueMemberId: string; assignmentId: string }[];
  /** Righe saltate perché il turno era già finito (settimana iniziata). */
  skippedPast?: number[];
}
