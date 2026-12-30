import { createClient } from "@supabase/supabase-js";

let clientPromise;

export function getSupabaseClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const response = await fetch("/.netlify/functions/auth-config", { cache: "no-store" });
      const config = await response.json();
      if (!response.ok) {
        const error = new Error(config.error || "The account service is unavailable.");
        error.status = response.status;
        throw error;
      }
      if (typeof config.url !== "string" || typeof config.publishableKey !== "string") {
        throw new Error("The account service configuration is incomplete.");
      }
      return createClient(config.url, config.publishableKey, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true
        }
      });
    })().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}
