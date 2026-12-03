import { createClient } from "@supabase/supabase-js";
import type { Database } from "@localgpt/db";

// Service-role client, server-only. LocalGPT reads the RAG tables and the
// merchant directory and writes pending bookings; none of that is scoped to a
// signed-in user, so there is no per-user client in this repo.
export function supabaseService() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}
