import { supabase } from "@/lib/supabase";
import { createCopilotApi, type CopilotApi } from "./api";

/**
 * L'indirizzo del servizio Copilot. Senza, il Copilot non c'è: nessuna voce nel
 * menu e la pagina lo dice. In produzione resta vuoto fino al rilascio su AWS.
 */
export const COPILOT_API_URL = process.env.EXPO_PUBLIC_COPILOT_API_URL?.trim() || null;

export const copilotApi: CopilotApi | null = COPILOT_API_URL
  ? createCopilotApi({
      baseUrl: COPILOT_API_URL,
      // getSession rinnova da solo un token scaduto (autoRefreshToken).
      getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    })
  : null;
