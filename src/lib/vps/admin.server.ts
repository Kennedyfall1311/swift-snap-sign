import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { database, iso } from './db.server';
import { deletePrivate, privateUrl, savePrivate, type Bucket } from './files.server';
import { randomToken, sha256Hex } from '../crypto.server';
import { requireAdmin } from './auth.server';

let cachedKey: Buffer | undefined;
function cipherKey() {
  if (cachedKey) return cachedKey;
  const value = process.env['TOKEN_ENCRYPTION_KEY'];
  if (!value || !/^[a-f0-9]{64}$/.test(value)) throw new Error('TOKEN_ENCRYPTION_KEY precisa ter 64 caracteres hexadecimais');
  cachedKey = Buffer.from(value, 'hex');
  return cachedKey;
}
function encrypt(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}
function decrypt(ciphertext: string) {
  const [iv, tag, bytes] = ciphertext.split(':');
  if (!iv || !tag || !bytes) throw new Error('Token inválido');
  const decipher = createDecipheriv('aes-256-gcm', cipherKey(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return decipher.update(Buffer.from(bytes, 'hex'), undefined, 'utf8') + decipher.final('utf8');
}
type JsonRow = Record<string, unknown>;

export async function listClients() {
  const admin = await requireAdmin();
  const { rows } = await database().query(`SELECT c.*,coalesce((SELECT json_agg(s ORDER BY s.created_at DESC) FROM
    (SELECT sig.*,coalesce((SELECT json_agg(d ORDER BY d.created_at,d.id) FROM signature_documents d WHERE d.signature_id=sig.id),'[]'::json) AS signature_documents
    FROM signatures sig WHERE sig.client_id=c.id) s),'[]'::json) AS signatures FROM clients c WHERE c.company_id=$1 ORDER BY c.created_at DESC`, [admin.company_id]);
  return rows.map((client: JsonRow) => {
    const signatures = Array.isArray(client['signatures']) ? client['signatures'] as JsonRow[] : [];
    return {
      ...client,
      created_at: iso(client['created_at'] as Date),
      updated_at: iso(client['updated_at'] as Date),
      signed_at: iso(client['signed_at'] as Date | null),
      signatures: signatures.map((signature) => {
        const documents = Array.isArray(signature['signature_documents']) ? signature['signature_documents'] as JsonRow[] : [];
        // The stored hash and ciphertext stay on the server: the panel only needs the link token itself.
        const { token_ciphertext: ciphertext, token_hash: _hash, ...rest } = signature;
        return {
          ...rest,
          token: decrypt(ciphertext as string),
          created_at: iso(signature['created_at'] as Date),
          expires_at: iso(signature['expires_at'] as Date | null),
          signed_at: iso(signature['signed_at'] as Date | null),
          signature_documents: documents.map((document) => ({ ...document, created_at: iso(document['created_at'] as Date) })),
        };
      }),
    };
  });
}
/** Cheap fingerprint of the admin lists; the panel reloads them only when it changes. */
export async function clientsVersion() {
  const admin = await requireAdmin();
  const { rows } = await database().query(`SELECT c.total AS clients, c.changed, s.total AS signatures, s.signed, s.cancelled FROM
    (SELECT count(*)::int AS total, max(updated_at) AS changed FROM clients WHERE company_id=$1) c,
    (SELECT count(*)::int AS total, count(*) FILTER (WHERE status='ASSINADO')::int AS signed, count(*) FILTER (WHERE status='CANCELADO')::int AS cancelled FROM signatures WHERE company_id=$1) s`, [admin.company_id]);
  const row = rows[0] as { clients: number; changed: Date | null; signatures: number; signed: number; cancelled: number };
  return { version: [row.clients, iso(row.changed) ?? '', row.signatures, row.signed, row.cancelled].join('|'), signed: row.signed };
}
export async function getSettings() {
  const admin = await requireAdmin();
  const { rows } = await database().query('SELECT * FROM app_settings WHERE company_id=$1', [admin.company_id]);
  if (!rows[0]) throw new Error('Configurações não encontradas');
  return { ...rows[0], updated_at: iso(rows[0].updated_at) };
}
export async function saveClient(payload: Record<string, string | null>, id?: string) {
  const admin = await requireAdmin();
  const fields = ['codigo','tipo_pessoa','name','cpf','phone','rg','orgao_expedidor','apelido','endereco','complemento','bairro','cidade','uf','pais','cep','notes'];
  const values = fields.map(f => payload[f] ?? null);
  const { rows } = await (id ? database().query(`UPDATE clients SET ${fields.map((f,i) => `${f}=$${i+1}`).join(',')} WHERE id=$17 AND company_id=$18 RETURNING *`, [...values, id, admin.company_id])
    : database().query(`INSERT INTO clients(${fields.join(',')},created_by,company_id) VALUES(${fields.map((_,i) => `$${i+1}`).join(',')},$17,$18) RETURNING *`, [...values, admin.id, admin.company_id])).catch((error: { code?: string }) => {
    if (error.code === '23505') throw new Error('Já existe um cliente com este código');
    throw error;
  });
  if (!rows[0]) throw new Error('Cliente não encontrado');
  await database().query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,company_id) VALUES($1,$2,$3,$4,$5)', [id ? 'client.updated' : 'client.created','client',rows[0].id,admin.id,admin.company_id]);
  return { ...rows[0], created_at: iso(rows[0].created_at), updated_at: iso(rows[0].updated_at), signed_at: iso(rows[0].signed_at) };
}
export async function saveSettings(data: { company_name: string; company_cnpj: string | null; logo_data: string | null; whatsapp_message: string; client_intro_text: string; link_expiry_days: number; privacy_text: string }) {
  const admin = await requireAdmin();
  await database().query(`UPDATE app_settings SET company_name=$1,logo_data=$2,whatsapp_message=$3,client_intro_text=$4,link_expiry_days=$5,privacy_text=$6,company_cnpj=$8 WHERE company_id=$7`, [data.company_name,data.logo_data,data.whatsapp_message,data.client_intro_text,data.link_expiry_days,data.privacy_text,admin.company_id,data.company_cnpj]);
}
export async function createLink(input: { clientId: string; title?: string; description?: string; requirePhoto?: boolean; documents?: {name: string;type: string;data: string}[] }, ip: string, ua: string) {
  const admin = await requireAdmin();
  const token = randomToken(32), hash = await sha256Hex(token), ciphertext = encrypt(token);
  const connection = await database().connect();
  const saved: string[] = [];
  try {
    await connection.query('BEGIN');
    const { rows: clients } = await connection.query('SELECT id FROM clients WHERE id=$1 AND company_id=$2', [input.clientId, admin.company_id]);
    if (!clients[0]) throw new Error('Cliente não encontrado');
    const { rows: settings } = await connection.query('SELECT link_expiry_days FROM app_settings WHERE company_id=$1', [admin.company_id]);
    const days = settings[0]?.link_expiry_days ?? 0;
    const expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    const { rows } = await connection.query(`INSERT INTO signatures(client_id,token_hash,token_ciphertext,title,description,require_photo,expires_at,company_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [input.clientId,hash,ciphertext,input.title ?? 'Confirmação de assinatura',input.description || null,input.requirePhoto ?? true,expiresAt,admin.company_id]);
    await connection.query("UPDATE clients SET status='PENDENTE' WHERE id=$1 AND company_id=$2", [input.clientId, admin.company_id]);
    for (const [index, doc] of (input.documents ?? []).entries()) {
      const match = doc.data.match(/^data:(application\/pdf|image\/jpeg|image\/png);base64,(.+)$/);
      if (!match?.[2] || match[1] !== doc.type) throw new Error(`Arquivo inválido: ${doc.name}`);
      const bytes = Buffer.from(match[2], 'base64');
      const valid = doc.type === 'application/pdf' ? bytes.subarray(0,5).toString() === '%PDF-' : doc.type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      if (!valid || bytes.length < 1 || bytes.length > 10 * 1024 * 1024) throw new Error(`Conteúdo inválido: ${doc.name}`);
      const path = `${rows[0].id}/${index}-${doc.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100)}`;
      await savePrivate('documents', path, bytes); saved.push(path);
      await connection.query('INSERT INTO signature_documents(signature_id,file_name,storage_path,content_type,file_size) VALUES($1,$2,$3,$4,$5)', [rows[0].id,doc.name,path,doc.type,bytes.length]);
    }
    await connection.query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,ip_address,user_agent,details,company_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', ['link.generated','signature',rows[0].id,admin.id,ip,ua,JSON.stringify({ client_id: input.clientId }),admin.company_id]);
    await connection.query('COMMIT');
    return { token, signatureId: rows[0].id as string, expiresAt };
  } catch (error) { await connection.query('ROLLBACK').catch(() => {}); await Promise.all(saved.map(path => deletePrivate('documents',path).catch(() => {}))); throw error; }
  finally { connection.release(); }
}
/** Deletes a signature that was not signed yet, with its documents; a signed one is never deleted. */
export async function deleteUnsignedSignature(id: string, ip: string, ua: string) {
  const admin = await requireAdmin();
  const connection = await database().connect();
  let paths: string[] = [];
  try {
    await connection.query('BEGIN');
    const { rows } = await connection.query('SELECT id,client_id,status,title FROM signatures WHERE id=$1 AND company_id=$2 FOR UPDATE', [id, admin.company_id]);
    const sig = rows[0];
    if (!sig) throw new Error('Assinatura não encontrada');
    if (sig.status === 'ASSINADO') throw new Error('Assinaturas já assinadas não podem ser excluídas');
    const docs = await connection.query('SELECT storage_path FROM signature_documents WHERE signature_id=$1', [id]);
    paths = docs.rows.map((row: { storage_path: string }) => row.storage_path);
    await connection.query('DELETE FROM signature_documents WHERE signature_id=$1', [id]);
    await connection.query("DELETE FROM signatures WHERE id=$1 AND company_id=$2 AND status<>'ASSINADO'", [id, admin.company_id]);
    await connection.query(`UPDATE clients SET status='ASSINADO' WHERE id=$1 AND company_id=$2
      AND NOT EXISTS (SELECT 1 FROM signatures WHERE client_id=$1 AND status='PENDENTE')
      AND EXISTS (SELECT 1 FROM signatures WHERE client_id=$1 AND status='ASSINADO')`, [sig.client_id, admin.company_id]);
    await connection.query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,ip_address,user_agent,details,company_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', ['signature.deleted','signature',id,admin.id,ip,ua,JSON.stringify({ client_id: sig.client_id, title: sig.title, status: sig.status }),admin.company_id]);
    await connection.query('COMMIT');
  } catch (error) { await connection.query('ROLLBACK'); throw error; } finally { connection.release(); }
  await Promise.all(paths.map((path) => deletePrivate('documents', path).catch(() => undefined)));
  return { ok: true };
}
export async function importClientRows(rows: Record<string, string | null>[]) {
  const admin = await requireAdmin();
  const fields = ['codigo','tipo_pessoa','cpf','name','phone','rg','orgao_expedidor','apelido','endereco','complemento','bairro','cidade','uf','pais','cep','notes'];
  const connection = await database().connect();
  try {
    await connection.query('BEGIN');
    for (const row of rows) await connection.query(`INSERT INTO clients(${fields.join(',')},created_by,company_id) VALUES(${fields.map((_,i) => `$${i+1}`).join(',')},$17,$18) ON CONFLICT(company_id,codigo) DO UPDATE SET ${fields.filter(f => f !== 'codigo').map(f => `${f}=EXCLUDED.${f}`).join(',')}`, [...fields.map(f => row[f] ?? null),admin.id,admin.company_id]);
    await connection.query('COMMIT'); return { imported: rows.length };
  } catch (error) { await connection.query('ROLLBACK'); throw error; } finally { connection.release(); }
}
/** True only when the stored file belongs to the given company. */
export async function fileContentType(bucket: Bucket, path: string, companyId: string): Promise<string | null> {
  const query = bucket === 'documents'
    ? `SELECT d.content_type FROM signature_documents d JOIN signatures s ON s.id=d.signature_id WHERE d.storage_path=$1 AND s.company_id=$2`
    : bucket === 'photos'
      ? `SELECT 'image/jpeg' AS content_type FROM signatures WHERE photo_path=$1 AND company_id=$2 UNION SELECT 'image/jpeg' FROM clients WHERE photo_path=$1 AND company_id=$2`
      : `SELECT 'image/png' AS content_type FROM signatures WHERE signature_path=$1 AND company_id=$2`;
  const { rows } = await database().query(query, [path, companyId]);
  return (rows[0]?.content_type as string | undefined) ?? null;
}
export async function fileLink(bucket: Bucket, path: string) {
  const admin = await requireAdmin();
  if (!(await fileContentType(bucket, path, admin.company_id))) throw new Error('Arquivo indisponível');
  return { url: privateUrl(bucket,path,`admin:${admin.id}`) };
}
