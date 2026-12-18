<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Cada solicitação de assinatura é independente e identificada por `signatures.id`; liste e abra registros individualmente, sem cancelar outra solicitação do mesmo cliente ao criar uma nova, para preservar o histórico completo.
- Keep standalone VPS schema and administrative CLI under `vps/`, separate from Lovable Cloud migrations, because the two backends require different identities and storage services.
- Build external VPS deployments with Nitro's `node-cluster` preset and run `.output/server/worker.mjs` under PM2 cluster mode, while retaining Lovable's managed preview target, because the plain Node server preset binds the port exclusively and only one PM2 process would serve.
- Select the standalone PostgreSQL backend at build time with `VITE_VPS_MODE=true`; server handlers verify `DATABASE_URL` independently to prevent client-side mode spoofing.
- Use cookie-only server function calls in VPS builds and attach managed bearer tokens only in Cloud builds, because local sessions cannot depend on managed auth configuration.
- Scope every tenant-owned row by `company_id`: Cloud enforces it in RLS through `private.current_company_id()`, VPS adds `company_id` to every query from the session's admin, because a login must never read another company's data.
- Hand out private files only after confirming, as the caller, that a record of the caller's company references the path, because file links are minted with privileged access.
- A superadmin may belong to no company: handlers for company data require a company on the session, and only the company/login management handlers accept a company-less superadmin, because managing tenants must never grant access to their data.
