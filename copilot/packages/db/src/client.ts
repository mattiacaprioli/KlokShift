import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SupabaseConfig {
  url: string; // es. https://rmlobxjlqlpixkvrzmfg.supabase.co
  publishableKey: string; // la chiave pubblica del progetto, la stessa dell'app
  fetch?: typeof fetch; // solo per i test: un fetch finto che non va in rete
}

export function createUserClient(
  config: SupabaseConfig,
  token: string,
): SupabaseClient {
  return createClient(config.url, config.publishableKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      ...(config.fetch ? { fetch: config.fetch } : {}),
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
