import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Building2, KeyRound, Loader2, Pencil, Plus, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { fieldCls } from "@/components/admin/ClientFormDialog";
import { listCompanies, manageLogin, saveCompanyLogin, updateCompany, type CompanySummary, type LoginSummary } from "@/lib/companies.functions";
import { formatCNPJ, formatDateTime, isValidCNPJ, onlyDigits } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/empresas")({
  // Only hides the screen; the server refuses these requests for anyone but a superadmin.
  beforeLoad: ({ context }) => {
    if (!context.isOwner) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Empresas — Verifica" },
      { name: "description", content: "Cadastre empresas, usuários e superadmins." },
      { property: "og:title", content: "Empresas — Verifica" },
      { property: "og:description", content: "Cadastre empresas, usuários e superadmins." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompaniesPage,
});

type Target =
  | { mode: "company" }
  | { mode: "login"; company: CompanySummary }
  | { mode: "superadmin" }
  | { mode: "password"; login: LoginSummary };

function LoginItem({ login, isSelf, onPassword, onRemove }: { login: LoginSummary; isSelf: boolean; onPassword: () => void; onRemove: () => void }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <p className="min-w-0 truncate text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{login.name || "Sem nome"}</span> · {login.email}
        {isSelf && " · você"}
      </p>
      <div className="flex shrink-0 items-center">
        <Button variant="ghost" size="icon" className="size-8" title="Redefinir senha" aria-label={`Redefinir senha de ${login.email}`} onClick={onPassword}>
          <KeyRound />
        </Button>
        {!isSelf && (
          <Button variant="ghost" size="icon" className="size-8" title="Remover usuário" aria-label={`Remover ${login.email}`} onClick={onRemove}>
            <Trash2 />
          </Button>
        )}
      </div>
    </li>
  );
}

