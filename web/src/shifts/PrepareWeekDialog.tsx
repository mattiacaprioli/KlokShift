import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { CopilotApi, PrepareFrom } from "../copilot/api";
import { nothingMessage, prepareErrorMessage, prepareWeeks } from "../copilot/prepare";
import { Button, Select } from "../ui/primitives";
import { useWeekTemplates } from "./weekTemplates";

// «Prepara con il Copilot» (M4): la bozza di una settimana senza scrivere in chat.
// Il manager sceglie la settimana e da dove partire; il pianificatore sceglie le
// persone; la bozza si apre nella griglia per decidere. Niente cambia finché non approva.

type Props = {
  api: CopilotApi;
  /** Le sedi possibili: quella filtrata in Turni, o tutte. */
  venues: { id: string; name: string }[];
  /** Il lunedì della settimana in vista, "AAAA-MM-GG". */
  viewMonday: string;
  onClose(): void;
};

type From = PrepareFrom["from"];

const SOURCES: { value: From; label: string; hint: string }[] = [
  { value: "previous_week", label: "Come la settimana prima", hint: "Gli stessi turni della settimana precedente." },
  { value: "week_template", label: "Da un modello di settimana", hint: "I turni di una settimana salvata con un nome." },
  { value: "drafts", label: "Solo i turni già in bozza", hint: "Non crea turni: riempie i posti scoperti di quelli che ci sono." },
];

export function PrepareWeekDialog({ api, venues, viewMonday, onClose }: Props) {
  const navigate = useNavigate();
  const weeks = prepareWeeks(viewMonday);
  const [venueId, setVenueId] = useState(venues.length === 1 ? venues[0]!.id : "");
  const [weekStart, setWeekStart] = useState(weeks.initial);
  const [from, setFrom] = useState<From>("previous_week");
  const [templateId, setTemplateId] = useState("");
  const templates = useWeekTemplates(venueId || null);
  const noTemplates = !!venueId && templates.isSuccess && templates.data.length === 0;

  const prepare = useMutation({
    mutationFn: () =>
      api.prepareWeek({
        venueId,
        weekStart,
        ...(from === "week_template" ? { from, weekTemplateId: templateId } : { from }),
      } as { venueId: string; weekStart: string } & PrepareFrom),
    onSuccess: (result) => {
      if (result.proposalId) navigate(`/copilot/bozze/${result.proposalId}`);
    },
  });
  const nothing = prepare.data && prepare.data.proposalId === null ? nothingMessage(prepare.data.reason) : null;
  const ready = !!venueId && (from !== "week_template" || !!templateId) && !prepare.isPending;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (ready) prepare.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-label="Prepara con il Copilot"
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-y-auto rounded-2xl border border-border-2 bg-bg-0 p-6"
      >
        <header className="mb-5">
          <h2 className="font-serif text-xl text-t1">Prepara con il Copilot</h2>
          <p className="mt-1 text-sm text-t3">
            Il Copilot propone chi mettere nei turni, con le assenze e le regole della sede. Ricevi una bozza: i turni
            non cambiano finché non la approvi.
          </p>
        </header>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {venues.length > 1 ? (
            <Select aria-label="Sede" value={venueId} onChange={(e) => setVenueId(e.target.value)}>
              <option value="">Scegli la sede</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          ) : null}

          <Select aria-label="Settimana" value={weekStart} onChange={(e) => setWeekStart(e.target.value)}>
            {weeks.options.map((w) => (
              <option key={w.value} value={w.value}>
                {w.label}
              </option>
            ))}
          </Select>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-t1">Da dove parto</legend>
            {SOURCES.map((s) => (
              <label
                key={s.value}
                className={`flex cursor-pointer gap-3 rounded-xl border px-3 py-2 ${from === s.value ? "border-gold/60" : "border-border-2"}`}
              >
                <input
                  type="radio"
                  name="from"
                  value={s.value}
                  checked={from === s.value}
                  onChange={() => setFrom(s.value)}
                  className="mt-1 accent-gold"
                />
                <span>
                  <span className="block text-sm text-t1">{s.label}</span>
                  <span className="block text-xs text-t3">{s.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {from === "week_template" ? (
            noTemplates ? (
              <p className="text-sm text-t3">
                Questa sede non ha modelli di settimana. Salvane uno da «Altre azioni» → «Salva come modello di
                settimana».
              </p>
            ) : (
              <Select aria-label="Modello di settimana" value={templateId} onChange={(e) => setTemplateId(e.target.value)} disabled={!venueId}>
                <option value="">Scegli il modello</option>
                {(templates.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.shifts === 1 ? "1 turno" : `${t.shifts} turni`}
                  </option>
                ))}
              </Select>
            )
          ) : null}

          <p className="text-xs text-t4">
            Se per questa settimana c&apos;è già una bozza da decidere, la nuova la sostituisce.
          </p>

          {nothing ? <p className="text-sm text-t2">{nothing}</p> : null}
          {prepare.error ? (
            <p role="alert" className="text-sm text-error">
              {prepareErrorMessage(prepare.error)}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Chiudi</Button>
            <Button type="submit" variant="gold" disabled={!ready}>
              {prepare.isPending ? "Preparo…" : "Prepara la bozza"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
