# Instalação em VPS Ubuntu com PostgreSQL

Instalação limpa (sem migrar dados do Lovable Cloud), com Node.js + PM2, PostgreSQL local, arquivos privados em disco, Nginx e HTTPS. Somente administrador; sem cadastro público e sem e-mail — a senha é redefinida por comando no servidor.

> Teste primeiro em uma VPS de homologação com dados descartáveis (seção 8) antes de liberar aos clientes.

## 1. Requisitos

- Ubuntu 24.04 LTS, usuário com `sudo`, 2 vCPU e 2 GB de RAM (4 GB recomendados).
- Domínio com registro DNS `A` apontando para a VPS. A câmera do cliente **só funciona com HTTPS**.
- Node.js 22 LTS, Bun, PM2, PostgreSQL 16, Nginx, Certbot.
- Exemplos usam `assinaturas.example.com`, usuário de sistema `assinaturas` e banco `assinaturas`. Troque pelo seu.

## 2. Preparar o servidor

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl git nginx postgresql postgresql-contrib certbot python3-certbot-nginx ufw
sudo systemctl enable --now postgresql nginx
```

Instale Node.js 22 LTS (https://nodejs.org) e Bun (https://bun.sh/docs/installation); confira `node -v` e `bun -v`. Depois:

```bash
sudo npm install -g pm2
sudo useradd --system --create-home --home-dir /opt/assinaturas --shell /bin/bash assinaturas
sudo install -d -o assinaturas -g assinaturas -m 0750 /opt/assinaturas/app
sudo install -d -o assinaturas -g assinaturas -m 0700 /var/lib/assinaturas /var/lib/assinaturas/photos /var/lib/assinaturas/documents /var/lib/assinaturas/signature-marks
sudo install -d -o postgres -g postgres -m 0700 /var/backups/assinaturas

sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw enable
```

Nunca abra as portas 3000 nem 5432 para a internet.

## 3. Banco de dados

```bash
sudo -u postgres psql
```

```sql
CREATE ROLE assinaturas_app LOGIN PASSWORD 'SENHA_FORTE_GERADA_NA_VPS';
CREATE DATABASE assinaturas OWNER assinaturas_app ENCODING 'UTF8';
\c assinaturas
CREATE EXTENSION IF NOT EXISTS pgcrypto;
\q
```

O nome do papel precisa ser exatamente `assinaturas_app` (as migrações concedem permissões a ele). **Não** aplique `supabase/migrations` neste banco; use apenas `vps/migrations`.

## 4. Código e variáveis de ambiente

Copie o projeto (por exemplo, `git clone` do seu repositório GitHub privado) para `/opt/assinaturas/app`, sem `.env` nem `node_modules`:

```bash
sudo -u assinaturas git clone <URL_DO_SEU_REPOSITORIO> /opt/assinaturas/app
```

Gere os segredos **na VPS**:

```bash
openssl rand -hex 32   # use em TOKEN_ENCRYPTION_KEY (64 caracteres hexadecimais)
openssl rand -hex 32   # use em FILE_LINK_SECRET
```

Crie `/opt/assinaturas/app.env` (fora do repositório), dono `assinaturas`, modo `0600`:

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATABASE_URL=postgresql://assinaturas_app:<senha-codificada-para-URL>@127.0.0.1:5432/assinaturas
PRIVATE_STORAGE_ROOT=/var/lib/assinaturas
TOKEN_ENCRYPTION_KEY=<64 hex>
FILE_LINK_SECRET=<64 hex>
```

```bash
sudo chown assinaturas:assinaturas /opt/assinaturas/app.env && sudo chmod 0600 /opt/assinaturas/app.env
```