function CompaniesPage() {
  const { user } = Route.useRouteContext();
  const fetchCompanies = useServerFn(listCompanies);
  const manage = useServerFn(manageLogin);
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ["companies"], queryFn: () => fetchCompanies() });
  const companies = data?.companies ?? [];
  const superadmins = data?.superadmins ?? [];
  const [target, setTarget] = useState<Target | null>(null);
  const [editing, setEditing] = useState<CompanySummary | null>(null);
  const [removing, setRemoving] = useState<LoginSummary | null>(null);
  const remove = useMutation({
    mutationFn: async (login: LoginSummary) => {
      const result = await manage({ data: { userId: login.id, action: "remove" } });
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      toast.success("Usuário removido");
      setRemoving(null);
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível remover"),
  });
  const loginItem = (login: LoginSummary) => (
    <LoginItem key={login.id} login={login} isSelf={login.id === user.id} onPassword={() => setTarget({ mode: "password", login })} onRemove={() => setRemoving(login)} />
  );

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 sm:flex sm:flex-wrap sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold">Empresas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Cadastre empresas e usuários. Cada empresa vê somente os próprios clientes e assinaturas.</p>
        </div>
        <Button onClick={() => setTarget({ mode: "company" })} className="h-auto min-h-10 px-4 py-2.5">
          <Plus className="size-4" /> Nova empresa
        </Button>
      </div>

      <div className="mt-6 rounded-2xl bg-card ring-1 ring-border">
        <div className="divide-y divide-border">
          {isLoading ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : isError ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">Não foi possível carregar as empresas.</p>
          ) : (
            companies.map((company) => (
              <div key={company.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-4 py-4 sm:gap-4 sm:px-5">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Building2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{company.name}</p>
                      <p className="text-xs text-muted-foreground">{company.cnpj ? `CNPJ ${formatCNPJ(company.cnpj)}` : "CNPJ não informado"}</p>
                      <p className="text-xs text-muted-foreground">
                        {company.clients} cliente(s) · {company.signatures} assinatura(s) · criada em {formatDateTime(company.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button variant="outline" size="sm" aria-label={`Editar empresa ${company.name}`} onClick={() => setEditing(company)}>
                        <Pencil /> Editar
                      </Button>
                      <Button variant="outline" size="sm" aria-label={`Adicionar usuário em ${company.name}`} onClick={() => setTarget({ mode: "login", company })}>
                        <UserPlus /> Novo usuário
                      </Button>
                    </div>
                  </div>
                  <ul className="mt-2 space-y-0.5">
                    {company.logins.map(loginItem)}
                    {company.logins.length === 0 && <li className="text-xs text-muted-foreground">Nenhum usuário cadastrado.</li>}
                  </ul>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <section className="mt-8" aria-label="Superadmins">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold">Superadmins</h2>
            <p className="mt-1 text-sm text-muted-foreground">Cadastram empresas e usuários. Um superadmin criado aqui não pertence a nenhuma empresa e não vê clientes nem assinaturas.</p>
          </div>
          <Button variant="outline" onClick={() => setTarget({ mode: "superadmin" })} className="h-auto min-h-10 px-4 py-2.5">
            <ShieldCheck className="size-4" /> Novo superadmin
          </Button>
        </div>
        <ul className="mt-4 space-y-0.5 rounded-2xl bg-card px-4 py-3 ring-1 ring-border sm:px-5">
          {superadmins.map(loginItem)}
          {superadmins.length === 0 && <li className="py-1 text-xs text-muted-foreground">{isLoading ? "Carregando…" : "Nenhum superadmin cadastrado."}</li>}
        </ul>
      </section>

      <CompanyLoginDialog target={target} onClose={() => setTarget(null)} />
      {editing && <CompanyEditDialog key={editing.id} company={editing} onClose={() => setEditing(null)} />}
      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover usuário?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.email} não conseguirá mais entrar no sistema. Os clientes e assinaturas da empresa continuam guardados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (removing) remove.mutate(removing);
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function CompanyEditDialog({ company, onClose }: { company: CompanySummary; onClose: () => void }) {
  const save = useServerFn(updateCompany);
  const qc = useQueryClient();
  const [name, setName] = useState(company.name);
  const [cnpj, setCnpj] = useState(company.cnpj ?? "");
  const valid = name.trim().length >= 2 && (!cnpj || isValidCNPJ(cnpj));
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await save({ data: { companyId: company.id, companyName: name.trim(), companyCnpj: cnpj } });
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Empresa atualizada");
      onClose();
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível salvar a empresa"),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>Editar empresa</DialogTitle>
          <DialogDescription>Atualize o nome e o CNPJ. Esses dados também serão usados nas configurações e no termo do PDF.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (valid && !mutation.isPending) mutation.mutate(); }}>
          <label className="block text-sm font-semibold">Nome da empresa
            <input className={fieldCls} value={name} onChange={(event) => setName(event.target.value)} maxLength={160} disabled={mutation.isPending} />
          </label>
          <label className="block text-sm font-semibold">CNPJ da empresa
            <input className={fieldCls} aria-label="CNPJ da empresa" aria-describedby={cnpj && !isValidCNPJ(cnpj) ? "edit-company-cnpj-error" : undefined} inputMode="numeric" placeholder="00.000.000/0000-00" value={formatCNPJ(cnpj)} onChange={(event) => setCnpj(onlyDigits(event.target.value).slice(0, 14))} disabled={mutation.isPending} aria-invalid={!!cnpj && !isValidCNPJ(cnpj)} />
            {!!cnpj && !isValidCNPJ(cnpj) && <span id="edit-company-cnpj-error" className="mt-1 block text-xs font-normal text-destructive">CNPJ inválido. Confira os números.</span>}
          </label>
          <Button type="submit" className="w-full" disabled={!valid || mutation.isPending}>
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />} Salvar alterações
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const titles = { company: "Nova empresa", login: "Novo usuário", superadmin: "Novo superadmin", password: "Redefinir senha" } as const;
const done = { company: "Empresa criada", login: "Usuário criado", superadmin: "Superadmin criado", password: "Senha redefinida" } as const;
const submitLabels = { company: "Criar empresa", login: "Criar usuário", superadmin: "Criar superadmin", password: "Salvar nova senha" } as const;

function CompanyLoginDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const save = useServerFn(saveCompanyLogin);
  const manage = useServerFn(manageLogin);
  const qc = useQueryClient();
  const [companyName, setCompanyName] = useState("");
  const [companyCnpj, setCompanyCnpj] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const reset = () => {
    setCompanyName("");
    setCompanyCnpj("");
    setName("");
    setEmail("");
    setPassword("");
  };
  const mode = target?.mode ?? "company";
  const mutation = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error("Nada a salvar");
      const login = { name: name.trim(), email: email.trim(), password };
      const result =
        target.mode === "password"
          ? await manage({ data: { userId: target.login.id, action: "reset-password", password } })
          : await save({
              data:
                target.mode === "company"
                  ? { companyName: companyName.trim(), companyCnpj: companyCnpj || undefined, ...login }
                  : target.mode === "login"
                    ? { companyId: target.company.id, ...login }
                    : { superadmin: true, ...login },
            });
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      toast.success(done[mode]);
      reset();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível salvar"),
  });
  const newCompany = mode === "company";
  const onlyPassword = mode === "password";
  const passwordOk = password.length >= 12 && password.length <= 72;
  const valid = onlyPassword
    ? passwordOk
    : (!newCompany || companyName.trim().length >= 2) &&
      (!newCompany || !companyCnpj || isValidCNPJ(companyCnpj)) &&
      name.trim().length >= 2 &&
      /^\S+@\S+\.\S+$/.test(email.trim()) &&
      passwordOk;
  const description =
    target?.mode === "company"
      ? "Crie a empresa e o primeiro usuário dela."
      : target?.mode === "login"
        ? `Este usuário verá somente os dados de ${target.company.name}.`
        : target?.mode === "superadmin"
          ? "Este login cadastra empresas e usuários e não vê clientes nem assinaturas."
          : target?.mode === "password"
            ? `Defina uma nova senha para ${target.login.email}.`
            : "";

  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) { reset(); onClose(); } }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{titles[mode]}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
          className="space-y-4"
        >
          {newCompany && (
            <>
              <label className="block text-sm font-semibold">
                Nome da empresa
                <input className={fieldCls} value={companyName} onChange={(event) => setCompanyName(event.target.value)} maxLength={160} />
              </label>
              <label className="mt-4 block text-sm font-semibold">
                CNPJ da empresa
                <input
                  className={fieldCls}
                  inputMode="numeric"
                  placeholder="00.000.000/0000-00"
                  value={formatCNPJ(companyCnpj)}
                  onChange={(event) => setCompanyCnpj(onlyDigits(event.target.value).slice(0, 14))}
                />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">Sai preenchido no termo de protesto do PDF exportado.</span>
              </label>
            </>
          )}
          {!onlyPassword && (
            <>
              <label className="block text-sm font-semibold">
                Nome do responsável
                <input className={fieldCls} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} autoComplete="off" />
              </label>
              <label className="block text-sm font-semibold">
                E-mail de acesso
                <input type="email" className={fieldCls} value={email} onChange={(event) => setEmail(event.target.value)} maxLength={255} autoComplete="off" />
              </label>
            </>
          )}
          <label className="block text-sm font-semibold">
            {onlyPassword ? "Nova senha" : "Senha inicial"}
            <input type="password" className={fieldCls} value={password} onChange={(event) => setPassword(event.target.value)} maxLength={72} autoComplete="new-password" />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Mínimo de 12 caracteres.</span>
          </label>
          <Button type="submit" disabled={!valid || mutation.isPending} className="w-full">
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {submitLabels[mode]}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
