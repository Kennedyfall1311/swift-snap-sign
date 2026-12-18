-- Superadmin: login que cadastra empresas e usuários e pode não pertencer a nenhuma empresa.
ALTER TABLE public.users ALTER COLUMN company_id DROP NOT NULL;
