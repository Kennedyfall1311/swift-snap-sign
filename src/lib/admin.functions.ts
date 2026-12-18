import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireAdminBackend } from "./vps/admin-auth";
import { isValidDocument } from "./format";
import { documentsWithinLimit } from "./signature-rules";

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (!data) throw new Error("Acesso negado");
}

/**
 * Files are handed out with a privileged link, so first confirm — as the caller, under the
 * database's company rules — that a record of the caller's own company points at this file.
 */
async function ownsFile(supabase: any, bucket: "photos" | "documents" | "signature-marks", path: string): Promise<boolean> {
  if (bucket === "documents") {
    const { data } = await supabase.from("signature_documents").select("id").eq("storage_path", path).limit(1);
    return !!data?.length;
  }
  if (bucket === "signature-marks") {
    const { data } = await supabase.from("signatures").select("id").eq("signature_path", path).limit(1);
    return !!data?.length;
  }
  const [signatures, clients] = await Promise.all([
    supabase.from("signatures").select("id").eq("photo_path", path).limit(1),
    supabase.from("clients").select("id").eq("photo_path", path).limit(1),
  ]);
  return !!signatures.data?.length || !!clients.data?.length;
}

function reqMeta() {
  const h = getRequest().headers;
  return {
    ip: h.get("cf-connecting-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
    ua: (h.get("user-agent") || "").slice(0, 500),
  };
}

function hasExpectedFileSignature(bytes: Buffer, type: "application/pdf" | "image/jpeg" | "image/png") {
  if (type === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

/** Creates an independent signature request for a client. Returns its unique token. */
export const generateSignLink = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) =>
    z.object({ clientId: z.string().uuid(), title: z.string().trim().min(3).max(160).optional(), description: z.string().trim().max(1000).optional(), requirePhoto: z.boolean().optional(), documents: z.array(z.object({ name: z.string().min(1).max(180), type: z.enum(["application/pdf", "image/jpeg", "image/png"]), data: z.string().max(14_000_000) })).max(10).refine((docs) => documentsWithinLimit(docs.map((doc) => doc.data)), "Os documentos somam mais de 20 MB").optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    if (process.env['DATABASE_URL']) {
      const { createLink } = await import('./vps/admin.server');
      return createLink({
        clientId: data.clientId,
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.requirePhoto !== undefined ? { requirePhoto: data.requirePhoto } : {}),
        ...(data.documents !== undefined ? { documents: data.documents } : {}),
      }, reqMeta().ip ?? '', reqMeta().ua);
    }
    await assertAdmin(context);
    const { supabase, userId } = context;
    const { randomToken, sha256Hex } = await import("./crypto.server");

    const { data: settings } = await supabase
      .from("app_settings")
      .select("link_expiry_days")
      .limit(1)
      .maybeSingle();
    const days = settings?.link_expiry_days ?? 0;
    const expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;

    const token = randomToken(32);
    const tokenHash = await sha256Hex(token);
    const { data: created, error } = await supabase
      .from("signatures")
      .insert({ client_id: data.clientId, token, token_hash: tokenHash, expires_at: expiresAt, title: data.title ?? "Confirmação de assinatura", description: data.description || null, require_photo: data.requirePhoto ?? true })
      .select("id")
      .single();
    if (error || !created) throw new Error("Não foi possível gerar o link");

    if (data.documents?.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const rows = [];
      const uploaded: string[] = [];
      // A request never stays half-created: if a document fails, the request and the files already saved are removed.
      try {
      for (const [index, doc] of data.documents.entries()) {
        const match = doc.data.match(/^data:(application\/pdf|image\/jpeg|image\/png);base64,(.+)$/);
        if (!match?.[2]) throw new Error(`Arquivo inválido: ${doc.name}`);
        const bytes = Buffer.from(match[2], "base64");
        if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error(`Arquivo fora do limite: ${doc.name}`);
        if (!hasExpectedFileSignature(bytes, doc.type)) throw new Error(`Conteúdo inválido: ${doc.name}`);
        const safeName = doc.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
        const path = `${created.id}/${index}-${safeName}`;
        const { error: uploadError } = await supabaseAdmin.storage.from("documents").upload(path, bytes, { contentType: doc.type, upsert: false });
        if (uploadError) throw new Error(`Não foi possível anexar ${doc.name}`);
        uploaded.push(path);
        rows.push({ signature_id: created.id, file_name: doc.name, storage_path: path, content_type: doc.type, file_size: bytes.length });
      }
      const { error: docsError } = await supabase.from("signature_documents").insert(rows);
      if (docsError) throw new Error("Não foi possível registrar os documentos");
      } catch (failure) {
        if (uploaded.length) await supabaseAdmin.storage.from("documents").remove(uploaded);
        await supabase.from("signatures").delete().eq("id", created.id).eq("status", "PENDENTE");
        throw failure;
      }
    }

    await supabase.from("clients").update({ status: "PENDENTE" }).eq("id", data.clientId);

    const meta = reqMeta();
    await supabase.from("audit_logs").insert({
      action: "link.generated",
      entity: "signature",
      entity_id: created.id,
      actor_id: userId,
      ip_address: meta.ip,
      user_agent: meta.ua,
      details: { client_id: data.clientId },
    });

    return { token, signatureId: created.id, expiresAt };
  });

/** Deletes a signature request that was not signed yet, with its attached documents. Signed ones are never deleted. */
export const deleteSignature = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) => z.object({ signatureId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const meta = reqMeta();
    if (process.env['DATABASE_URL']) return (await import('./vps/admin.server')).deleteUnsignedSignature(data.signatureId, meta.ip ?? '', meta.ua);
    await assertAdmin(context);
    const { supabase, userId } = context;
    // Read as the caller: the database only returns signatures of the caller's own company.
    const { data: sig } = await supabase.from("signatures").select("id, client_id, status, title, signature_documents(storage_path)").eq("id", data.signatureId).maybeSingle();
    if (!sig) throw new Error("Assinatura não encontrada");
    if (sig.status === "ASSINADO") throw new Error("Assinaturas já assinadas não podem ser excluídas");
    const { data: deleted, error } = await supabase.from("signatures").delete().eq("id", sig.id).neq("status", "ASSINADO").select("id");
    if (error || !deleted?.length) throw new Error("Não foi possível excluir a assinatura");

    const paths = ((sig.signature_documents ?? []) as { storage_path: string }[]).map((doc) => doc.storage_path).filter((path) => path.startsWith(`${sig.id}/`) && !path.includes(".."));
    if (paths.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.storage.from("documents").remove(paths);
    }

    const { data: rest } = await supabase.from("signatures").select("status").eq("client_id", sig.client_id).in("status", ["PENDENTE", "ASSINADO"]);
    const statuses = (rest ?? []).map((row: { status: string }) => row.status);
    if (!statuses.includes("PENDENTE") && statuses.includes("ASSINADO")) await supabase.from("clients").update({ status: "ASSINADO" }).eq("id", sig.client_id);

    await supabase.from("audit_logs").insert({ action: "signature.deleted", entity: "signature", entity_id: sig.id, actor_id: userId, ip_address: meta.ip, user_agent: meta.ua, details: { client_id: sig.client_id, title: sig.title, status: sig.status } });
    return { ok: true };
  });

