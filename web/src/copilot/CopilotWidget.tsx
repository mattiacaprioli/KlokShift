import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useOwnerVenues } from "@/features/venues/OwnerVenues";
import { cn } from "@/lib/cn";
import { SidebarIcon, type SidebarIconName } from "../ui/SidebarIcon";
import { Button, Select, Spinner } from "../ui/primitives";
import type { CopilotApi } from "./api";
import { ChatMessageRow } from "./ChatMessageRow";
import { copilotApi } from "./client";
import { conversationDateLabel, conversationTitle } from "./conversations";
import { SUGGESTIONS } from "./suggestions";
import { copilotErrorMessage, useCopilotChat } from "./useCopilotChat";

// Il Copilot a portata di mano su ogni pagina: un pulsante in basso a destra che
// apre una piccola chat, con lo storico delle conversazioni. La pagina /copilot
// resta per le conversazioni lunghe; lì la finestra si nasconde. Resta sempre
// montata (anche chiusa): una risposta in arrivo non si interrompe.

const MAX_LENGTH = 2000;
const conversationsKey = ["copilot", "conversations"] as const;

export function CopilotWidget() {
  const { venues } = useOwnerVenues();
  const { pathname } = useLocation();
  if (!copilotApi || venues.length === 0) return null;
  return <Widget api={copilotApi} hidden={pathname.startsWith("/copilot")} />;
}

function Widget({ api, hidden }: { api: CopilotApi; hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [conversationId, setConversationId] = useState<string>();
  const launcherRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    launcherRef.current?.focus();
  }, []);

  function openConversation(id: string | undefined) {
    setConversationId(id);
    setView("chat");
  }

  return (
    <div hidden={hidden} className="print:hidden">
      {/* Chiusa resta montata: una risposta in arrivo non si ferma chiudendo la finestra. */}
      <Panel
        api={api}
        open={open}
        view={view}
        conversationId={conversationId}
        onView={setView}
        onOpenConversation={openConversation}
        onClose={close}
      />
      <button
        ref={launcherRef}
        type="button"
        aria-label={open ? "Chiudi il Copilot" : "Apri il Copilot"}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="focus-gold fixed right-6 bottom-6 z-40 flex size-14 items-center justify-center rounded-full bg-gold-fill text-gold-ink shadow-lg transition hover:bg-gold-light active:bg-gold-dark"
      >
        <SidebarIcon name={open ? "close" : "copilot"} className="size-6" />
      </button>
    </div>
  );
}

type PanelProps = {
  api: CopilotApi;
  open: boolean;
  view: "chat" | "history";
  conversationId: string | undefined;
  onView(view: "chat" | "history"): void;
  onOpenConversation(id: string | undefined): void;
  onClose(): void;
};

function Panel({ api, open, view, conversationId, onView, onOpenConversation, onClose }: PanelProps) {
  const { venues } = useOwnerVenues();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const chat = useCopilotChat({ api, conversationId, onCreated: onOpenConversation });

  // Finita una risposta, lo storico cambia (titolo nuovo, ordine): si ricarica.
  useEffect(() => {
    if (!chat.busy) void queryClient.invalidateQueries({ queryKey: conversationsKey });
  }, [chat.busy, queryClient]);

  // Esc chiude, come ogni finestra.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const venueName = venues.find((v) => v.id === chat.venueId)?.name;

  return (
    <section
      role="dialog"
      aria-label="Copilot"
      // Un link nella finestra («Apri e decidi») porta a un'altra pagina: la finestra si chiude.
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest("a")) onClose();
      }}
      className={cn(
        "fixed right-6 bottom-24 z-40 h-[min(620px,calc(100dvh-8rem))] w-[400px] flex-col overflow-hidden rounded-2xl border border-border-2 bg-bg-1 shadow-2xl max-sm:inset-x-3 max-sm:w-auto",
        open ? "flex" : "hidden",
      )}
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-border-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-t1">{view === "history" ? "Conversazioni" : "Copilot"}</h2>
          {view === "chat" && venueName ? <p className="truncate text-xs text-t3">Sede {venueName}</p> : null}
        </div>
        <HeaderButton
          icon="history"
          label="Conversazioni"
          pressed={view === "history"}
          onClick={() => onView(view === "history" ? "chat" : "history")}
        />
        <HeaderButton
          icon="plus"
          label="Nuova conversazione"
          disabled={chat.busy}
          onClick={() => onOpenConversation(undefined)}
        />
        <HeaderButton
          icon="expand"
          label="Apri a pagina intera"
          disabled={chat.busy}
          onClick={() => {
            onClose();
            navigate(conversationId ? `/copilot/${conversationId}` : "/copilot");
          }}
        />
        <HeaderButton icon="close" label="Chiudi" onClick={onClose} />
      </header>

      {view === "history" ? (
        <History api={api} current={conversationId} onOpen={onOpenConversation} />
      ) : (
        <ChatBody chat={chat} isNew={!conversationId} open={open} />
      )}
    </section>
  );
}

