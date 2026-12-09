import { describe, expect, it } from "vitest";
import { parseInline, parseRichText } from "../../web/src/copilot/richText";

describe("testo del Copilot", () => {
  it("il grassetto solo dove si chiude", () => {
    expect(parseInline("**Posti coperti**: 5")).toEqual([
      { text: "Posti coperti", bold: true },
      { text: ": 5", bold: false },
    ]);
    expect(parseInline("2 ** 3")).toEqual([{ text: "2 ** 3", bold: false }]);
  });

  it("paragrafi ed elenchi, come li scrive il modello", () => {
    const blocks = parseRichText(
      "La bozza è pronta. Ecco i dettagli:\n\n- **Posti coperti**: 5\n- **Posti scoperti**: 5\n\nLa bozza va approvata.",
    );
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "list", "paragraph"]);
    expect(blocks[1]).toMatchObject({ ordered: false, items: [[{ text: "Posti coperti", bold: true }, { text: ": 5" }], expect.anything()] });
  });

  it("elenchi numerati e titoletti", () => {
    const blocks = parseRichText("### Riepilogo\n1. Emma\n2) Luca");
    expect(blocks).toEqual([
      { type: "paragraph", lines: [[{ text: "Riepilogo", bold: true }]] },
      { type: "list", ordered: true, start: 1, items: [[{ text: "Emma", bold: false }], [{ text: "Luca", bold: false }]] },
    ]);
  });

  it("le righe di un paragrafo restano righe", () => {
    expect(parseRichText("Emma\nLuca")).toEqual([
      { type: "paragraph", lines: [[{ text: "Emma", bold: false }], [{ text: "Luca", bold: false }]] },
    ]);
  });

  it("un elenco numerato interrotto riparte dal suo numero; i backtick spariscono", () => {
    const blocks = parseRichText("1. **lun 14/12**\n- Ruolo: Sala\n2. **mar 15/12**\nID: `abc`");
    expect(blocks.map((b) => (b.type === "list" ? b.start : undefined))).toEqual([1, undefined, 2, undefined]);
    expect(parseInline("ID: `abc`")).toEqual([{ text: "ID: abc", bold: false }]);
  });
});
