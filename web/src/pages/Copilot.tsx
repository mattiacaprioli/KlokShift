import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import type { CopilotApi } from "../copilot/api";
import { ChatMessageRow } from "../copilot/ChatMessageRow";
import { ConversationList, conversationsKey } from "../copilot/ConversationList";
import { copilotApi } from "../copilot/client";
import { SUGGESTIONS } from "../copilot/suggestions";
import { copilotErrorMessage, useCopilotChat } from "../copilot/useCopilotChat";
import { NoVenues } from "../venues/NoVenues";
import { Button, ButtonLink, PageHeader, Placeholder, Select, Spinner } from "../ui/primitives";

const MAX_LENGTH = 2000;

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
  const queryClient = useQueryClient();
  // Lo storico a sinistra: si vede sempre su schermi larghi, con un pulsante sugli altri.
  const [showHistory, setShowHistory] = useState(false);

  // Finita una risposta, lo storico cambia (titolo nuovo, ordine): si ricarica.
  useEffect(() => {
    if (!chat.busy) void queryClient.invalidateQueries({ queryKey: conversationsKey });
  }, [chat.busy, queryClient]);

  function openConversation(next: string) {
    setShowHistory(false);
    if (next !== id) navigate(`/copilot/${next}`);
  }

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

  function openNew() {
    setShowHistory(false);
    navigate("/copilot");
  }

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
    <div className="mx-auto flex h-[calc(100dvh-4rem)] max-w-6xl gap-6">
      <aside
        aria-label="Conversazioni"
        className={cn(
          "w-72 shrink-0 flex-col overflow-hidden rounded-2xl border border-border-2 bg-bg-1 lg:flex",
          showHistory ? "flex" : "hidden",
        )}
      >
        <div className="flex items-center justify-between border-b border-border-2 px-4 py-3">
          <h2 className="text-sm font-semibold text-t1">Conversazioni</h2>
          <Button onClick={() => openNew()} disabled={chat.busy || !id}>
            Nuova
          </Button>
        </div>
        <ConversationList
          api={api}
          current={id}
          onOpen={openConversation}
          onDeleted={(deleted) => {
            if (deleted === id) openNew();
          }}
        />
      </aside>

      <div className="mx-auto flex min-w-0 max-w-3xl flex-1 flex-col">
        <PageHeader
          title="Copilot"
          subtitle={venueName ? `Sede ${venueName} · risponde solo con i dati di KlokShift` : "Risponde solo con i dati di KlokShift"}
          actions={
            <>
              <Button className="lg:hidden" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
                Conversazioni
              </Button>
              <ButtonLink to="/copilot/bozze">Bozze dei turni</ButtonLink>
              {id ? (
                <Button onClick={() => openNew()} disabled={chat.busy}>
                  Nuova conversazione
                </Button>
              ) : null}
            </>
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
                permessi e può preparare una bozza dei turni: non cambia niente finché non la approvi tu.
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
                <ChatMessageRow key={m.id} message={m} activity={m === last ? chat.activity : null} />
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
    </div>
  );
}