function HeaderButton({
  icon,
  label,
  pressed,
  disabled,
  onClick,
}: {
  icon: SidebarIconName;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "focus-gold flex size-8 items-center justify-center rounded-lg text-t3 transition hover:bg-bg-3 hover:text-t1 disabled:opacity-40",
        pressed && "bg-bg-3 text-t1",
      )}
    >
      <SidebarIcon name={icon} className="size-4" />
    </button>
  );
}

function ChatBody({ chat, isNew, open }: { chat: ReturnType<typeof useCopilotChat>; isNew: boolean; open: boolean }) {
  const { venues } = useOwnerVenues();
  const [picked, setPicked] = useState("");
  const newChatVenue = picked || (venues.length === 1 ? venues[0]!.id : "");
  const empty = isNew && chat.messages.length === 0;
  const canAsk = !isNew || !!newChatVenue;

  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const last = chat.messages.at(-1);

  // Aprendo la finestra si scrive subito.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chat.messages.length, last?.content, chat.activity]);

  function ask(question: string) {
    if (!question.trim() || chat.busy || !canAsk) return;
    void chat.send(question, newChatVenue || undefined);
    setText("");
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    ask(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      ask(text);
    }
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {chat.loading ? (
          <Spinner label="Apro la conversazione…" />
        ) : chat.loadError ? (
          <p className="py-8 text-center text-sm text-t3">{copilotErrorMessage(chat.loadError)}</p>
        ) : empty ? (
          <div className="flex flex-col gap-4 pt-2">
            <p className="text-sm text-t2">
              Chiedi dei turni, del team, delle assenze e delle ore. Può anche preparare una bozza dei turni, che approvi
              tu.
            </p>
            {venues.length > 1 ? (
              <Select aria-label="Sede della conversazione" value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">Scegli la sede</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <ul className="flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <Button onClick={() => ask(s)} disabled={!newChatVenue} className="w-full justify-start text-left font-normal">
                    {s}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {chat.messages.map((m) => (
              <ChatMessageRow key={m.id} message={m} activity={m === last ? chat.activity : null} />
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="shrink-0 border-t border-border-2 p-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            aria-label="Domanda per il Copilot"
            value={text}
            maxLength={MAX_LENGTH}
            rows={1}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={canAsk ? "Scrivi una domanda…" : "Scegli prima la sede"}
            disabled={!!chat.loadError || !canAsk}
            className="focus-gold max-h-32 min-h-10 w-full resize-none rounded-xl border border-border-2 bg-bg-0 px-3 py-2 text-sm text-t1 placeholder:text-t4"
          />
          {chat.busy ? (
            <Button onClick={chat.stop}>Ferma</Button>
          ) : (
            <Button type="submit" variant="gold" disabled={!text.trim() || !canAsk}>
              Invia
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

function History({ api, current, onOpen }: { api: CopilotApi; current: string | undefined; onOpen(id: string): void }) {
  const { venues } = useOwnerVenues();
  const query = useQuery({ queryKey: conversationsKey, queryFn: () => api.listConversations() });
  const venueName = new Map(venues.map((v) => [v.id, v.name]));

  if (query.isPending) return <Spinner label="Carico le conversazioni…" />;
  if (query.isError) return <p className="p-6 text-center text-sm text-t3">{copilotErrorMessage(query.error)}</p>;
  if (query.data.length === 0) {
    return <p className="p-6 text-center text-sm text-t3">Ancora nessuna conversazione. Le trovi qui per 90 giorni.</p>;
  }

  return (
    <ul className="min-h-0 flex-1 divide-y divide-border-2 overflow-y-auto">
      {query.data.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onOpen(c.id)}
            aria-current={c.id === current ? "true" : undefined}
            className={cn(
              "focus-gold block w-full px-4 py-3 text-left transition hover:bg-bg-2",
              c.id === current && "bg-gold/8",
            )}
          >
            <span className="block truncate text-sm text-t1">{conversationTitle(c.title)}</span>
            <span className="block text-xs text-t3">
              {[venues.length > 1 ? venueName.get(c.venueId) : null, conversationDateLabel(c.lastMessageAt)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
