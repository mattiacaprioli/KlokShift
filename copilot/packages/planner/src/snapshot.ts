// Lo snapshot di pianificazione, come lo restituisce la RPC copilot_planning_snapshot
// (supabase/migrations/20261209000000_copilot_planning_snapshot.sql).
// Date "AAAA-MM-GG"; istanti "AAAA-MM-GGThh:mm:ss" nell'ora locale della sede, senza fuso.

export interface SchedulingRules {
  /** 0 = nessun vincolo. */
  minRestMinutes: number;
  maxDailyMinutes: number;
  maxWeeklyMinutes: number;
}

export interface PlanningPerson {
  venueMemberId: string;
  memberId: string;
  name: string;
  employmentType: string;
  roleIds: string[];
  /** Solo se chi chiede ha il permesso «Team». */
  contract: { hours: number; period: "day" | "week" | "month" } | null;
}

export interface PlanningShift {
  id: string;
  title: string;
  date: string;
  startsAt: string;
  endsAt: string;
  positionsTotal: number;
  requirements: { roleId: string; count: number }[];
  assignments: { id: string; venueMemberId: string; roleId: string | null; status: string }[];
}

/** Un turno a cui la persona è già assegnata, in qualsiasi sede dell'azienda. */
export interface Commitment {
  memberId: string;
  shiftId: string;
  venueId: string;
  startsAt: string;
  endsAt: string;
  draft: boolean;
}

export interface PlanningAbsence {
  memberId: string;
  startDate: string;
  endDate: string;
  /** Solo per le assenze di qualche ora (permessi). */
  startTime: string | null;
  endTime: string | null;
  status: "approved" | "pending";
}

export interface PlanningSnapshot {
  venue: { id: string; workspaceId: string; name: string; rules: SchedulingRules };
  week: { from: string; to: string };
  closedDates: string[];
  people: PlanningPerson[];
  shifts: PlanningShift[];
  commitments: Commitment[];
  absences: PlanningAbsence[];
}

/** Una persona su un turno, con il ruolo (null se il turno non chiede ruoli). */
export interface Assignment {
  shiftId: string;
  venueMemberId: string;
  roleId: string | null;
}
