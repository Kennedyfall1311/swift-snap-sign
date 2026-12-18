CREATE TABLE public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.companies TO authenticated;
GRANT ALL ON public.companies TO service_role;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.company_users (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX company_users_company_idx ON public.company_users (company_id);
GRANT SELECT ON public.company_users TO authenticated;
GRANT ALL ON public.company_users TO service_role;
ALTER TABLE public.company_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company_users_select_own" ON public.company_users FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE TABLE public.platform_owners (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.platform_owners TO authenticated;
GRANT ALL ON public.platform_owners TO service_role;
ALTER TABLE public.platform_owners ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform_owners_select_own" ON public.platform_owners FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE FUNCTION private.current_company_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT company_id FROM public.company_users WHERE user_id = auth.uid()
$$;
REVOKE EXECUTE ON FUNCTION private.current_company_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_company_id() TO authenticated, service_role;

CREATE FUNCTION private.is_platform_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_owners WHERE user_id = auth.uid())
$$;
REVOKE EXECUTE ON FUNCTION private.is_platform_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_platform_owner() TO authenticated, service_role;

CREATE POLICY "companies_select_own" ON public.companies FOR SELECT TO authenticated
  USING (id = (select private.current_company_id()));

ALTER TABLE public.clients ADD COLUMN company_id uuid REFERENCES public.companies(id);
ALTER TABLE public.signatures ADD COLUMN company_id uuid REFERENCES public.companies(id);
ALTER TABLE public.audit_logs ADD COLUMN company_id uuid REFERENCES public.companies(id);
ALTER TABLE public.app_settings ADD COLUMN company_id uuid UNIQUE REFERENCES public.companies(id);

DO $$
DECLARE v_company uuid;
BEGIN
  INSERT INTO public.companies (name)
  VALUES (COALESCE((SELECT company_name FROM public.app_settings ORDER BY updated_at LIMIT 1), 'Minha Empresa'))
  RETURNING id INTO v_company;

  INSERT INTO public.profiles (id, name, email)
  SELECT u.id, split_part(u.email, '@', 1), u.email FROM auth.users u
  JOIN public.user_roles r ON r.user_id = u.id AND r.role = 'admin'
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.company_users (user_id, company_id)
  SELECT DISTINCT user_id, v_company FROM public.user_roles WHERE role = 'admin';
  INSERT INTO public.platform_owners (user_id)
  SELECT DISTINCT user_id FROM public.user_roles WHERE role = 'admin';

  UPDATE public.clients SET company_id = v_company WHERE company_id IS NULL;
  UPDATE public.signatures SET company_id = v_company WHERE company_id IS NULL;
  UPDATE public.audit_logs SET company_id = v_company WHERE company_id IS NULL;
  UPDATE public.app_settings SET company_id = v_company WHERE company_id IS NULL;
  IF NOT EXISTS (SELECT 1 FROM public.app_settings) THEN
    INSERT INTO public.app_settings (id, company_id) VALUES ('default', v_company);
  END IF;
END $$;

ALTER TABLE public.clients ALTER COLUMN company_id SET NOT NULL, ALTER COLUMN company_id SET DEFAULT private.current_company_id();
ALTER TABLE public.signatures ALTER COLUMN company_id SET NOT NULL, ALTER COLUMN company_id SET DEFAULT private.current_company_id();
ALTER TABLE public.audit_logs ALTER COLUMN company_id SET DEFAULT private.current_company_id();
ALTER TABLE public.app_settings ALTER COLUMN company_id SET NOT NULL, ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

CREATE INDEX clients_company_idx ON public.clients (company_id, created_at DESC);
CREATE INDEX signatures_company_idx ON public.signatures (company_id, created_at DESC);
CREATE INDEX audit_logs_company_idx ON public.audit_logs (company_id, created_at DESC);

ALTER TABLE public.clients DROP CONSTRAINT clients_codigo_unique;
ALTER TABLE public.clients ADD CONSTRAINT clients_company_codigo_unique UNIQUE (company_id, codigo);

-- A signature always belongs to the company of its client; a client the caller cannot see yields no company and the insert fails.
CREATE FUNCTION public.set_signature_company() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.company_id := (SELECT company_id FROM public.clients WHERE id = NEW.client_id);
  RETURN NEW;
END $$;
CREATE TRIGGER signatures_set_company BEFORE INSERT OR UPDATE OF client_id, company_id ON public.signatures
  FOR EACH ROW EXECUTE FUNCTION public.set_signature_company();

DROP POLICY "clients_admin_all" ON public.clients;
CREATE POLICY "clients_company_admin_all" ON public.clients FOR ALL TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()))
  WITH CHECK ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));

DROP POLICY "signatures_admin_all" ON public.signatures;
CREATE POLICY "signatures_company_admin_all" ON public.signatures FOR ALL TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()))
  WITH CHECK ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));

DROP POLICY "signature_documents_admin_all" ON public.signature_documents;
CREATE POLICY "signature_documents_company_admin_all" ON public.signature_documents FOR ALL TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND signature_id IN (SELECT id FROM public.signatures WHERE company_id = (select private.current_company_id())))
  WITH CHECK ((select private.has_role((select auth.uid()), 'admin')) AND signature_id IN (SELECT id FROM public.signatures WHERE company_id = (select private.current_company_id())));

DROP POLICY "settings_admin_select" ON public.app_settings;
DROP POLICY "settings_admin_update" ON public.app_settings;
CREATE POLICY "settings_company_admin_select" ON public.app_settings FOR SELECT TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));
CREATE POLICY "settings_company_admin_update" ON public.app_settings FOR UPDATE TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()))
  WITH CHECK ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));

DROP POLICY "audit_admin_select" ON public.audit_logs;
DROP POLICY "audit_admin_insert" ON public.audit_logs;
CREATE POLICY "audit_company_admin_select" ON public.audit_logs FOR SELECT TO authenticated
  USING ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));
CREATE POLICY "audit_company_admin_insert" ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK ((select private.has_role((select auth.uid()), 'admin')) AND company_id = (select private.current_company_id()));

-- Files are delivered only through server code that first checks the caller's company.
DROP POLICY "documents_admin_read" ON storage.objects;
DROP POLICY "signature_marks_admin_read" ON storage.objects;