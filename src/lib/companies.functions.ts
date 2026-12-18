import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdminBackend } from "./vps/admin-auth";
import { isValidCNPJ } from "./format";
import { companyEditSchema } from "./company-edit";

export type LoginSummary = { id: string; name: string; email: string };
export type CompanySummary = { id: string; name: string; cnpj: string | null; createdAt: string; clients: number; signatures: number; logins: LoginSummary[] };
export type CompaniesOverview = { companies: CompanySummary[]; superadmins: LoginSummary[] };
export type CompanyResult = { ok: true } | { ok: false; error: string };

const password = z.string().min(12).max(72);
const login = {
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password,
};

/** Only a superadmin may see or manage companies and logins; checked as the caller, never with the privileged client. */
async function assertOwner(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.from("platform_owners").select("user_id").eq("user_id", ctx.userId).maybeSingle();
  if (!data) throw new Error("Acesso negado");
}

type ProfileRef = { name: string | null; email: string | null } | null;
export const updateCompany = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) => companyEditSchema.parse(d))
  .handler(async ({ data, context }): Promise<CompanyResult> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).updateCompanyLocal(data);
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: previous, error: readError } = await supabaseAdmin.from("app_settings")
      .select("id, company_name, company_cnpj").eq("company_id", data.companyId).maybeSingle();
    if (readError) throw new Error("Não foi possível carregar a empresa.");
    if (!previous) return { ok: false, error: "Empresa não encontrada." };
    const { error: settingsError } = await supabaseAdmin.from("app_settings").update({ company_name: data.companyName, company_cnpj: data.companyCnpj || null }).eq("id", previous.id);
    if (settingsError) throw new Error("Não foi possível salvar a empresa.");
    const { data: updated, error } = await supabaseAdmin.from("companies").update({ name: data.companyName }).eq("id", data.companyId).select("id").maybeSingle();
    if (error || !updated) {
      await supabaseAdmin.from("app_settings").update({ company_name: previous.company_name, company_cnpj: previous.company_cnpj }).eq("id", previous.id);
      throw new Error("Não foi possível salvar a empresa.");
    }
    await supabaseAdmin.from("audit_logs").insert({ action: "company.updated", entity: "company", entity_id: data.companyId, actor_id: context.userId, company_id: data.companyId });
    return { ok: true };
  });

const toLogin = (id: string, profile: ProfileRef): LoginSummary => ({ id, name: profile?.name ?? "", email: profile?.email ?? "" });

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requireAdminBackend])
  .handler(async ({ context }): Promise<CompaniesOverview> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).listCompaniesLocal();
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [companies, members, owners, settings] = await Promise.all([
      supabaseAdmin.from("companies").select("id, name, created_at").order("created_at"),
      supabaseAdmin.from("company_users").select("company_id, user_id, profiles(name, email)"),
      supabaseAdmin.from("platform_owners").select("user_id, profiles(name, email)"),
      supabaseAdmin.from("app_settings").select("company_id, company_cnpj"),
    ]);
    if (companies.error || members.error || owners.error || settings.error) throw new Error("Não foi possível carregar as empresas");
    const list = await Promise.all(
      companies.data.map(async (company) => {
        const [clients, signatures] = await Promise.all([
          supabaseAdmin.from("clients").select("id", { count: "exact", head: true }).eq("company_id", company.id),
          supabaseAdmin.from("signatures").select("id", { count: "exact", head: true }).eq("company_id", company.id),
        ]);
        return {
          id: company.id,
          name: company.name,
          cnpj: settings.data.find((row) => row.company_id === company.id)?.company_cnpj ?? null,
          createdAt: company.created_at,
          clients: clients.count ?? 0,
          signatures: signatures.count ?? 0,
          logins: members.data
            .filter((member) => member.company_id === company.id)
            .map((member) => toLogin(member.user_id, member.profiles as unknown as ProfileRef)),
        };
      }),
    );
    return { companies: list, superadmins: owners.data.map((owner) => toLogin(owner.user_id, owner.profiles as unknown as ProfileRef)) };
  });