export const importClients = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) => z.object({ rows: z.array(z.object({ codigo: z.string().trim().min(1).max(40), tipo_pessoa: z.enum(["PF", "PJ"]), cpf: z.string().min(11).max(14), name: z.string().trim().min(3).max(120), phone: z.string().max(15), rg: z.string().max(30).nullable(), orgao_expedidor: z.string().max(30).nullable(), apelido: z.string().max(120).nullable(), endereco: z.string().max(180).nullable(), complemento: z.string().max(100).nullable(), bairro: z.string().max(100).nullable(), cidade: z.string().max(100).nullable(), uf: z.string().max(2).nullable(), pais: z.string().max(60), cep: z.string().max(8).nullable(), notes: z.string().max(500).nullable() }).refine((row) => isValidDocument(row.cpf, row.tipo_pessoa), { path: ["cpf"], message: "CPF/CNPJ inválido" })).min(1).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    if (process.env['DATABASE_URL']) return (await import('./vps/admin.server')).importClientRows(data.rows);
    await assertAdmin(context);
    const rows = data.rows.map((row) => ({ ...row, created_by: context.userId }));
    const { error } = await context.supabase.from("clients").upsert(rows, { onConflict: "company_id,codigo" });
    if (error) throw new Error("Não foi possível importar os clientes");
    return { imported: rows.length };
  });

/** Returns a short-lived private URL for a captured photo. Admin only. */
export const getPhotoUrl = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) => z.object({ path: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    if (process.env['DATABASE_URL']) return (await import('./vps/admin.server')).fileLink('photos', data.path);
    await assertAdmin(context);
    if (data.path.includes("..")) throw new Error("Caminho inválido");
    if (!(await ownsFile(context.supabase, "photos", data.path))) throw new Error("Foto indisponível");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("photos")
      .createSignedUrl(data.path, 60 * 10);
    if (error || !signed) throw new Error("Foto indisponível");
    return { url: signed.signedUrl };
  });

export const getPrivateFileUrl = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) => z.object({ bucket: z.enum(["photos", "documents", "signature-marks"]), path: z.string().min(1).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    if (process.env['DATABASE_URL']) return (await import('./vps/admin.server')).fileLink(data.bucket, data.path);
    await assertAdmin(context);
    if (data.path.includes("..")) throw new Error("Caminho inválido");
    if (!(await ownsFile(context.supabase, data.bucket, data.path))) throw new Error("Arquivo indisponível");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage.from(data.bucket).createSignedUrl(data.path, 60 * 10);
    if (error || !signed) throw new Error("Arquivo indisponível");
    return { url: signed.signedUrl };
  });

export const logAudit = createServerFn({ method: "POST" })
  .middleware([requireAdminBackend])
  .inputValidator((d: unknown) =>
    z
      .object({
        action: z.string().max(80),
        entity: z.string().max(40).optional(),
        entityId: z.string().uuid().optional(),
        details: z.record(z.any()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (process.env['DATABASE_URL']) {
      const { requireAdmin } = await import('./vps/auth.server');
      const { database } = await import('./vps/db.server');
      const admin = await requireAdmin();
      const meta = reqMeta();
      await database().query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,ip_address,user_agent,details,company_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [data.action,data.entity ?? null,data.entityId ?? null,admin.id,meta.ip,meta.ua,JSON.stringify(data.details ?? null),admin.company_id]);
      return { ok: true };
    }
    await assertAdmin(context);
    const meta = reqMeta();
    await context.supabase.from("audit_logs").insert({
      action: data.action,
      entity: data.entity ?? null,
      entity_id: data.entityId ?? null,
      actor_id: context.userId,
      ip_address: meta.ip,
      user_agent: meta.ua,
      details: data.details ?? null,
    });
    return { ok: true };
  });
