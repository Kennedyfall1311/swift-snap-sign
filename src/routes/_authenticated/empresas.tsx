import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Building2, Loader2, Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldCls } from "@/components/admin/ClientFormDialog";
import { listCompanies, saveCompanyLogin, type CompanySummary } from "@/lib/companies.functions";
import { formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/empresas")({
  // Only hides the screen; the server refuses these requests for anyone but the owner.
  beforeLoad: ({ context }) => {
    if (!context.isOwner) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Empresas — Verifica" },
      { name: "description", content: "Cadastre empresas e os logins de cada uma." },
      { property: "og:title", content: "Empresas — Verifica" },
      { property: "og:description", content: "Cadastre empresas e os logins de cada uma." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompaniesPage,
});

type Target = { mode: "company" } | { mode: "login"; company: CompanySummary };

function CompaniesPage() {
  const fetchCompanies = useServerFn(listCompanies);
  const { data: companies = [], isLoading, isError } = useQuery({ queryKey: ["companies"], queryFn: () => fetchCompanies() });
  const [target, setTarget] = useState<Target | null>(null);

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 sm:flex sm:flex-wrap sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold">Empresas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Cada empresa vê somente os próprios clientes e assinaturas.</p>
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
              <div key={company.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-4 sm:gap-4 sm:px-5">
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Building2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{company.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {company.clients} cliente(s) · {company.signatures} assinatura(s) · criada em {formatDateTime(company.createdAt)}
                  </p>
                  <ul className="mt-2 space-y-0.5">
                    {company.logins.map((login) => (
                      <li key={login.email} className="truncate text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">{login.name || "Sem nome"}</span> · {login.email}
                      </li>
                    ))}
                    {company.logins.length === 0 && <li className="text-xs text-muted-foreground">Nenhum login cadastrado.</li>}
                  </ul>
                </div>
                <Button variant="ghost" size="icon" title="Adicionar login" aria-label={`Adicionar login em ${company.name}`} onClick={() => setTarget({ mode: "login", company })}>
                  <UserPlus />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>

      <CompanyLoginDialog target={target} onClose={() => setTarget(null)} />
    </>
  );
}

function CompanyLoginDialog({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const save = useServerFn(saveCompanyLogin);
  const qc = useQueryClient();
  const [companyName, setCompanyName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const reset = () => {
    setCompanyName("");
    setName("");
    setEmail("");
    setPassword("");
  };
  const mutation = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error("Nada a salvar");
      const login = { name: name.trim(), email: email.trim(), password };
      const result = await save({ data: target.mode === "company" ? { companyName: companyName.trim(), ...login } : { companyId: target.company.id, ...login } });
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      toast.success(target?.mode === "company" ? "Empresa criada" : "Login criado");
      reset();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message || "Não foi possível salvar"),
  });
  const newCompany = target?.mode === "company";
  const valid = (!newCompany || companyName.trim().length >= 2) && name.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(email.trim()) && password.length >= 12 && password.length <= 72;

  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) { reset(); onClose(); } }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{newCompany ? "Nova empresa" : "Novo login"}</DialogTitle>
          <DialogDescription>
            {newCompany ? "Crie a empresa e o primeiro login dela." : target ? `Este login verá somente os dados de ${target.company.name}.` : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
        >
          {newCompany && (
            <label className="block text-sm font-semibold">
              Nome da empresa
              <input className={fieldCls} value={companyName} onChange={(event) => setCompanyName(event.target.value)} maxLength={160} />
            </label>
          )}
          <label className={`block text-sm font-semibold ${newCompany ? "mt-4" : ""}`}>
            Nome do responsável
            <input className={fieldCls} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} autoComplete="off" />
          </label>
          <label className="mt-4 block text-sm font-semibold">
            E-mail de acesso
            <input type="email" className={fieldCls} value={email} onChange={(event) => setEmail(event.target.value)} maxLength={255} autoComplete="off" />
          </label>
          <label className="mt-4 block text-sm font-semibold">
            Senha inicial
            <input type="password" className={fieldCls} value={password} onChange={(event) => setPassword(event.target.value)} maxLength={72} autoComplete="new-password" />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Mínimo de 12 caracteres. A pessoa pode trocar depois em Configurações.</span>
          </label>
          <Button type="submit" disabled={!valid || mutation.isPending} className="mt-6 w-full">
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {newCompany ? "Criar empresa" : "Criar login"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
