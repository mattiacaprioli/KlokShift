// Impostazioni del server MCP, lette dalle variabili d'ambiente (.env in sviluppo).
export interface McpConfig {
  port: number;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Variabile d'ambiente mancante: ${name}`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): McpConfig {
  return {
    port: Number(env.MCP_PORT ?? 3101),
    supabaseUrl: required(env, "SUPABASE_URL"),
    supabasePublishableKey: required(env, "SUPABASE_PUBLISHABLE_KEY"),
  };
}
