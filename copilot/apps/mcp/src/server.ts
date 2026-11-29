import type { VerifiedUser } from "@copilot/db";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";

export function buildServer(
  _user: VerifiedUser,
  _supabase: SupabaseClient,
): McpServer {
  const server = new McpServer({ name: "klokshift", version: "0.1.0" });
  return server;
}
