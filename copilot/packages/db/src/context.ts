import type { SupabaseClient } from "@supabase/supabase-js";

export type Perm = "shifts" | "staff" | "hours" | "documents" | "venue";

export interface ManagedVenue {
  id: string;
  name: string;
  city: string | null;
  workspaceId: string;
}

interface ContextVenue {
  id: string;
  name: string;
  city: string | null;
  closed_at: string | null;
  perms: string[];
}
interface Membership {
  workspace_id: string;
  authority: "owner" | "collaborator" | "none";
  status: "invited" | "active" | "left";
  venues: ContextVenue[];
}

export async function getManagedVenues(
  supabase: SupabaseClient,
  perm: Perm,
): Promise<ManagedVenue[]> {
  const { data, error } = await supabase.rpc("get_my_context");
  if (error) throw new Error(error.message);
  const memberships =
    (data as { memberships?: Membership[] } | null)?.memberships ?? [];

  return memberships
    .filter((m) => m.status === "active" && m.authority !== "none")
    .flatMap((m) =>
      m.venues
        .filter((v) => v.closed_at === null && v.perms.includes(perm))
        .map((v) => ({
          id: v.id,
          name: v.name,
          city: v.city,
          workspaceId: m.workspace_id,
        })),
    );
}
