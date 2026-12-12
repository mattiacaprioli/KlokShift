import { cn } from "@/lib/cn";
import type { ProposalAssignment, ProposalUncovered } from "./contracts";
import { dayLabel, timeRange, type ProposalGrid as Grid } from "./proposals";

// La bozza come la griglia di Turni: persone in riga, giorni in colonna, «Da coprire»
// in cima. Ogni cella è un pulsante: il clic apre il dettaglio (motivo, avvisi,
// conflitti) sotto la griglia, dove si toglie o si rimette la riga.

export type Focus = { kind: "assignment"; index: number } | { kind: "uncovered"; day: number; position: number };

type Props = {
  grid: Grid;
  pending: boolean;
  selected: ReadonlySet<number>;
  conflicts: ReadonlyMap<number, string[]>;
  focus: Focus | null;
  onFocus(focus: Focus): void;
};

export function ProposalGrid({ grid, pending, selected, conflicts, focus, onFocus }: Props) {
  const isFocused = (f: Focus) => JSON.stringify(f) === JSON.stringify(focus);
  const hasUncovered = grid.uncovered.some((d) => d.length > 0);

  return (
    // Su uno schermo stretto la griglia scorre in orizzontale: le colonne restano leggibili.
    <div className="overflow-x-auto">
      <div role="grid" aria-label="Bozza della settimana" className="grid min-w-[760px] grid-cols-[150px_repeat(7,minmax(0,1fr))] gap-1 text-xs">
        <div role="row" className="contents">
          {/* Una casella vera (anche se vuota a vista): con sr-only uscirebbe dalla griglia e sposterebbe tutto. */}
          <div role="columnheader">
            <span className="sr-only">Persona</span>
          </div>
          {grid.dates.map((date) => (
            <div key={date} role="columnheader" className="px-1 py-1.5 text-center font-semibold text-t3">
              {dayLabel(date)}
            </div>
          ))}
        </div>

        {hasUncovered ? (
          <div role="row" className="contents">
            <div role="rowheader" className="flex items-center rounded-lg bg-error/10 px-2 py-2 font-semibold text-error">
              Da coprire
            </div>
            {grid.uncovered.map((slots, day) => (
              <div key={day} role="gridcell" className="flex min-h-12 flex-col gap-1 rounded-lg border border-dashed border-border-2 p-1">
                {slots.map((u, position) => (
                  <UncoveredChip
                    key={position}
                    slot={u}
                    focused={isFocused({ kind: "uncovered", day, position })}
                    onClick={() => onFocus({ kind: "uncovered", day, position })}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : null}

        {grid.rows.map((row) => (
          <div key={row.venueMemberId} role="row" className="contents">
            <div role="rowheader" className="flex items-center rounded-lg bg-bg-2 px-2 py-2 font-semibold text-t1">
              <span className="truncate">{row.person}</span>
            </div>
            {row.days.map((assignments, day) => (
              <div key={day} role="gridcell" className="flex min-h-12 flex-col gap-1 rounded-lg border border-border-2 p-1">
                {assignments.map((a) => (
                  <AssignmentChip
                    key={a.index}
                    assignment={a}
                    excluded={(pending && !selected.has(a.index)) || a.applied === false}
                    conflict={conflicts.has(a.index)}
                    focused={isFocused({ kind: "assignment", index: a.index })}
                    onClick={() => onFocus({ kind: "assignment", index: a.index })}
                  />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function AssignmentChip({
  assignment: a,
  excluded,
  conflict,
  focused,
  onClick,
}: {
  assignment: ProposalAssignment;
  excluded: boolean;
  conflict: boolean;
  focused: boolean;
  onClick(): void;
}) {
  const label = [
    a.shift ? `${timeRange(a.shift)} ${a.shift.title}` : "",
    a.role ?? "",
    a.newShift ? "turno nuovo" : "",
    a.warnings.length > 0 ? "con avvisi" : "",
    conflict ? "in conflitto" : "",
    excluded ? "tolto dalla bozza" : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={focused}
      className={cn(
        "focus-gold w-full rounded-md border px-1.5 py-1 text-left leading-tight transition",
        conflict ? "border-error/60 bg-error/10" : "border-border-2 bg-bg-card hover:bg-bg-2",
        focused && "ring-2 ring-gold",
        excluded && "opacity-45 line-through",
      )}
    >
      <span className="flex items-center gap-1 font-mono text-[11px] text-t1">
        {a.newShift ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-gold" /> : null}
        {a.shift ? timeRange(a.shift) : "—"}
        {a.warnings.length > 0 ? (
          <span aria-hidden className="ml-auto font-sans font-bold text-warning">
            !
          </span>
        ) : null}
      </span>
      <span className="block truncate text-[11px] text-t3">
        {a.shift?.title}
        {a.role ? ` · ${a.role}` : ""}
      </span>
    </button>
  );
}

function UncoveredChip({ slot, focused, onClick }: { slot: ProposalUncovered; focused: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={focused}
      aria-label={`Scoperto: ${slot.shift ? `${timeRange(slot.shift)} ${slot.shift.title}` : ""}${slot.role ? `, ${slot.role}` : ""}, mancano ${slot.missing}`}
      className={cn(
        "focus-gold w-full rounded-md bg-error/10 px-1.5 py-1 text-left leading-tight text-error",
        focused && "ring-2 ring-gold",
      )}
    >
      <span className="block font-mono text-[11px]">{slot.shift ? timeRange(slot.shift) : "—"}</span>
      <span className="block truncate text-[11px]">
        {slot.role ?? slot.shift?.title} · {slot.missing}
      </span>
    </button>
  );
}
