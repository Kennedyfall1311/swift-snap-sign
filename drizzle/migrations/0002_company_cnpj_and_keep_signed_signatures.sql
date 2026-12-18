ALTER TABLE public.app_settings ADD COLUMN company_cnpj text;

-- A signed signature is evidence: no signed-in user may delete it, directly or through its client.
CREATE FUNCTION public.keep_signed_signatures() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.status = 'ASSINADO' AND COALESCE((select auth.role()), '') IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'signed signatures cannot be deleted';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER signatures_keep_signed BEFORE DELETE ON public.signatures FOR EACH ROW EXECUTE FUNCTION public.keep_signed_signatures();