Importante:
- `TOKEN_ENCRYPTION_KEY` protege os links gravados no banco. **Não troque depois** de gerar links, senão o painel não consegue mostrá-los. Inclua-o no backup seguro.
- `FILE_LINK_SECRET` assina os endereços temporários de fotos e documentos; trocar apenas invalida links abertos.
- O modo VPS é escolhido na compilação (`build:vps`). O servidor só usa PostgreSQL quando `DATABASE_URL` existe; as duas coisas precisam estar presentes.

## 5. Instalar, migrar, criar o administrador e compilar

Execute como o usuário `assinaturas`:

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
set -a; . /opt/assinaturas/app.env; set +a
bun install --frozen-lockfile
node vps/scripts/manage.mjs migrate
node vps/scripts/manage.mjs create-admin admin@seudominio.com "Nome do administrador"
bun run build:vps
```

- `migrate` aplica `001_initial`, `002_admin_login_attempts`, `003_performance` (índices de velocidade), `004_multi_company` (separação por empresa) e `005_superadmin` (superadmin sem empresa), registra em `schema_migrations` e pode ser repetido com segurança.
- O administrador criado por `create-admin` é o **dono do sistema**: fica na primeira empresa e é o único que cria outras empresas e logins, pela tela **Empresas** do painel (seção 14).
- `create-admin` pede a senha no terminal (12 a 128 caracteres, `scrypt`); só funciona se ainda não houver administrador. Os demais logins são criados pelo painel.
- `build:vps` gera o servidor Node em `.output/server/index.mjs` e já deixa os arquivos do site compactados (gzip/brotli) em `.output/public`.

Teste local antes do PM2:

```bash
node .output/server/index.mjs &
curl -I http://127.0.0.1:3000/auth
kill %1
```

## 6. PM2

Crie `/opt/assinaturas/app/ecosystem.config.cjs` (ainda como `assinaturas`):

```js
module.exports = {
  apps: [{
    name: 'assinaturas',
    script: '.output/server/index.mjs',
    cwd: '/opt/assinaturas/app',
    node_args: '--env-file=/opt/assinaturas/app.env',
    exec_mode: 'cluster',
    instances: 2,            // um processo por vCPU; em VPS de 1 vCPU use 1
    max_memory_restart: '500M',
  }],
};
```

O modo `cluster` divide os acessos entre os processos e usa todos os núcleos da VPS. Sessões, limites de tentativas e arquivos ficam no banco e no disco, então qualquer processo atende qualquer pedido. Cada processo abre até 10 conexões com o banco (ajustável com `PG_POOL_MAX` no `app.env`).

```bash
pm2 start ecosystem.config.cjs
pm2 save
exit
sudo env PATH="$PATH" pm2 startup systemd -u assinaturas --hp /opt/assinaturas
```

Execute o comando que o `pm2 startup` exibir. Use `sudo -iu assinaturas pm2 status` e `pm2 logs assinaturas`. Não rode a aplicação como root.

## 7. Nginx e HTTPS

`/etc/nginx/sites-available/assinaturas`:

```nginx
upstream assinaturas_app {
    server 127.0.0.1:3000;
    keepalive 32;            # reaproveita conexões com a aplicação
}

