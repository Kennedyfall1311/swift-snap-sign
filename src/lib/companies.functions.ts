import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdminBackend } from "./vps/admin-auth";

export type CompanySummary = { id: string; name: string; createdAt: string; clients: number; signatures: number; logins: { name: string; email: string }[] };
export type CompanyResult = { ok: true } | { ok: false; error: string };

const login = {
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(12).max(72),
};

/** Only the platform owner may see or create companies; checked as the caller, never with the privileged client. */
async function assertOwner(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.from("platform_owners").select("user_id").eq("user_id", ctx.userId).maybeSingle();
  if (!data) throw new Error("Acesso negado");
}

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requireAdminBackend])
  .handler(async ({ context }): Promise<CompanySummary[]> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).listCompaniesLocal();
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [companies, members] = await Promise.all([
      supabaseAdmin.from("companies").select("id, name, created_at").order("created_at"),
      supabaseAdmin.from("company_users").select("company_id, profiles(name, email)"),
    ]);
    if (companies.error || members.error) throw new Error("Não foi possível carregar as empresas");
    return Promise.all(
      companies.data.map(async (company) => {
        const [clients, signatures] = await Promise.all([
          supabaseAdmin.from("clients").select("id", { count: "exact", head: true }).eq("company_id", company.id),
          supabaseAdmin.from("signatures").select("id", { count: "exact", head: true }).eq("company_id", company.id),
        ]);
        return {
          id: company.id,
          name: company.name,
          createdAt: company.created_at,
          clients: clients.count ?? 0,
          signatures: signatures.count ?? 0,
          logins: members.data
            .filter((member) => member.company_id === company.id)
            .map((member) => {
              const profile = member.profiles as unknown as { name: string | null; email: string | null } | null;
              return { name: profile?.name ?? "", email: profile?.email ?? "" };
            }),
        };
      }),
    );
  });

/** Creates a company with its first login, or adds a login to an existing company. */
export const saveCompanyLogin = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) =>
    z
      .union([
        z.object({ companyName: z.string().trim().min(2).max(160), ...login }),
        z.object({ companyId: z.string().uuid(), ...login }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CompanyResult> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).saveCompanyLogin(data);
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let companyId: string;
    let createdCompany = false;
    if ("companyId" in data) {
      const { data: found } = await supabaseAdmin.from("companies").select("id").eq("id", data.companyId).maybeSingle();
      if (!found) return { ok: false, error: "Empresa não encontrada." };
      companyId = found.id;
    } else {
      const { data: company, error } = await supabaseAdmin.from("companies").insert({ name: data.companyName }).select("id").single();
      if (error || !company) throw new Error("Não foi possível criar a empresa");
      companyId = company.id;
      createdCompany = true;
      const { error: settingsError } = await supabaseAdmin.from("app_settings").insert({ company_id: companyId, company_name: data.companyName });
      if (settingsError) {
        await supabaseAdmin.from("companies").delete().eq("id", companyId);
        throw new Error("Não foi possível criar a empresa");
      }
    }
    // Undo a company created in this call when its login cannot be created, so no empty company is left behind.
    const undo = async () => {
      if (!createdCompany) return;
      await supabaseAdmin.from("app_settings").delete().eq("company_id", companyId);
      await supabaseAdmin.from("companies").delete().eq("id", companyId);
    };

    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { name: data.name },
    });
    if (userError || !created.user) {
      await undo();
      return { ok: false, error: "Não foi possível criar o login. Verifique se o e-mail já está em uso." };
    }
    const userId = created.user.id;
    const { error: memberError } = await supabaseAdmin.from("company_users").insert({ user_id: userId, company_id: companyId });
    const { error: roleError } = memberError ? { error: memberError } : await supabaseAdmin.from("user_roles").upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" });
    if (memberError || roleError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      await undo();
      throw new Error("Não foi possível vincular o login à empresa");
    }
    await context.supabase.from("audit_logs").insert({ action: createdCompany ? "company.created" : "company.login_created", entity: "company", entity_id: companyId, actor_id: context.userId });
    return { ok: true };
  });
