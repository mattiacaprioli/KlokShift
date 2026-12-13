import { cn } from "@/lib/cn";
import { ButtonLink } from "../ui/primitives";
import type { ChatMessage } from "./chatState";
import { parseRichText, type Line } from "./richText";

// Un messaggio della chat del Copilot: lo usano la pagina e la finestra flottante.

export function ChatMessageRow({ message, activity }: { message: ChatMessage; activity: string | null }) {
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
        {message.content ? (
          mine ? (
            <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
          ) : (
            <RichText text={message.content} />
          )
        ) : null}
        {message.status === "streaming" ? (
          // Una riga sola che cambia: lo screen reader la legge senza rileggere tutto.
          <p aria-live="polite" className={cn("copilot-shimmer-text w-fit text-xs", message.content && "mt-2")}>
            {activity ? `${activity}…` : waiting ? "Ci penso…" : null}
          </p>
        ) : null}
        {message.proposal ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-gold/30 bg-gold/8 px-3 py-2">
            <p className="flex-1 text-xs text-t2">
              <span className="font-semibold text-t1">Bozza dei turni pronta</span> · {message.proposal.summary}
            </p>
            <ButtonLink to={`/copilot/bozze/${message.proposal.id}`} variant="gold" className="px-3 py-1.5 text-xs">
              Apri e decidi
            </ButtonLink>
          </div>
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

/** La risposta del Copilot con paragrafi, elenchi e grassetto: costruita in React, mai come HTML. */
function RichText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 leading-relaxed">
      {parseRichText(text).map((block, i) =>
        block.type === "list" ? (
          <ListBlock key={i} ordered={block.ordered} items={block.items} start={block.start} />
        ) : (
          <p key={i}>
            {block.lines.map((line, j) => (
              <span key={j}>
                {j > 0 ? <br /> : null}
                <InlineText line={line} />
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

function ListBlock({ ordered, items, start }: { ordered: boolean; items: Line[]; start?: number }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List start={start} className={cn("flex flex-col gap-1 pl-5", ordered ? "list-decimal" : "list-disc")}>
      {items.map((item, j) => (
        <li key={j}>
          <InlineText line={item} />
        </li>
      ))}
    </List>
  );
}

function InlineText({ line }: { line: Line }) {
  return (
    <>
      {line.map((part, i) =>
        part.bold ? (
          <strong key={i} className="font-semibold">
            {part.text}
          </strong>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}
