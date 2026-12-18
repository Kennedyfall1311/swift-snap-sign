import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const generic = { companyName: "Verifica", logoData: null as string | null, privacyText: "Os dados coletados são usados apenas para confirmar a identidade do titular e comprovar a assinatura." };

/**
 * Safe public subset of a company's settings (name, logo, privacy text).
 * The company is found through the signature link; without a valid link nothing company-specific is returned.
 */
export const getPublicSettings = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ token: z.string().regex(/^[a-f0-9]{64}$/).optional() }).parse(d ?? {}))
  .handler(async ({ data }) => {
    if (!data.token) return generic;
    if (process.env['DATABASE_URL']) {
      const { localPublicSettings } = await import('./vps/sign.server');
      const row = await localPublicSettings(data.token);
      return row ? { companyName: row.company_name, logoData: row.logo_data, privacyText: row.privacy_text } : generic;
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sha256Hex } = await import("./crypto.server");
    const { data: sig } = await supabaseAdmin.from("signatures").select("company_id").eq("token_hash", await sha256Hex(data.token)).maybeSingle();
    if (!sig) return generic;
    const { data: settings } = await supabaseAdmin
      .from("app_settings")
      .select("company_name, logo_data, privacy_text")
      .eq("company_id", sig.company_id)
      .maybeSingle();
    return settings ? { companyName: settings.company_name, logoData: settings.logo_data, privacyText: settings.privacy_text } : generic;
  });

/** Controls whether the one-time administrator registration is still available. */
export const getRegistrationAvailability = createServerFn({ method: "GET" }).handler(async () => {
  if (process.env['DATABASE_URL']) return { registrationOpen: false };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { count, error } = await supabaseAdmin
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin");
  if (error) return { registrationOpen: false };
  return { registrationOpen: (count ?? 0) === 0 };
});
