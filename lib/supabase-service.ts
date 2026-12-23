import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/supabase";
import { noStoreFetch } from "@/lib/no-store-fetch";

/**
 * Cliente con la llave secreta: se salta RLS. SOLO para rutas de servidor que
 * ya verificaron quién está pidiendo los datos. Falla si la llave no está, en
 * vez de caer en silencio a la llave pública.
 */
export function serviceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY");
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false },
    global: { fetch: noStoreFetch },
  });
}
