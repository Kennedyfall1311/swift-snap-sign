CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_company uuid;
BEGIN
  INSERT INTO public.profiles (id, name, email)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data ->> 'name', split_part(NEW.email, '@', 1)), NEW.email);
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin') THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin');
    -- The first administrator owns the platform and belongs to the first company.
    SELECT id INTO v_company FROM public.companies ORDER BY created_at LIMIT 1;
    IF v_company IS NULL THEN
      INSERT INTO public.companies (name) VALUES ('Minha Empresa') RETURNING id INTO v_company;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE company_id = v_company) THEN
      INSERT INTO public.app_settings (company_id) VALUES (v_company);
    END IF;
    INSERT INTO public.company_users (user_id, company_id) VALUES (NEW.id, v_company);
    INSERT INTO public.platform_owners (user_id) VALUES (NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Stored file paths decide which private file a record opens, so signed-in users may not set them.
CREATE FUNCTION public.protect_file_paths() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE((select auth.role()), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'clients' THEN
    IF NEW.photo_path IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.photo_path END) THEN
      RAISE EXCEPTION 'photo_path is managed by the system';
    END IF;
  ELSIF TG_TABLE_NAME = 'signatures' THEN
    IF NEW.photo_path IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.photo_path END)
       OR NEW.signature_path IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.signature_path END) THEN
      RAISE EXCEPTION 'file paths are managed by the system';
    END IF;
  ELSIF TG_TABLE_NAME = 'signature_documents' THEN
    IF NEW.storage_path NOT LIKE NEW.signature_id::text || '/%' OR NEW.storage_path LIKE '%..%' THEN
      RAISE EXCEPTION 'storage_path must belong to its signature';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clients_protect_file_paths BEFORE INSERT OR UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.protect_file_paths();
CREATE TRIGGER signatures_protect_file_paths BEFORE INSERT OR UPDATE ON public.signatures FOR EACH ROW EXECUTE FUNCTION public.protect_file_paths();
CREATE TRIGGER signature_documents_protect_file_paths BEFORE INSERT OR UPDATE ON public.signature_documents FOR EACH ROW EXECUTE FUNCTION public.protect_file_paths();