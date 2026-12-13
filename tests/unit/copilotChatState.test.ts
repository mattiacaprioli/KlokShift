import { describe, expect, it } from "vitest";
import { CUT_LABEL, STOPPED_LABEL, chatReducer, initialChatState, type ChatAction } from "../../web/src/copilot/chatState";

const run = (...actions: ChatAction[]) => actions.reduce(chatReducer, initialChatState);
const send: ChatAction = { type: "send", text: "Chi lavora sabato?", userId: "u1", assistantId: "a1" };

describe("chatReducer", () => {
  it("una domanda aggiunge la domanda e una risposta in arrivo", () => {
    const state = run(send);
    expect(state.busy).toBe(true);
    expect(state.messages).toEqual([
      { id: "u1", role: "user", content: "Chi lavora sabato?", status: "complete" },
      { id: "a1", role: "assistant", content: "", status: "streaming" },
    ]);
  });

  it("mostra cosa fa il Copilot, poi il testo a pezzi, poi chiude", () => {
    let state = run(send, { type: "event", event: { type: "tool_start", tool: "klokshift_list_shifts", label: "Controllo i turni" } });
    expect(state.activity).toBe("Controllo i turni");

    state = [
      { type: "event", event: { type: "token", text: "Lavorano " } },
      { type: "event", event: { type: "token", text: "Emma e Luca." } },
      { type: "event", event: { type: "done" } },
      { type: "ended" },
    ].reduce((s, a) => chatReducer(s, a as ChatAction), state);

    expect(state).toMatchObject({ busy: false, activity: null });
    expect(state.messages.at(-1)).toMatchObject({ content: "Lavorano Emma e Luca.", status: "complete" });
  });

  it("un errore del server resta sulla risposta, con il suo messaggio", () => {
    const state = run(send, { type: "event", event: { type: "error", code: "mcp_unavailable", message: "Non riesco a leggere i dati." } }, { type: "event", event: { type: "done" } });
    expect(state.messages.at(-1)).toMatchObject({ status: "error", error: "Non riesco a leggere i dati." });
    expect(state.busy).toBe(false);
  });

  it("stream finito senza done: risposta interrotta", () => {
    const state = run(send, { type: "event", event: { type: "token", text: "Lavor" } }, { type: "ended" });
    expect(state.messages.at(-1)).toMatchObject({ content: "Lavor", status: "error", error: CUT_LABEL });
  });

  it("lo stop dell'utente tiene il testo arrivato", () => {
    const state = run(send, { type: "event", event: { type: "token", text: "Lavor" } }, { type: "stopped" });
    expect(state.messages.at(-1)).toMatchObject({ content: "Lavor", status: "aborted", error: STOPPED_LABEL });
  });

  it("lo storico caricato mostra le risposte interrotte con il motivo", () => {
    const state = chatReducer(initialChatState, {
      type: "loaded",
      venueId: "v-1",
      messages: [
        { id: "m1", role: "user", content: "Chi lavora?", status: "complete", createdAt: "t" },
        { id: "m2", role: "assistant", content: "Lavor", status: "aborted", createdAt: "t" },
      ],
    });
    expect(state.messages.at(-1)).toMatchObject({ status: "aborted", error: STOPPED_LABEL });
    expect(state.venueId).toBe("v-1");
  });

  it("lo storico caricato rimette il riquadro della bozza sulla risposta che l'ha creata", () => {
    const state = chatReducer(initialChatState, {
      type: "loaded",
      venueId: "v-1",
      messages: [
        { id: "m1", role: "user", content: "Prepara la settimana", status: "complete", createdAt: "t" },
        { id: "m2", role: "assistant", content: "Fatto.", status: "complete", createdAt: "t", proposal: { id: "p-1", summary: "3 posti coperti" } },
        { id: "m3", role: "assistant", content: "Altro.", status: "complete", createdAt: "t", proposal: null },
      ],
    });
    expect(state.messages[1]?.proposal).toEqual({ id: "p-1", summary: "3 posti coperti" });
    expect(state.messages[2]).not.toHaveProperty("proposal");
  });

  it("aprire una conversazione: caricamento, poi errore leggibile", () => {
    expect(run({ type: "opening" })).toMatchObject({ loading: true, messages: [] });
    const failed = run({ type: "opening" }, { type: "loadFailed", error: "not_found" });
    expect(failed).toMatchObject({ loading: false, loadError: "not_found" });
  });

  it("la chat nuova tiene la sede scelta mentre la risposta arriva", () => {
    const state = run(send, { type: "created", venueId: "v-2" }, { type: "event", event: { type: "token", text: "Ok" } });
    expect(state).toMatchObject({ venueId: "v-2", busy: true });
    expect(state.messages.at(-1)).toMatchObject({ content: "Ok", status: "streaming" });
  });

  it("la bozza dei turni resta attaccata alla risposta che l'ha preparata", () => {
    const state = run(
      send,
      { type: "event", event: { type: "proposal", proposalId: "p-1", summary: "12 posti coperti, 2 scoperti" } },
      { type: "event", event: { type: "token", text: "Ho preparato la bozza." } },
      { type: "event", event: { type: "done" } },
    );
    expect(state.messages.at(-1)).toMatchObject({
      content: "Ho preparato la bozza.",
      status: "complete",
      proposal: { id: "p-1", summary: "12 posti coperti, 2 scoperti" },
    });
  });
});
