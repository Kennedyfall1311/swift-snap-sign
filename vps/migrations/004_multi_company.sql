-- Multiempresa: cada login pertence a uma empresa e só enxerga os dados dela.
CREATE TABLE public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.companies TO assinaturas_app;

-- Os dados que já existem ficam na primeira empresa, com o nome das configurações atuais.
INSERT INTO public.companies (name) SELECT company_name FROM public.app_settings WHERE id = 'default';

ALTER TABLE public.users ADD COLUMN company_id uuid REFERENCES public.companies(id);
-- Dono do sistema: o único que cria empresas e logins. Os administradores atuais passam a ser donos.
ALTER TABLE public.users ADD COLUMN is_owner boolean NOT NULL DEFAULT false;
UPDATE public.users SET company_id = (SELECT id FROM public.companies ORDER BY created_at LIMIT 1), is_owner = true;
ALTER TABLE public.users ALTER COLUMN company_id SET NOT NULL;
CREATE INDEX users_company_idx ON public.users (company_id);

ALTER TABLE public.clients ADD COLUMN company_id uuid REFERENCES public.companies(id);
UPDATE public.clients SET company_id = (SELECT id FROM public.companies ORDER BY created_at LIMIT 1);
ALTER TABLE public.clients ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE public.clients DROP CONSTRAINT clients_codigo_key;
ALTER TABLE public.clients ADD CONSTRAINT clients_company_codigo_key UNIQUE (company_id, codigo);
CREATE INDEX clients_company_idx ON public.clients (company_id, created_at DESC);
CREATE INDEX clients_company_updated_idx ON public.clients (company_id, updated_at DESC);

ALTER TABLE public.signatures ADD COLUMN company_id uuid REFERENCES public.companies(id);
UPDATE public.signatures s SET company_id = c.company_id FROM public.clients c WHERE c.id = s.client_id;
ALTER TABLE public.signatures ALTER COLUMN company_id SET NOT NULL;
CREATE INDEX signatures_company_idx ON public.signatures (company_id, status);

ALTER TABLE public.audit_logs ADD COLUMN company_id uuid REFERENCES public.companies(id);
UPDATE public.audit_logs SET company_id = (SELECT id FROM public.companies ORDER BY created_at LIMIT 1);
CREATE INDEX audit_logs_company_idx ON public.audit_logs (company_id, created_at DESC);

-- Configurações: uma linha por empresa.
ALTER TABLE public.app_settings DROP CONSTRAINT app_settings_id_check;
ALTER TABLE public.app_settings ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.app_settings ADD COLUMN company_id uuid UNIQUE REFERENCES public.companies(id);
UPDATE public.app_settings SET company_id = (SELECT id FROM public.companies ORDER BY created_at LIMIT 1);
ALTER TABLE public.app_settings ALTER COLUMN company_id SET NOT NULL;
GRANT INSERT ON public.app_settings TO assinaturas_app;
