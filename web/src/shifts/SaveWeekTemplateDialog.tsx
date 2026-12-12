import { useState, type FormEvent } from "react";
import { Button, Input, Select } from "../ui/primitives";
import { useToast } from "../ui/Toast";
import { useWeekTemplateActions, useWeekTemplates, weekTemplateErrorMessage, type WeekTemplate } from "./weekTemplates";

// «Salva come modello di settimana» da Turni: la settimana che si sta guardando diventa
// un modello con un nome. Sotto, i modelli della sede, da rinominare o eliminare.
// Il Copilot li usa su richiesta: «prepara la prossima settimana con il modello …».

type Props = {
  /** Le sedi possibili: quella filtrata in Turni, o tutte. */
  venues: { id: string; name: string }[];
  /** Il lunedì della settimana in vista, "AAAA-MM-GG". */
  weekStart: string;
  weekLabel: string;
  onClose(): void;
};

export function SaveWeekTemplateDialog({ venues, weekStart, weekLabel, onClose }: Props) {
  const toast = useToast();
  const [venueId, setVenueId] = useState(venues.length === 1 ? venues[0]!.id : "");
  const [name, setName] = useState("");
  const { save } = useWeekTemplateActions();
  const templates = useWeekTemplates(venueId || null);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!venueId) return;
    save.mutate(
      { venueId, name: name.trim(), weekStart },
      {
        onSuccess: () => {
          toast.show(`Modello «${name.trim()}» salvato. Chiedi al Copilot di usarlo per una settimana.`);
          setName("");
        },
      },
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-label="Salva come modello di settimana"
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-y-auto rounded-2xl border border-border-2 bg-bg-0 p-6"
      >
        <header className="mb-5">
          <h2 className="font-serif text-xl text-t1">Salva come modello di settimana</h2>
          <p className="mt-1 text-sm text-t3">
            I turni della settimana {weekLabel}: giorni, orari e posti per ruolo. Le persone no: le sceglie il Copilot
            ogni volta, con le assenze e le regole di quel momento.
          </p>
        </header>

        <form onSubmit={onSubmit} className="flex flex-col gap-3">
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
          <Input
            aria-label="Nome del modello"
            placeholder="Settimana normale"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="text-xs text-t4">Con un nome già usato in questa sede, il modello si aggiorna.</p>
          {save.error ? (
            <p role="alert" className="text-sm text-error">
              {weekTemplateErrorMessage(save.error)}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Chiudi</Button>
            <Button type="submit" variant="gold" disabled={!venueId || !name.trim() || save.isPending}>
              {save.isPending ? "Salvo…" : "Salva modello"}
            </Button>
          </div>
        </form>

        {venueId && (templates.data?.length ?? 0) > 0 ? (
          <section className="mt-6 border-t border-border-2 pt-4">
            <h3 className="mb-2 text-sm font-semibold text-t1">Modelli di questa sede</h3>
            <ul className="flex flex-col divide-y divide-border-2">
              {templates.data!.map((t) => (
                <TemplateRow key={t.id} template={t} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/** Un modello: nome e turni; si rinomina sul posto, si elimina con una conferma. */
function TemplateRow({ template }: { template: WeekTemplate }) {
  const { rename, remove } = useWeekTemplateActions();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState(template.name);
  const error = rename.error ?? remove.error;

  function onRename(event: FormEvent) {
    event.preventDefault();
    rename.mutate({ id: template.id, name: name.trim() }, { onSuccess: () => setEditing(false) });
  }

  return (
    <li className="py-2 text-sm">
      {editing ? (
        <form onSubmit={onRename} className="flex items-center gap-2">
          <Input aria-label="Nuovo nome" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <Button onClick={() => setEditing(false)}>Annulla</Button>
          <Button type="submit" disabled={!name.trim() || rename.isPending}>
            Salva
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-t1">{template.name}</span>
            <span className="block text-xs text-t3">
              {template.shifts === 1 ? "1 turno" : `${template.shifts} turni`}
            </span>
          </span>
          {confirming ? (
            <>
              <Button onClick={() => setConfirming(false)}>Annulla</Button>
              <Button variant="danger" onClick={() => remove.mutate(template.id)} disabled={remove.isPending}>
                Elimina davvero
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setEditing(true)}>Rinomina</Button>
              <Button variant="danger" onClick={() => setConfirming(true)}>
                Elimina
              </Button>
            </>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-error">
          {weekTemplateErrorMessage(error)}
        </p>
      ) : null}
    </li>
  );
}
