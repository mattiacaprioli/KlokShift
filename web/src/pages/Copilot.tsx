import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import type { CopilotApi } from "../copilot/api";
import type { ChatMessage } from "../copilot/chatState";
import { copilotApi } from "../copilot/client";
import { copilotErrorMessage, useCopilotChat } from "../copilot/useCopilotChat";
import { NoVenues } from "../venues/NoVenues";
import { Button, PageHeader, Placeholder, Select, Spinner } from "../ui/primitives";

const MAX_LENGTH = 2000;

/** Domande pronte: mostrano cosa sa fare il Copilot senza dover leggere istruzioni. */
const SUGGESTIONS = [
  "Chi lavora questo sabato?",
  "Quali turni della settimana sono ancora in bozza?",
  "Chi è assente la prossima settimana?",
  "Quante ore ha lavorato il team questo mese?",
];

export function CopilotPage() {
  if (!copilotApi) {
    return (
      <>
        <PageHeader title="Copilot" />
        <Placeholder
          title="Il Copilot non è attivo"
          detail="Per provarlo in locale imposta EXPO_PUBLIC_COPILOT_API_URL nel .env della root e avvia il servizio in copilot/."
        />
      </>
    );
  }
  return <CopilotChat api={copilotApi} />;
}

function CopilotChat({ api }: { api: CopilotApi }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { venues } = useOwnerVenues();
  const onCreated = useCallback((newId: string) => navigate(`/copilot/${newId}`, { replace: true }), [navigate]);
  const chat = useCopilotChat({ api, conversationId: id, onCreated });

  // Per una chat nuova si sceglie la sede; con una sola sede non c'è niente da scegliere.
  const [picked, setPicked] = useState("");
  const newChatVenue = picked || (venues.length === 1 ? venues[0]!.id : "");
  const venueId = chat.venueId ?? (id ? null : newChatVenue || null);
  const venueName = venues.find((v) => v.id === venueId)?.name;
  const isNew = !id && chat.messages.length === 0;

  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const last = chat.messages.at(-1);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chat.messages.length, last?.content, chat.activity]);

  function ask(question: string) {
    if (!question.trim() || chat.busy || (!id && !newChatVenue)) return;
    void chat.send(question, newChatVenue || undefined);
    setText("");
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    ask(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Invio manda, Maiusc+Invio va a capo: come nei Messaggi.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      ask(text);
    }
  }

  if (venues.length === 0) return <NoVenues />;

  return (
    <div className="mx-auto flex h-[calc(100dvh-4rem)] max-w-3xl flex-col">
      <PageHeader
        title="Copilot"
        subtitle={venueName ? `Sede ${venueName} · risponde solo con i dati di KlokShift` : "Risponde solo con i dati di KlokShift"}
        actions={
          id ? (
            <Button onClick={() => navigate("/copilot")} disabled={chat.busy}>
              Nuova conversazione
            </Button>
          ) : null
        }
      />

      <section aria-label="Conversazione con il Copilot" className="min-h-0 flex-1 overflow-y-auto pb-4">
        {chat.loading ? (
          <Spinner label="Apro la conversazione…" />
        ) : chat.loadError ? (
          <Placeholder
            title={copilotErrorMessage(chat.loadError)}
            action={<Button onClick={() => navigate("/copilot")}>Nuova conversazione</Button>}
          />
        ) : isNew ? (
          <div className="flex flex-col gap-6 pt-6">
            <p className="max-w-xl text-sm text-t2">
              Chiedi dei turni, del team, delle assenze e delle ore delle tue sedi. Il Copilot legge i dati con i tuoi
              permessi e per ora non modifica niente.
            </p>
            {venues.length > 1 ? (
              <div className="max-w-xs">
                <Select aria-label="Sede della conversazione" value={picked} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">Scegli la sede</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <ul className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <Button onClick={() => ask(s)} disabled={!newChatVenue}>
                    {s}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="flex flex-col gap-4 pt-2">
            {chat.messages.map((m) => (
              <MessageRow key={m.id} message={m} activity={m === last ? chat.activity : null} />
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </section>

      <form onSubmit={onSubmit} className="shrink-0 border-t border-border-2 pt-4">
        <div className="flex items-end gap-2">
          <textarea
            aria-label="Domanda per il Copilot"
            value={text}
            maxLength={MAX_LENGTH}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={!id && !newChatVenue ? "Scegli prima la sede" : "Scrivi una domanda…"}
            disabled={!!chat.loadError || (!id && !newChatVenue)}
            className="focus-gold max-h-40 min-h-11 w-full resize-y rounded-xl border border-border-2 bg-bg-1 px-3 py-2 text-sm text-t1 placeholder:text-t4"
          />
          {chat.busy ? (
            <Button onClick={chat.stop}>Ferma</Button>
          ) : (
            <Button type="submit" variant="gold" disabled={!text.trim() || (!id && !newChatVenue)}>
              Invia
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs text-t4">Il Copilot può sbagliare: controlla i turni prima di decidere.</p>
      </form>
    </div>
  );
}

function MessageRow({ message, activity }: { message: ChatMessage; activity: string | null }) {
  const mine = message.role === "user";
  const waiting = message.status === "streaming" && !message.content;
  return (
    <li className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-3 text-sm",
          mine ? "bg-gold/12 text-t1" : "border border-border-2 bg-bg-card text-t1",
        )}
      >
        {message.content ? <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p> : null}
        {message.status === "streaming" ? (
          // Una riga sola che cambia: lo screen reader la legge senza rileggere tutto.
          <p aria-live="polite" className={cn("text-xs text-t3", message.content && "mt-2")}>
            {activity ? `${activity}…` : waiting ? "Ci penso…" : null}
          </p>
        ) : null}
        {message.error ? (
          <p role="status" className={cn("text-xs text-error", message.content && "mt-2")}>
            {message.error}
          </p>
        ) : null}
      </div>
    </li>
  );
}
