-- Only the signing page (privileged server code) records a signing; logins can neither forge nor alter one.
CREATE OR REPLACE FUNCTION public.freeze_signed_signatures()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF COALESCE((select auth.role()), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'ASSINADO' THEN
    RAISE EXCEPTION 'signed signatures cannot be changed';
  END IF;
  IF NEW.status = 'ASSINADO' OR NEW.signer_name IS NOT NULL OR NEW.signer_cpf IS NOT NULL
     OR NEW.signer_document IS NOT NULL OR NEW.signed_at IS NOT NULL
     OR NEW.ip_address IS NOT NULL OR NEW.user_agent IS NOT NULL THEN
    RAISE EXCEPTION 'a signing is only recorded by the signing page';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS signatures_freeze_signed ON public.signatures;
CREATE TRIGGER signatures_freeze_signed BEFORE INSERT OR UPDATE ON public.signatures
  FOR EACH ROW EXECUTE FUNCTION public.freeze_signed_signatures();

-- The documents of a signed signature are the record of what was signed.
CREATE OR REPLACE FUNCTION public.freeze_signed_documents()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_locked boolean := false;
BEGIN
  IF COALESCE((select auth.role()), '') IN ('authenticated', 'anon') THEN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
      v_locked := EXISTS (SELECT 1 FROM public.signatures WHERE id = OLD.signature_id AND status = 'ASSINADO');
    END IF;
    IF NOT v_locked AND TG_OP IN ('INSERT', 'UPDATE') THEN
      v_locked := EXISTS (SELECT 1 FROM public.signatures WHERE id = NEW.signature_id AND status = 'ASSINADO');
    END IF;
    IF v_locked THEN
      RAISE EXCEPTION 'documents of a signed signature cannot be changed';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.freeze_signed_documents() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS signature_documents_freeze_signed ON public.signature_documents;
CREATE TRIGGER signature_documents_freeze_signed BEFORE INSERT OR UPDATE OR DELETE ON public.signature_documents
  FOR EACH ROW EXECUTE FUNCTION public.freeze_signed_documents();

-- Performance advisor findings.
DROP INDEX IF EXISTS public.clients_document_idx;
ALTER POLICY profiles_select_own ON public.profiles USING (id = (select auth.uid()));
ALTER POLICY profiles_update_own ON public.profiles USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));
ALTER POLICY user_roles_select_own ON public.user_roles USING (user_id = (select auth.uid()));