import { database, iso } from './db.server';
import { hashPassword, requireOwner } from './auth.server';
import { isValidCNPJ } from '../format';
import type { CompaniesOverview, CompanyResult } from '../companies.functions';
import type { CompanyEdit } from '../company-edit';

export async function updateCompanyLocal(input: CompanyEdit): Promise<CompanyResult> {
  const owner = await requireOwner();
  const connection = await database().connect();
  try {
    await connection.query('BEGIN');
    const found = await connection.query('SELECT id FROM companies WHERE id=$1 FOR UPDATE', [input.companyId]);
    if (!found.rows[0]) { await connection.query('ROLLBACK'); return { ok: false, error: 'Empresa não encontrada.' }; }
    await connection.query('UPDATE companies SET name=$1 WHERE id=$2', [input.companyName, input.companyId]);
    const settings = await connection.query('UPDATE app_settings SET company_name=$1,company_cnpj=$2,updated_at=now() WHERE company_id=$3', [input.companyName, input.companyCnpj || null, input.companyId]);
    if (!settings.rowCount) throw new Error('Não foi possível salvar a empresa.');
    await connection.query("INSERT INTO audit_logs(action,entity,entity_id,actor_id,company_id) VALUES('company.updated','company',$1,$2,$1)", [input.companyId, owner.id]);
    await connection.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { connection.release(); }
}

export async function listCompaniesLocal(): Promise<CompaniesOverview> {
  await requireOwner();
  const [companies, superadmins] = await Promise.all([
    database().query(`SELECT c.id,c.name,c.created_at,
      (SELECT a.company_cnpj FROM app_settings a WHERE a.company_id=c.id) AS cnpj,
      (SELECT count(*)::int FROM clients WHERE company_id=c.id) AS clients,
      (SELECT count(*)::int FROM signatures WHERE company_id=c.id) AS signatures,
      coalesce((SELECT json_agg(json_build_object('id',u.id,'name',u.name,'email',u.email) ORDER BY u.created_at) FROM users u WHERE u.company_id=c.id),'[]'::json) AS logins
      FROM companies c ORDER BY c.created_at`),
    database().query('SELECT id,name,email FROM users WHERE is_owner ORDER BY created_at'),
  ]);
  return {
    companies: companies.rows.map((row) => ({ id: row.id, name: row.name, cnpj: row.cnpj ?? null, createdAt: iso(row.created_at) ?? '', clients: row.clients, signatures: row.signatures, logins: row.logins })),
    superadmins: superadmins.rows.map((row) => ({ id: row.id, name: row.name, email: row.email })),
  };
}

type Login = { name: string; email: string; password: string };

/** Creates, in one transaction, a company with its first login, a login for a company, or a superadmin without a company. */
export async function saveCompanyLogin(input: { companyId?: string | undefined; companyName?: string | undefined; companyCnpj?: string | undefined; superadmin?: true | undefined } & Login): Promise<CompanyResult> {
  const owner = await requireOwner();
  const email = input.email.trim().toLowerCase();
  if (input.companyCnpj && !isValidCNPJ(input.companyCnpj)) return { ok: false, error: 'CNPJ da empresa inválido.' };
  const passwordHash = await hashPassword(input.password);
  const connection = await database().connect();
  try {
    await connection.query('BEGIN');
    const taken = await connection.query('SELECT 1 FROM users WHERE lower(email)=$1', [email]);
    if (taken.rows[0]) { await connection.query('ROLLBACK'); return { ok: false, error: 'Já existe um login com este e-mail.' }; }
    let companyId: string | null = input.companyId ?? null;
    if (input.superadmin) companyId = null;
    else if (companyId) {
      const found = await connection.query('SELECT 1 FROM companies WHERE id=$1', [companyId]);
      if (!found.rows[0]) { await connection.query('ROLLBACK'); return { ok: false, error: 'Empresa não encontrada.' }; }
    } else {
      const created = await connection.query('INSERT INTO companies(name) VALUES($1) RETURNING id', [input.companyName]);
      companyId = created.rows[0].id as string;
      await connection.query('INSERT INTO app_settings(company_id,company_name,company_cnpj) VALUES($1,$2,$3)', [companyId, input.companyName, input.companyCnpj ?? null]);
    }
    const user = await connection.query('INSERT INTO users(name,email,password_hash,company_id,is_owner) VALUES($1,$2,$3,$4,$5) RETURNING id', [input.name, email, passwordHash, companyId, input.superadmin === true]);
    await connection.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [user.rows[0].id]);
    await connection.query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,company_id) VALUES($1,$2,$3,$4,$5)',
      [input.superadmin ? 'superadmin.created' : input.companyId ? 'company.login_created' : 'company.created', input.superadmin ? 'user' : 'company', input.superadmin ? user.rows[0].id : companyId, owner.id, companyId]);
    await connection.query('COMMIT');
    return { ok: true };
  } catch (error) {
    await connection.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { connection.release(); }
}

/** Sets a new password for a login, or removes it. A superadmin cannot remove its own login. */
export async function manageLoginLocal(input: { userId: string; action: 'reset-password'; password: string } | { userId: string; action: 'remove' }): Promise<CompanyResult> {
  const owner = await requireOwner();
  const found = await database().query('SELECT company_id FROM users WHERE id=$1', [input.userId]);
  if (!found.rows[0]) return { ok: false, error: 'Login não encontrado.' };
  if (input.action === 'remove') {
    if (input.userId === owner.id) return { ok: false, error: 'Você não pode remover o seu próprio login.' };
    await database().query('DELETE FROM users WHERE id=$1', [input.userId]);
  } else {
    await database().query('UPDATE users SET password_hash=$1 WHERE id=$2', [await hashPassword(input.password), input.userId]);
    await database().query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [input.userId]);
  }
  await database().query('INSERT INTO audit_logs(action,entity,entity_id,actor_id,company_id) VALUES($1,$2,$3,$4,$5)',
    [input.action === 'remove' ? 'login.removed' : 'login.password_reset', 'user', input.userId, owner.id, found.rows[0].company_id]);
  return { ok: true };
}
