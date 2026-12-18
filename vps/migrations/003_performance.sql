-- Índices para manter o painel rápido com muitos clientes e assinaturas.
-- Abertura de fotos, assinaturas manuscritas e documentos (consulta por caminho do arquivo).
CREATE INDEX IF NOT EXISTS signatures_photo_path_idx ON public.signatures (photo_path) WHERE photo_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS signatures_signature_path_idx ON public.signatures (signature_path) WHERE signature_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS clients_photo_path_idx ON public.clients (photo_path) WHERE photo_path IS NOT NULL;
-- Verificação leve de novidades feita pelo painel a cada poucos segundos.
CREATE INDEX IF NOT EXISTS clients_updated_at_idx ON public.clients (updated_at DESC);
CREATE INDEX IF NOT EXISTS clients_created_at_idx ON public.clients (created_at DESC);
-- Limpeza periódica de sessões vencidas e tentativas antigas.
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON public.sessions (expires_at);
CREATE INDEX IF NOT EXISTS sign_attempts_created_idx ON public.sign_attempts (created_at);
CREATE INDEX IF NOT EXISTS admin_login_attempts_created_idx ON public.admin_login_attempts (created_at);
