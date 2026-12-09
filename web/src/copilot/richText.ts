// Il poco markdown che scrive il modello (elenchi, grassetto, titoletti) diventa
// struttura, non HTML: niente dangerouslySetInnerHTML, quindi niente da iniettare.
// Provato in tests/unit/copilotRichText.

export type Inline = { text: string; bold: boolean };
export type Line = Inline[];
export type Block =
  | { type: "paragraph"; lines: Line[] }
  | { type: "list"; ordered: boolean; items: Line[]; start?: number };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

/** "**Posti coperti**: 5" → grassetto solo dove l'asterisco si chiude. */
export function parseInline(text: string): Line {
  // Il `codice` del markdown qui è solo testo: i backtick non servono al manager.
  const parts = text.replaceAll("`", "").split("**");
  // Un numero pari di pezzi vuol dire un ** senza chiusura: l'ultimo resta testo.
  const closed = parts.length % 2 === 1 ? parts.length : parts.length - 1;
  const out: Line = [];
  parts.forEach((part, i) => {
    const bold = i % 2 === 1 && i < closed;
    const value = i % 2 === 1 && !bold ? `**${part}` : part;
    if (!value) return;
    const last = out.at(-1);
    if (last && last.bold === bold) last.text += value;
    else out.push({ text: value, bold });
  });
  return out;
}

export function parseRichText(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const last = blocks.at(-1);
    if (!line.trim()) {
      blocks.push({ type: "paragraph", lines: [] }); // la riga vuota chiude il blocco
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      const item = parseInline(bullet ? bullet[1]! : numbered![2]!);
      if (last?.type === "list" && last.ordered === ordered) last.items.push(item);
      // Un elenco numerato interrotto (es. da sotto-punti) riparte dal suo numero, non da 1.
      else blocks.push({ type: "list", ordered, items: [item], ...(numbered ? { start: Number(numbered[1]) } : {}) });
      continue;
    }
    const heading = HEADING.exec(line);
    const inline = heading ? [{ text: heading[1]!.replaceAll("**", ""), bold: true }] : parseInline(line);
    if (last?.type === "paragraph") last.lines.push(inline);
    else blocks.push({ type: "paragraph", lines: [inline] });
  }
  return blocks.filter((b) => (b.type === "paragraph" ? b.lines.length > 0 : b.items.length > 0));
}