server {
    listen 80;
    listen [::]:80;
    server_name assinaturas.example.com;

    client_max_body_size 150m; # até 10 documentos de 10 MB codificados

    # Compacta as respostas do painel (listas de clientes e assinaturas).
    gzip on;
    gzip_proxied any;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_vary on;
    gzip_types application/json application/x-ndjson text/plain text/css application/javascript image/svg+xml;

    location / {
        proxy_pass http://assinaturas_app;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

O cabeçalho `X-Real-IP` é obrigatório: ele registra o IP do cliente e alimenta o limite de tentativas de login e de assinatura.

```bash
sudo ln -s /etc/nginx/sites-available/assinaturas /etc/nginx/sites-enabled/assinaturas
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d assinaturas.example.com --redirect
sudo certbot renew --dry-run
```

O cookie de sessão é `Secure`: o login do painel só funciona por HTTPS.

Depois do Certbot, abra o arquivo e troque `listen 443 ssl;` por `listen 443 ssl http2;` (e `listen [::]:443 ssl http2;`), depois `sudo nginx -t && sudo systemctl reload nginx`. Com HTTP/2 o celular baixa a página de assinatura em uma única conexão.

## 8. Testes antes de liberar

1. Abrir `https://seu-dominio/auth`, entrar com o administrador; abrir `/dashboard` em janela anônima deve voltar para o login.
2. Cadastrar e editar um cliente; importar o CSV modelo em Configurações (não cria assinaturas).
3. Criar **duas solicitações para o mesmo cliente** com documentos diferentes e concluir cada link no celular (CPF/CNPJ, foto, assinatura à mão, consentimento).
4. Confirmar que cada solicitação mantém seus próprios documentos, foto, traço, data/hora e IP, e que a foto do cadastro continua sendo a da primeira assinatura.
5. Reabrir um link já usado: deve informar que já foi utilizado.
6. Com o painel aberto, concluir uma assinatura no celular: em até 5 segundos aparece o aviso "Nova assinatura concluída" e a lista é atualizada.
7. Alterar a senha em Configurações (sessões são encerradas) e testar `node vps/scripts/manage.mjs reset-password <email>`.
8. Após 10 senhas erradas em 15 minutos, o login fica bloqueado temporariamente para aquele IP.

## 9. Atualização

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
set -a; . /opt/assinaturas/app.env; set +a
git pull
bun install --frozen-lockfile
node vps/scripts/manage.mjs migrate
bun run build:vps
pm2 reload ecosystem.config.cjs   # troca os processos um a um, sem derrubar o site
```

Faça backup antes de atualizar.

O comando `migrate` aplica sozinho o que faltar, incluindo `006_company_cnpj` (campo **CNPJ da empresa** em Configurações, usado no termo de protesto do PDF exportado). A exportação em PDF e a exclusão de assinaturas ainda não assinadas não exigem nenhuma configuração extra no servidor.

## 10. Backup e restauração

Banco, arquivos e o `app.env` precisam ser salvos juntos:

```bash
sudo -u postgres pg_dump -Fc -f /var/backups/assinaturas/banco-$(date +%F).dump assinaturas
sudo tar -C /var/lib -czf /var/backups/assinaturas/arquivos-$(date +%F).tar.gz assinaturas
sudo cp /opt/assinaturas/app.env /var/backups/assinaturas/app-$(date +%F).env
sudo chmod 0600 /var/backups/assinaturas/*
```

Os backups contêm CPF, fotos e assinaturas: criptografe e guarde uma cópia **fora da VPS**.

Restauração (com a aplicação parada: `pm2 stop assinaturas`): recrie o banco vazio com dono `assinaturas_app`, rode `sudo -u postgres pg_restore --no-owner --role=assinaturas_app -d assinaturas <arquivo.dump>`, extraia os arquivos com `sudo tar -C /var/lib -xzf <arquivo.tar.gz>`, corrija o dono com `sudo chown -R assinaturas:assinaturas /var/lib/assinaturas`, restaure o mesmo `TOKEN_ENCRYPTION_KEY` e inicie o PM2.

## 11. Problemas comuns

- **502 Bad Gateway:** `pm2 status` / `pm2 logs assinaturas`; confirme `curl -I http://127.0.0.1:3000/auth`.
- **Login não mantém a sessão:** acesse por HTTPS (cookie `Secure`).
- **Painel não abre os links ou dá erro de token:** `TOKEN_ENCRYPTION_KEY` diferente do usado ao gerar os links.
- **Fotos/documentos não abrem:** `PRIVATE_STORAGE_ROOT`, permissões de `/var/lib/assinaturas` e `FILE_LINK_SECRET`.
- **413 Request Entity Too Large:** aumente `client_max_body_size`.
- **Câmera não abre:** HTTPS válido, permissão no navegador e abrir fora do navegador interno do WhatsApp.
- **Banco indisponível:** `systemctl status postgresql`, `DATABASE_URL` e senha codificada na URL.

## 12. Rodar localmente no computador (Docker + PostgreSQL)

Útil para testar antes de subir na VPS. Requer Docker (Docker Desktop no Windows/macOS), Node.js 22 e Bun. No Windows, use o terminal do WSL.

### 12.1 Subir o PostgreSQL com um comando

Na pasta do projeto:

```bash
docker compose -f vps/docker/docker-compose.local.yml up -d
docker compose -f vps/docker/docker-compose.local.yml ps   # deve aparecer "healthy"
```

Isso cria o banco `assinaturas`, o usuário `assinaturas_app` (senha `senha_local_troque`) e a extensão `pgcrypto`. Os dados ficam salvos no volume `assinaturas_pgdata`.

### 12.2 Criar o arquivo `app.env` local

```bash
mkdir -p ./storage-local/photos ./storage-local/documents ./storage-local/signature-marks
echo "TOKEN_ENCRYPTION_KEY=$(openssl rand -hex 32)"
echo "FILE_LINK_SECRET=$(openssl rand -hex 32)"
```

Crie `app.env` na raiz do projeto (não envie ao GitHub):

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATABASE_URL=postgresql://assinaturas_app:senha_local_troque@127.0.0.1:5432/assinaturas
PRIVATE_STORAGE_ROOT=/caminho/absoluto/do/projeto/storage-local
TOKEN_ENCRYPTION_KEY=<valor gerado>
FILE_LINK_SECRET=<valor gerado>
```

`PRIVATE_STORAGE_ROOT` precisa ser caminho absoluto (veja com `pwd`).

### 12.3 Migrar, criar administrador, compilar e iniciar

```bash
bun install
set -a; . ./app.env; set +a
node vps/scripts/manage.mjs migrate
node vps/scripts/manage.mjs create-admin admin@local.test "Administrador"
bun run build:vps
node --env-file=app.env .output/server/index.mjs
```

Abra `http://localhost:3000/auth`.

> Localmente o cookie de sessão `Secure` é aceito pelo navegador em `localhost`. Se o login não persistir, teste pelo Chrome/Edge ou use um túnel HTTPS (abaixo).

### 12.4 Testar no celular

A câmera do celular exige HTTPS. Use um túnel apontando para a porta 3000, por exemplo:

```bash
cloudflared tunnel --url http://localhost:3000
# ou
ngrok http 3000
```

Abra o endereço `https://...` exibido no celular. O túnel precisa repassar o IP real; se não repassar, os registros de IP aparecerão como do túnel.

### 12.5 Comandos úteis

```bash
docker compose -f vps/docker/docker-compose.local.yml stop      # parar o banco
docker compose -f vps/docker/docker-compose.local.yml start     # iniciar de novo
docker compose -f vps/docker/docker-compose.local.yml down -v   # APAGA o banco local
docker exec -it assinaturas-postgres psql -U assinaturas_app -d assinaturas
```

Adicione `app.env` e `storage-local/` ao `.gitignore`.


## 13. Desempenho

O que o sistema já faz sozinho na VPS:

- O painel pergunta ao servidor, a cada 5 segundos, apenas se houve novidade (resposta de poucos bytes). A lista completa só é baixada quando algo muda, e a verificação pausa quando a aba fica em segundo plano.
- Trocar de tela (Dashboard, Assinaturas, Clientes) reaproveita os dados já carregados.
- As listas mostram 50 registros por vez ("Mostrar mais") e cada foto só é buscada quando aparece na tela.
- Fotos, assinaturas e documentos são enviados direto do disco, sem ocupar a memória do servidor, e ficam guardados por até 10 minutos no navegador do administrador.
- Os arquivos do site são servidos já compactados e com cache de 1 ano.

### 13.1 Ajustar o PostgreSQL (VPS de 2 GB; dobre os valores em 4 GB)

```bash
sudo -u postgres psql -c "ALTER SYSTEM SET shared_buffers = '512MB'" \
  -c "ALTER SYSTEM SET effective_cache_size = '1GB'" \
  -c "ALTER SYSTEM SET work_mem = '16MB'" \
  -c "ALTER SYSTEM SET maintenance_work_mem = '128MB'" \
  -c "ALTER SYSTEM SET random_page_cost = 1.1"
sudo systemctl restart postgresql
```

`random_page_cost = 1.1` vale para disco SSD/NVMe (o padrão das VPS atuais).

### 13.2 Limpeza diária

Sessões vencidas e registros de tentativas com mais de um dia só ocupam espaço. O comando abaixo apaga apenas isso — clientes, assinaturas, arquivos e auditoria nunca são removidos:

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
node --env-file=/opt/assinaturas/app.env vps/scripts/manage.mjs cleanup
```

Para rodar todo dia às 3h15, use `crontab -e` (como `assinaturas`) e adicione, trocando `/usr/bin/node` pelo resultado de `which node`:

```cron
15 3 * * * cd /opt/assinaturas/app && /usr/bin/node --env-file=/opt/assinaturas/app.env vps/scripts/manage.mjs cleanup >> /opt/assinaturas/cleanup.log 2>&1
```

### 13.3 Conferir

```bash
sudo -iu assinaturas pm2 status          # dois processos "online" em modo cluster
curl -sI -H 'Accept-Encoding: gzip' https://assinaturas.example.com/auth | grep -i content-encoding
```

Se a VPS tiver mais núcleos, aumente `instances` no `ecosystem.config.cjs` e rode `pm2 reload ecosystem.config.cjs`. Mantenha `instances × PG_POOL_MAX` abaixo de 80 (o PostgreSQL aceita 100 conexões por padrão).


## 14. Várias empresas

O sistema é multiempresa: cada login pertence a uma empresa e vê somente os clientes, assinaturas, documentos, fotos e configurações dela. Nada é compartilhado entre empresas.

- **Superadmin:** o administrador criado por `create-admin` é o primeiro superadmin. Só superadmins veem o menu **Empresas**, onde cadastram empresas e usuários.
- **Mais superadmins:** Empresas → Novo superadmin. Um superadmin criado ali não pertence a nenhuma empresa: ao entrar, vê somente a tela Empresas, sem clientes nem assinaturas.
- **Redefinir senha ou remover um usuário:** Empresas → ícone de chave ou de lixeira ao lado do usuário. Ninguém remove o próprio login.
- **Criar uma empresa:** Empresas → Nova empresa. Informe o nome da empresa, o CNPJ (opcional, mas recomendado: ele sai preenchido no termo de protesto do PDF exportado), o nome do responsável, o e-mail de acesso e uma senha inicial (mínimo de 12 caracteres). A empresa já nasce com configurações próprias (nome, logo, mensagem do WhatsApp, aviso de privacidade). O CNPJ fica visível na lista de empresas e pode ser corrigido depois pela tela Configurações da própria empresa.
- **Mais usuários na mesma empresa:** Empresas → botão "Novo usuário" na linha da empresa.
- **Código do cliente:** é único dentro de cada empresa; duas empresas podem usar o mesmo código. A importação de CSV grava sempre na empresa de quem importou.
- **Senha esquecida:** `node vps/scripts/manage.mjs reset-password <email>` funciona para o login de qualquer empresa.
- **Atualizando uma instalação antiga:** ao rodar `migrate`, todos os dados que já existiam ficam na primeira empresa (com o nome que estava em Configurações) e os administradores existentes passam a ser donos do sistema.

Teste antes de liberar: crie uma segunda empresa, entre com o login dela em uma janela anônima e confirme que as listas de Clientes e Assinaturas estão vazias e que o menu Empresas não aparece.
