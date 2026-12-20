import { ConversationError, type Conversation, type ConversationStore, type StoredMessage } from "@copilot/db";

/** Uno storico in memoria per i test: si comporta come le RPC e la RLS. */
export function fakeConversationStore(owned: Conversation[] = []) {
  const conversations = new Map(owned.map((c) => [c.id, c]));
  const messages: (StoredMessage & { conversationId: string })[] = [];
  let seq = 0;

  const store: ConversationStore = {
    async create(venueId) {
      if (venueId === "00000000-0000-4000-8000-00000000dead") throw new ConversationError("not_allowed");
      const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
      conversations.set(id, { id, venueId, title: null, createdAt: "t", lastMessageAt: "t" });
      return id;
    },
    async list(limit) {
      return [...conversations.values()].reverse().slice(0, limit);
    },
    async get(id) {
      return conversations.get(id) ?? null;
    },
    async messages(id, limit) {
      return messages.filter((m) => m.conversationId === id).slice(-limit).map(({ conversationId: _c, ...m }) => m);
    },
    async addMessage(id, role, content, status = "complete", proposal, tools) {
      if (!conversations.has(id)) throw new ConversationError("not_allowed");
      const message = { id: `m${++seq}`, conversationId: id, role, content, status, createdAt: "t", proposal: proposal ?? null, tools: tools ?? [] };
      messages.push(message);
      return message.id;
    },
    async remove(id) {
      if (!conversations.delete(id)) throw new ConversationError("not_found");
    },
  };
  return { store, messages };
}