/** Creates a company with its first login, adds a login to a company, or creates a superadmin that belongs to no company. */
export const saveCompanyLogin = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) =>
    z
      .union([
        z.object({ companyName: z.string().trim().min(2).max(160), companyCnpj: z.string().regex(/^\d{14}$/).optional(), ...login }),
        z.object({ companyId: z.string().uuid(), ...login }),
        z.object({ superadmin: z.literal(true), ...login }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CompanyResult> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).saveCompanyLogin(data);
    await assertOwner(context);
    if ("companyCnpj" in data && data.companyCnpj && !isValidCNPJ(data.companyCnpj)) return { ok: false, error: "CNPJ da empresa inválido." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let companyId: string | null = null;
    let createdCompany = false;
    if ("companyId" in data) {
      const { data: found } = await supabaseAdmin.from("companies").select("id").eq("id", data.companyId).maybeSingle();
      if (!found) return { ok: false, error: "Empresa não encontrada." };
      companyId = found.id;
    } else if ("companyName" in data) {
      const { data: company, error } = await supabaseAdmin.from("companies").insert({ name: data.companyName }).select("id").single();
      if (error || !company) throw new Error("Não foi possível criar a empresa");
      companyId = company.id;
      createdCompany = true;
      const { error: settingsError } = await supabaseAdmin.from("app_settings").insert({ company_id: company.id, company_name: data.companyName, company_cnpj: data.companyCnpj ?? null });
      if (settingsError) {
        await supabaseAdmin.from("companies").delete().eq("id", company.id);
        throw new Error("Não foi possível criar a empresa");
      }
    }
    // Undo a company created in this call when its login cannot be created, so no empty company is left behind.
    const undo = async () => {
      if (!createdCompany || !companyId) return;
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
    const { error: linkError } = companyId
      ? await supabaseAdmin.from("company_users").insert({ user_id: userId, company_id: companyId })
      : await supabaseAdmin.from("platform_owners").insert({ user_id: userId });
    const { error: roleError } = linkError ? { error: linkError } : await supabaseAdmin.from("user_roles").upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" });
    if (linkError || roleError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      await supabaseAdmin.from("profiles").delete().eq("id", userId);
      await undo();
      throw new Error("Não foi possível concluir o cadastro do login");
    }
    await supabaseAdmin.from("audit_logs").insert({
      action: !companyId ? "superadmin.created" : createdCompany ? "company.created" : "company.login_created",
      entity: companyId ? "company" : "user",
      entity_id: companyId ?? userId,
      actor_id: context.userId,
      company_id: companyId,
    });
    return { ok: true };
  });

/** Sets a new password for a login, or removes it. A superadmin cannot remove its own login. */
export const manageLogin = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) =>
    z
      .union([
        z.object({ userId: z.string().uuid(), action: z.literal("reset-password"), password }),
        z.object({ userId: z.string().uuid(), action: z.literal("remove") }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CompanyResult> => {
    if (process.env["DATABASE_URL"]) return (await import("./vps/companies.server")).manageLoginLocal(data);
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: member }, { data: owner }] = await Promise.all([
      supabaseAdmin.from("company_users").select("company_id").eq("user_id", data.userId).maybeSingle(),
      supabaseAdmin.from("platform_owners").select("user_id").eq("user_id", data.userId).maybeSingle(),
    ]);
    if (!member && !owner) return { ok: false, error: "Login não encontrado." };
    if (data.action === "remove") {
      if (data.userId === context.userId) return { ok: false, error: "Você não pode remover o seu próprio login." };
      const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
      if (error) return { ok: false, error: "Não foi possível remover o login." };
      await supabaseAdmin.from("user_roles").delete().eq("user_id", data.userId);
      await supabaseAdmin.from("profiles").delete().eq("id", data.userId);
    } else {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { password: data.password });
      if (error) return { ok: false, error: "Não foi possível redefinir a senha." };
    }
    await supabaseAdmin.from("audit_logs").insert({
      action: data.action === "remove" ? "login.removed" : "login.password_reset",
      entity: "user",
      entity_id: data.userId,
      actor_id: context.userId,
      company_id: member?.company_id ?? null,
    });
    return { ok: true };
  });
