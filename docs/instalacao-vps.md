# Tutorial de instalação em VPS com PostgreSQL

Este tutorial instala o sistema de assinaturas em um servidor próprio (VPS), sem depender do Lovable Cloud: banco PostgreSQL local, fotos e documentos guardados no disco do servidor, login próprio e HTTPS.

Siga na ordem. Cada passo traz o comando, o que ele faz e como conferir se deu certo. Só avance quando a conferência passar.

**Tempo estimado:** 40 a 60 minutos.

## Sumário

1. Como a instalação funciona
2. O que você precisa antes de começar
3. Apontar o domínio para a VPS
4. Entrar na VPS e atualizar o sistema
5. Instalar os programas
6. Criar o usuário e as pastas do sistema
7. Ligar o firewall
8. Criar o banco de dados
9. Baixar o código
10. Criar o arquivo de configuração (`app.env`)
11. Instalar, preparar o banco, criar o administrador e compilar
12. Manter a aplicação no ar com o PM2
13. Publicar com Nginx e HTTPS
14. Testes antes de liberar
15. Primeiro uso do painel
16. Atualizar o sistema
17. Backup automático e restauração
18. Limpeza diária, logs e monitoramento
19. Desempenho
20. Segurança do servidor
21. Várias empresas e superadmin
22. Problemas comuns
23. Rodar no seu computador (Docker)
24. Referência rápida

---

## 1. Como a instalação funciona

```text
Internet (HTTPS 443)
        │
     Nginx  ── certificado HTTPS, compactação, limite de envio
        │  http://127.0.0.1:3000
       PM2  ── mantém 2 processos da aplicação no ar e reinicia se caírem
        │
   Aplicação (Node.js)
     │                 │
PostgreSQL          /var/lib/assinaturas
(clientes,          (fotos, documentos e
 assinaturas,        assinaturas feitas à mão)
 logins)
```

| Item | Onde fica |
| --- | --- |
| Código da aplicação | `/opt/assinaturas/app` |
| Configuração e segredos | `/opt/assinaturas/app.env` |
| Configuração do PM2 | `/opt/assinaturas/ecosystem.config.cjs` |
| Fotos, documentos e assinaturas | `/var/lib/assinaturas` |
| Backups | `/var/backups/assinaturas` |
| Banco de dados | PostgreSQL, banco `assinaturas`, usuário `assinaturas_app` |
| Site do Nginx | `/etc/nginx/sites-available/assinaturas` |

Características desta versão:

- Instalação limpa: não traz dados do Lovable Cloud.
- Não envia e-mail. Senha esquecida é redefinida por comando no servidor (seção 21) ou por um superadmin no painel.
- Não há cadastro público: o primeiro administrador é criado por comando e os demais pelo painel.
- O painel é avisado de novas assinaturas em até 5 segundos.

> **O que foi testado.** Os passos 8 a 13 (banco, migrações, criação do administrador, compilação, PM2 com 2 processos, Nginx com HTTPS), o backup, a restauração, a atualização sem queda e os testes da seção 14 foram executados em uma instalação limpa com PostgreSQL 16, Node.js 24, PM2 6 e Nginx 1.30. Os comandos de sistema do Ubuntu (`apt`, `systemctl`, `ufw`, `certbot`, `useradd`) e o Docker da seção 23 são os padrões dessas ferramentas e não puderam ser executados no ambiente de teste. Por isso, faça a primeira instalação com calma e use a seção 22 se algo sair diferente.

## 2. O que você precisa antes de começar

- **Uma VPS com Ubuntu 24.04 LTS**, com 2 vCPU e 2 GB de memória (4 GB recomendados) e 20 GB de disco ou mais. As fotos e os documentos ocupam disco: reserve espaço conforme o volume de assinaturas.
- **Acesso SSH** à VPS com um usuário que possa usar `sudo` (o provedor informa o IP, o usuário e a senha ou chave).
- **Um domínio ou subdomínio** (por exemplo `assinaturas.suaempresa.com.br`) e acesso ao painel de DNS dele. Sem HTTPS a câmera do celular do cliente não abre e o login do painel não funciona; e o HTTPS precisa de um domínio.
- **O código do projeto no GitHub** (no editor do Lovable: botão **+** ao lado da caixa de mensagem → GitHub → Connect project).
- **Um e-mail** para o certificado HTTPS (avisos de vencimento).

Nos exemplos são usados:

| Valor do exemplo | Troque por |
| --- | --- |
| `assinaturas.example.com` | o seu domínio |
| `203.0.113.10` | o IP da sua VPS |
| `admin@seudominio.com` | o e-mail do primeiro administrador |

Os demais nomes (`assinaturas`, `assinaturas_app`, pastas) podem ser mantidos como estão. O nome `assinaturas_app` do usuário do banco **não pode ser trocado**.

## 3. Apontar o domínio para a VPS

No painel de DNS do seu domínio, crie um registro:

| Tipo | Nome | Valor |
| --- | --- | --- |
| `A` | `assinaturas` (ou o subdomínio escolhido) | IP da VPS |

Conferir (no seu computador ou na VPS; pode levar alguns minutos para propagar):

```bash
ping -c 1 assinaturas.example.com
```

Deve responder com o IP da VPS. Enquanto não responder, o passo do HTTPS (seção 13) não funciona; os passos anteriores podem ser feitos enquanto isso.

## 4. Entrar na VPS e atualizar o sistema

No seu computador:

```bash
ssh usuario@203.0.113.10
```

Na VPS:

```bash
sudo apt update && sudo apt upgrade -y
sudo timedatectl set-timezone America/Sao_Paulo
```

Se o `apt upgrade` pedir reinício (`sudo reboot`), reinicie e entre de novo antes de continuar.

## 5. Instalar os programas

### 5.1 Pacotes do sistema

```bash
sudo apt install -y ca-certificates curl git unzip nginx postgresql postgresql-contrib certbot python3-certbot-nginx ufw
sudo systemctl enable --now postgresql nginx
```

Conferir:

```bash
systemctl is-active postgresql nginx     # deve mostrar "active" duas vezes
psql --version                           # PostgreSQL 16.x
```

### 5.2 Node.js 24

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v      # v24.x
```

O Node.js 22 também funciona; o teste desta instalação foi feito com o 24.

### 5.3 PM2 e Bun

O PM2 mantém a aplicação no ar. O Bun instala as dependências do projeto.

```bash
sudo npm install -g pm2 bun
pm2 -v
bun -v
```

## 6. Criar o usuário e as pastas do sistema

A aplicação roda com um usuário próprio, sem poderes de administrador.

```bash
sudo useradd --system --create-home --home-dir /opt/assinaturas --shell /bin/bash assinaturas
sudo install -d -o assinaturas -g assinaturas -m 0750 /opt/assinaturas/app
sudo install -d -o assinaturas -g assinaturas -m 0700 /var/lib/assinaturas /var/lib/assinaturas/photos /var/lib/assinaturas/documents /var/lib/assinaturas/signature-marks
sudo install -d -o root -g root -m 0700 /var/backups/assinaturas
```

Conferir:

```bash
ls -ld /opt/assinaturas/app /var/lib/assinaturas /var/backups/assinaturas
```

As duas primeiras pastas devem pertencer a `assinaturas`; a de backups, a `root`.

## 7. Ligar o firewall

Só três portas ficam abertas para a internet: SSH (22), HTTP (80) e HTTPS (443).

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

> Se o seu SSH usa outra porta, libere-a **antes** do `ufw enable`, senão você perde o acesso. Nunca abra as portas 3000 (aplicação) e 5432 (banco).

Se o seu provedor tem um firewall próprio no painel, libere lá também as portas 80 e 443.

## 8. Criar o banco de dados

Gere uma senha só com letras e números (símbolos como `@` ou `/` quebram o endereço do banco):

```bash
openssl rand -hex 24
```

Anote o resultado. Nos comandos abaixo, troque `SENHA_DO_BANCO` por ele.

```bash
sudo -u postgres psql -c "CREATE ROLE assinaturas_app LOGIN PASSWORD 'SENHA_DO_BANCO'"
sudo -u postgres createdb -O assinaturas_app -E UTF8 assinaturas
sudo -u postgres psql -d assinaturas -c "CREATE EXTENSION IF NOT EXISTS pgcrypto"
```

Conferir que a aplicação consegue entrar no banco:

```bash
psql "postgresql://assinaturas_app:SENHA_DO_BANCO@127.0.0.1:5432/assinaturas" -c "select current_user"
```

Deve mostrar `assinaturas_app`.

- Se o `createdb` reclamar de codificação, use `sudo -u postgres createdb -O assinaturas_app -E UTF8 -T template0 assinaturas`.
- **Não** aplique a pasta `supabase/migrations` neste banco. A versão VPS usa somente `vps/migrations` (aplicadas no passo 11).

## 9. Baixar o código

### Repositório privado (recomendado)

Crie uma chave para a VPS ler o repositório:

```bash
sudo -iu assinaturas
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
cat ~/.ssh/id_ed25519.pub
```

Copie a linha exibida. No GitHub, abra o repositório → **Settings → Deploy keys → Add deploy key**, cole a chave, dê um nome (por exemplo "VPS") e salve **sem** marcar "Allow write access".

Ainda como `assinaturas`, baixe o código (o endereço está no GitHub em **Code → SSH**):

```bash
git clone git@github.com:SEU_USUARIO/SEU_REPOSITORIO.git /opt/assinaturas/app
exit
```

Na primeira vez o `git` pergunta se confia no GitHub: responda `yes`.

### Repositório público

```bash
sudo -u assinaturas git clone https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git /opt/assinaturas/app
```

Conferir:

```bash
ls /opt/assinaturas/app/vps
```

Deve listar `deploy`, `docker`, `migrations` e `scripts`.

> O arquivo `.env` que vem no repositório pertence à versão do Lovable Cloud e não é usado na VPS. Não precisa apagar nem editar.

## 10. Criar o arquivo de configuração (`app.env`)

Este arquivo guarda a senha do banco e as chaves de segurança. Ele fica **fora** da pasta do código, para nunca ir para o GitHub.

Gere as duas chaves (cada comando mostra 64 caracteres):

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Copie o modelo e abra para editar:

```bash
sudo cp /opt/assinaturas/app/vps/deploy/app.env.example /opt/assinaturas/app.env
sudo nano /opt/assinaturas/app.env
```

Preencha:

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATABASE_URL=postgresql://assinaturas_app:SENHA_DO_BANCO@127.0.0.1:5432/assinaturas
PRIVATE_STORAGE_ROOT=/var/lib/assinaturas
TOKEN_ENCRYPTION_KEY=primeira_chave_de_64_caracteres
FILE_LINK_SECRET=segunda_chave_de_64_caracteres
```

No `nano`: `Ctrl+O`, `Enter` para salvar; `Ctrl+X` para sair. Depois proteja o arquivo:

```bash
sudo chown assinaturas:assinaturas /opt/assinaturas/app.env
sudo chmod 0600 /opt/assinaturas/app.env
```

O que cada linha faz:

| Variável | Para que serve |
| --- | --- |
| `HOST`, `PORT` | A aplicação atende só dentro da VPS, na porta 3000. Quem atende a internet é o Nginx. |
| `DATABASE_URL` | Endereço do banco. É a presença dela que faz o servidor usar o PostgreSQL local. |
| `PRIVATE_STORAGE_ROOT` | Pasta das fotos, documentos e assinaturas. |
| `TOKEN_ENCRYPTION_KEY` | Protege os links de assinatura gravados no banco. **Nunca troque depois de gerar links**: o painel deixaria de mostrá-los. Guarde uma cópia no backup. |
| `FILE_LINK_SECRET` | Assina os endereços temporários de fotos e documentos. Trocar só invalida os links abertos naquele momento. |
| `PG_POOL_MAX` (opcional) | Conexões com o banco por processo. Padrão: 10. |

Regras do arquivo: uma variável por linha, sem aspas, sem espaços em volta do `=`.

## 11. Instalar, preparar o banco, criar o administrador e compilar

Entre como o usuário da aplicação e carregue a configuração:

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
set -a; . /opt/assinaturas/app.env; set +a
```

### 11.1 Instalar as dependências

```bash
bun install --frozen-lockfile
```

Termina com algo como `479 packages installed`.

### 11.2 Criar as tabelas

```bash
node vps/scripts/manage.mjs migrate
```

Resposta esperada: `Migrações aplicadas.` Se rodar de novo, responde `Banco já atualizado.` — o comando pode ser repetido sem risco.

### 11.3 Criar o primeiro administrador

```bash
node vps/scripts/manage.mjs create-admin admin@seudominio.com "Seu Nome"
```

O comando pede a senha (12 a 128 caracteres; nada aparece na tela enquanto você digita) e responde `Administrador criado.`

Esse login é o **superadmin**: fica na primeira empresa e é quem cadastra as outras empresas e usuários pelo painel. O comando só funciona enquanto não existir nenhum administrador.

### 11.4 Compilar

```bash
bun run build:vps
```

Leva menos de um minuto e cria a pasta `.output`. O arquivo que o PM2 vai executar é `.output/server/worker.mjs`.

### 11.5 Testar antes de continuar

```bash
node --env-file=/opt/assinaturas/app.env .output/server/worker.mjs &
sleep 3
curl -s http://127.0.0.1:3000/api/public/health
kill %1
exit
```

Resposta esperada:

```json
{"ok":true,"database":true,"storage":true}
```

- `"database":false` → confira `DATABASE_URL` (passo 8).
- `"storage":false` → confira `PRIVATE_STORAGE_ROOT` e o dono da pasta (passo 6).

## 12. Manter a aplicação no ar com o PM2

Copie a configuração pronta para fora da pasta do código (assim uma atualização nunca a sobrescreve):

```bash
sudo cp /opt/assinaturas/app/vps/deploy/ecosystem.config.cjs /opt/assinaturas/ecosystem.config.cjs
sudo chown assinaturas:assinaturas /opt/assinaturas/ecosystem.config.cjs
```

Conteúdo do arquivo:

```js
module.exports = {
  apps: [{
    name: 'assinaturas',
    script: '.output/server/worker.mjs',
    cwd: '/opt/assinaturas/app',
    node_args: '--env-file=/opt/assinaturas/app.env',
    exec_mode: 'cluster',
    instances: 2,
    max_memory_restart: '500M',
    kill_timeout: 10000,
    time: true,
  }],
};
```

`instances` é o número de processos: use um por vCPU (em VPS de 1 vCPU, troque para `1` com `sudo nano /opt/assinaturas/ecosystem.config.cjs`). Os processos dividem a mesma porta; sessões, limites de tentativas e arquivos ficam no banco e no disco, então qualquer processo atende qualquer pedido.

Inicie:

```bash
sudo -iu assinaturas
pm2 start /opt/assinaturas/ecosystem.config.cjs
pm2 save
pm2 status
exit
```

O `pm2 status` deve mostrar duas linhas `assinaturas`, modo `cluster`, status `online`.

Faça o PM2 iniciar junto com a VPS:

```bash
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u assinaturas --hp /opt/assinaturas
sudo systemctl status pm2-assinaturas --no-pager
```

Conferir:

```bash
curl -s http://127.0.0.1:3000/api/public/health
```

Comandos do dia a dia (sempre como `assinaturas`, isto é, depois de `sudo -iu assinaturas`):

| Comando | O que faz |
| --- | --- |
| `pm2 status` | mostra se os processos estão no ar |
| `pm2 logs assinaturas` | mostra os registros em tempo real (`Ctrl+C` para sair) |
| `pm2 reload assinaturas` | reinicia um processo por vez, sem derrubar o site |
| `pm2 restart assinaturas` | reinicia tudo de uma vez |

Nunca rode a aplicação como `root`.

## 13. Publicar com Nginx e HTTPS

### 13.1 Criar o site

```bash
sudo cp /opt/assinaturas/app/vps/deploy/nginx-assinaturas.conf /etc/nginx/sites-available/assinaturas
sudo sed -i 's/assinaturas.example.com/SEU.DOMINIO.AQUI/' /etc/nginx/sites-available/assinaturas
sudo ln -s /etc/nginx/sites-available/assinaturas /etc/nginx/sites-enabled/assinaturas
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

O `nginx -t` deve responder `syntax is ok` e `test is successful`.

O arquivo já vem com:

- limite de envio de 40 MB (uma solicitação leva até 20 MB de documentos);
- compactação das respostas do painel;
- o cabeçalho `X-Real-IP`, **obrigatório**: é ele que registra o IP do cliente na assinatura e alimenta o limite de tentativas de login.

Conferir (ainda sem HTTPS):

```bash
curl -s http://SEU.DOMINIO.AQUI/api/public/health
```

### 13.2 Ativar o HTTPS

```bash
sudo certbot --nginx -d SEU.DOMINIO.AQUI --redirect --agree-tos -m seu@email.com
sudo certbot renew --dry-run
```

O Certbot emite o certificado, ajusta o Nginx e passa a renovar sozinho. O segundo comando apenas simula a renovação para confirmar que ela funciona.

Conferir:

```bash
curl -s https://SEU.DOMINIO.AQUI/api/public/health
curl -sI http://SEU.DOMINIO.AQUI/auth | head -1     # deve ser 301 (redireciona para HTTPS)
```

### 13.3 (Opcional) HTTP/2

Abra `sudo nano /etc/nginx/sites-available/assinaturas`, troque `listen 443 ssl;` por `listen 443 ssl http2;` (e `listen [::]:443 ssl;` por `listen [::]:443 ssl http2;`) e rode `sudo nginx -t && sudo systemctl reload nginx`. O celular do cliente passa a baixar a página de assinatura em uma única conexão.

## 14. Testes antes de liberar

Faça todos antes de enviar o primeiro link a um cliente de verdade.

1. Abra `https://SEU.DOMINIO.AQUI/auth` e entre com o administrador criado no passo 11.3.
2. Em uma janela anônima, abra `https://SEU.DOMINIO.AQUI/dashboard`: deve voltar para a tela de entrada.
3. Cadastre um cliente e edite o cadastro.
4. Em **Configurações**, baixe o modelo de CSV e importe-o. Importar duas vezes não duplica clientes.
5. Em **Assinaturas**, crie **duas solicitações para o mesmo cliente**, com documentos diferentes.
6. Abra o primeiro link **no celular**: informe o CPF, tire a foto, assine com o dedo, aceite e confirme.
7. Com o painel aberto no computador, o aviso "Nova assinatura concluída" aparece em até 5 segundos.
8. Nos detalhes da assinatura, confira foto, assinatura à mão, documento, data e hora e o **IP do celular** (não pode ser `127.0.0.1` nem "desconhecido": se for, o `X-Real-IP` do Nginx está faltando).
9. A segunda solicitação continua pendente e com os próprios documentos.
10. Abra de novo o link já usado: deve informar que a assinatura já foi realizada.
11. Clique em **Exportar PDF** na assinatura concluída: o arquivo traz os documentos e, na última página, o termo de protesto preenchido.
12. Exclua a solicitação pendente pela lixeira; a assinada não tem lixeira.
13. Em **Configurações → Alterar senha**, troque a senha: o sistema pede para entrar de novo.
14. Em **Empresas**, crie uma segunda empresa com um usuário, entre com ele em janela anônima e confirme que Clientes e Assinaturas estão vazios e que o menu Empresas não aparece.

## 15. Primeiro uso do painel

1. **Configurações → Empresa:** nome da empresa, **CNPJ** (sai preenchido no termo de protesto do PDF) e logo.
2. **Configurações → Links de assinatura:** prazo padrão do link em dias (0 = sem prazo) e a mensagem do WhatsApp. Use `{NOME}` e `{LINK}` na mensagem.
3. **Configurações → Página do cliente:** texto de instrução e aviso de privacidade.
4. **Clientes:** cadastre um a um ou importe o CSV.
5. **Assinaturas → Nova assinatura:** escolha o cliente, dê um título, anexe os documentos (PDF, JPG ou PNG; até 10 MB cada e 20 MB no total) e gere o link.

## 16. Atualizar o sistema

Sempre que houver alterações no GitHub:

1. Faça um backup (seção 17).
2. Rode:

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
set -a; . /opt/assinaturas/app.env; set +a
git pull
bun install --frozen-lockfile
node vps/scripts/manage.mjs migrate
bun run build:vps
pm2 reload assinaturas
exit
```

O `pm2 reload` troca os processos um a um: no teste, 500 acessos seguidos durante duas recargas responderam sem nenhuma falha. A recarga leva cerca de 25 segundos.

Conferir:

```bash
curl -s https://SEU.DOMINIO.AQUI/api/public/health
```

> **Instalações feitas com o manual antigo** (em que o PM2 executava `.output/server/index.mjs`): naquele formato só um dos processos atendia de verdade e a recarga derrubava o site por alguns segundos. Depois de atualizar o código, copie de novo o `ecosystem.config.cjs` (seção 12) e rode `pm2 delete assinaturas && pm2 start /opt/assinaturas/ecosystem.config.cjs && pm2 save`.

## 17. Backup automático e restauração

O backup precisa levar **três coisas juntas**: o banco, a pasta de arquivos e o `app.env` (por causa do `TOKEN_ENCRYPTION_KEY`).

### 17.1 Backup manual

```bash
sudo bash /opt/assinaturas/app/vps/scripts/backup.sh
```

Resposta esperada: `Backup concluído em /var/backups/assinaturas:` e três arquivos com a data — `banco-….dump`, `arquivos-….tar.gz` e `app-….env`. Backups com mais de 14 dias são apagados sozinhos (ajuste com `KEEP_DAYS=30` antes do comando).

### 17.2 Backup automático toda madrugada

```bash
sudo crontab -e
```

Acrescente a linha (todo dia às 2h30):

```cron
30 2 * * * /bin/bash /opt/assinaturas/app/vps/scripts/backup.sh >> /var/log/assinaturas-backup.log 2>&1
```

No dia seguinte, confira com `sudo ls -lh /var/backups/assinaturas`.

### 17.3 Cópia fora da VPS

Backup guardado só na própria VPS não protege contra perda do servidor. Baixe uma cópia regularmente, a partir do seu computador:

```bash
scp -r usuario@203.0.113.10:/var/backups/assinaturas ./backup-assinaturas
```

(Se o seu usuário não lê a pasta, copie antes na VPS com `sudo cp -r /var/backups/assinaturas ~/ && sudo chown -R $USER ~/assinaturas`.)

Os backups contêm CPF, fotos e assinaturas dos clientes: guarde em local protegido e, de preferência, criptografado.

### 17.4 Restaurar

Em uma VPS nova, faça os passos 4 a 9 e depois:

```bash
# 1. Pare a aplicação (se já estiver rodando)
sudo -iu assinaturas pm2 stop assinaturas

# 2. Recrie o banco vazio e restaure
sudo -u postgres dropdb --if-exists assinaturas
sudo -u postgres createdb -O assinaturas_app -E UTF8 assinaturas
sudo -u postgres pg_restore --no-owner --role=assinaturas_app -d assinaturas /var/backups/assinaturas/banco-DATA.dump

# 3. Restaure os arquivos
sudo tar -C /var/lib -xzf /var/backups/assinaturas/arquivos-DATA.tar.gz
sudo chown -R assinaturas:assinaturas /var/lib/assinaturas

# 4. Restaure a configuração (mesmo TOKEN_ENCRYPTION_KEY)
sudo cp /var/backups/assinaturas/app-DATA.env /opt/assinaturas/app.env
sudo chown assinaturas:assinaturas /opt/assinaturas/app.env && sudo chmod 0600 /opt/assinaturas/app.env

# 5. Inicie
sudo -iu assinaturas pm2 start /opt/assinaturas/ecosystem.config.cjs
```

Se a senha do banco da VPS nova for diferente, ajuste a `DATABASE_URL` no `app.env` restaurado.

No teste, o banco restaurado ficou com as mesmas quantidades de clientes, assinaturas, documentos, logins e empresas do original, e os arquivos restaurados ficaram idênticos.

## 18. Limpeza diária, logs e monitoramento

### 18.1 Limpeza diária

Sessões vencidas e registros de tentativas com mais de um dia só ocupam espaço. O comando abaixo apaga apenas isso — clientes, assinaturas, arquivos e auditoria nunca são removidos:

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app && node --env-file=/opt/assinaturas/app.env vps/scripts/manage.mjs cleanup
```

Para rodar todo dia às 3h15, ainda como `assinaturas`, use `crontab -e` e acrescente:

```cron
15 3 * * * cd /opt/assinaturas/app && /usr/bin/node --env-file=/opt/assinaturas/app.env vps/scripts/manage.mjs cleanup >> /opt/assinaturas/cleanup.log 2>&1
```

(Confirme o caminho do Node com `which node`.)

### 18.2 Não deixar os logs encherem o disco

```bash
sudo -iu assinaturas
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 14
exit
```

### 18.3 Onde olhar quando algo falha

| O quê | Comando |
| --- | --- |
| Aplicação | `sudo -iu assinaturas pm2 logs assinaturas --lines 100` |
| Nginx | `sudo tail -n 50 /var/log/nginx/error.log` |
| Banco | `sudo journalctl -u postgresql -n 50 --no-pager` |
| Espaço em disco | `df -h /` e `sudo du -sh /var/lib/assinaturas` |

### 18.4 Monitoramento

O endereço `https://SEU.DOMINIO.AQUI/api/public/health` responde `{"ok":true,...}` quando a aplicação, o banco e a pasta de arquivos estão funcionando, e código 503 quando algo falha. Ele não devolve nenhum dado do sistema. Cadastre-o em um serviço de monitoramento de sites para ser avisado se o sistema cair.

## 19. Desempenho

O que o sistema já faz sozinho:

- O painel pergunta ao servidor, a cada 5 segundos, apenas se houve novidade (resposta de poucos bytes), e pausa quando a aba fica em segundo plano.
- As listas mostram 50 registros por vez e cada foto só é buscada quando aparece na tela.
- Fotos e documentos são enviados direto do disco, sem ocupar a memória do servidor.
- Os arquivos do site são servidos já compactados.

### 19.1 Ajustar o PostgreSQL (VPS de 2 GB; dobre os valores em 4 GB)

```bash
sudo -u postgres psql -c "ALTER SYSTEM SET shared_buffers = '512MB'" \
  -c "ALTER SYSTEM SET effective_cache_size = '1GB'" \
  -c "ALTER SYSTEM SET work_mem = '16MB'" \
  -c "ALTER SYSTEM SET maintenance_work_mem = '128MB'" \
  -c "ALTER SYSTEM SET random_page_cost = 1.1"
sudo systemctl restart postgresql
```

`random_page_cost = 1.1` vale para disco SSD/NVMe. Este ajuste é opcional e não foi medido no teste.

### 19.2 Mais processos

Em VPS com mais núcleos, aumente `instances` em `/opt/assinaturas/ecosystem.config.cjs` e rode `pm2 delete assinaturas && pm2 start /opt/assinaturas/ecosystem.config.cjs && pm2 save`. Mantenha `instances × PG_POOL_MAX` abaixo de 80 (o PostgreSQL aceita 100 conexões por padrão).

## 20. Segurança do servidor

Já garantido pela instalação:

- Senhas guardadas embaralhadas (`scrypt`); ninguém consegue lê-las.
- Sessão do painel em cookie que só trafega por HTTPS e que a página não consegue ler.
- Login bloqueado por 15 minutos para um IP depois de 10 senhas erradas.
- Fotos e documentos fora da pasta do site; cada arquivo só é entregue depois de conferir o login e a empresa.
- Links de assinatura de uso único, com prazo opcional.
- Cada empresa só enxerga os próprios dados.

Recomendado fazer na VPS:

```bash
# Atualizações de segurança automáticas
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades

# Bloqueio de quem tenta adivinhar a senha do SSH
sudo apt install -y fail2ban
sudo systemctl enable --now fail2ban
```

- Entre no SSH com chave em vez de senha e, depois de confirmar que a chave funciona, desative a senha (`PasswordAuthentication no` em `/etc/ssh/sshd_config`, depois `sudo systemctl restart ssh`).
- Nunca envie o `app.env` nem os backups por e-mail ou WhatsApp.
- Confira de tempos em tempos `sudo ufw status`: só 22, 80 e 443.

## 21. Várias empresas e superadmin

O sistema é multiempresa: cada login pertence a uma empresa e vê somente os clientes, assinaturas, documentos, fotos e configurações dela.

- **Superadmin:** o administrador criado no passo 11.3. Só superadmins veem o menu **Empresas**.
- **Criar uma empresa:** Empresas → Nova empresa. Informe o nome, o CNPJ (opcional, mas recomendado), o nome do responsável, o e-mail e uma senha inicial de 12 caracteres ou mais.
- **Mais usuários na mesma empresa:** Empresas → "Novo usuário" na linha da empresa.
- **Mais superadmins:** Empresas → Novo superadmin. Ele não pertence a nenhuma empresa e vê somente a tela Empresas.
- **Redefinir senha ou remover um usuário:** Empresas → ícone de chave ou de lixeira ao lado do usuário. Ninguém remove o próprio login.
- **Código do cliente:** é único dentro de cada empresa; duas empresas podem usar o mesmo código.

**Senha esquecida (inclusive a do superadmin):**

```bash
sudo -iu assinaturas
cd /opt/assinaturas/app
set -a; . /opt/assinaturas/app.env; set +a
node vps/scripts/manage.mjs reset-password email@dologin.com
```

O comando pede a nova senha, responde `Senha atualizada e sessões revogadas.` e desconecta o login de todos os aparelhos.

## 22. Problemas comuns

| Sintoma | Causa provável e solução |
| --- | --- |
| **502 Bad Gateway** | A aplicação não está no ar. `sudo -iu assinaturas pm2 status`; se estiver `errored`, veja `pm2 logs assinaturas`. Confirme `curl -s http://127.0.0.1:3000/api/public/health`. |
| **Health responde `"database":false`** | PostgreSQL parado (`systemctl status postgresql`) ou `DATABASE_URL` errada. Teste com o `psql` do passo 8. |
| **Health responde `"storage":false`** | `PRIVATE_STORAGE_ROOT` errado ou pasta sem permissão: `sudo chown -R assinaturas:assinaturas /var/lib/assinaturas`. |
| **Entrou com a senha certa mas volta para a tela de entrada** | Acesso por `http://`. O login só funciona por `https://`. |
| **"Não foi possível entrar. Tente novamente."** | A aplicação não conseguiu falar com o banco. Veja `pm2 logs assinaturas`. |
| **"E-mail ou senha incorretos" mesmo com a senha certa** | Mais de 10 tentativas erradas em 15 minutos a partir do mesmo IP: aguarde 15 minutos. Ou redefina a senha (seção 21). |
| **`create-admin` responde "Já existe administrador"** | Use `reset-password` ou crie o login pelo painel. |
| **`migrate` responde `role "assinaturas_app" does not exist`** | O usuário do banco foi criado com outro nome. Ele precisa se chamar `assinaturas_app`. |
| **`The server does not support SSL connections`** | Existe uma variável `PGSSLMODE` no ambiente. Rode `unset PGSSLMODE` ou acrescente `PGSSLMODE=disable` ao `app.env`. |
| **`TOKEN_ENCRYPTION_KEY precisa ter 64 caracteres hexadecimais`** | A chave no `app.env` está incompleta ou com aspas. Gere com `openssl rand -hex 32`. |
| **Painel não mostra os links ou dá erro de token** | O `TOKEN_ENCRYPTION_KEY` foi trocado depois de gerar links. Restaure o valor original do backup. |
| **Fotos ou documentos não abrem** | `FILE_LINK_SECRET` com menos de 32 caracteres, ou pasta sem permissão. |
| **413 Request Entity Too Large** | O Nginx está com limite menor que 40 MB: confira `client_max_body_size` no arquivo do site. |
| **Câmera não abre no celular** | Sem HTTPS válido; permissão da câmera negada no navegador; ou o link foi aberto dentro do WhatsApp/Instagram — peça para abrir no Chrome ou Safari. |
| **IP da assinatura aparece `127.0.0.1` ou "desconhecido"** | Falta `proxy_set_header X-Real-IP $remote_addr;` no Nginx. |
| **Certbot falha** | O domínio ainda não aponta para a VPS (seção 3) ou a porta 80 está fechada no firewall do provedor. |
| **`git pull` reclama de alterações locais** | Algum arquivo do código foi editado na VPS. Descarte com `git checkout -- .` (as configurações ficam fora da pasta, não se perdem). |
| **Disco cheio** | `df -h /`; reduza `KEEP_DAYS` do backup e instale o `pm2-logrotate` (seção 18.2). |
| **Depois de reiniciar a VPS o site não volta** | O passo `pm2 startup` + `pm2 save` não foi feito (seção 12). |

## 23. Rodar no seu computador (Docker)

Útil para conhecer o sistema antes de contratar a VPS. Requer Docker, Node.js 22 ou 24 e Bun. No Windows, use o terminal do WSL.

```bash
# 1. Banco (cria o banco "assinaturas" e o usuário "assinaturas_app", senha "senha_local_troque")
docker compose -f vps/docker/docker-compose.local.yml up -d
docker compose -f vps/docker/docker-compose.local.yml ps      # deve aparecer "healthy"

# 2. Pasta de arquivos e configuração
mkdir -p ./storage-local/photos ./storage-local/documents ./storage-local/signature-marks
cat > app.env <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATABASE_URL=postgresql://assinaturas_app:senha_local_troque@127.0.0.1:5432/assinaturas
PRIVATE_STORAGE_ROOT=$(pwd)/storage-local
TOKEN_ENCRYPTION_KEY=$(openssl rand -hex 32)
FILE_LINK_SECRET=$(openssl rand -hex 32)
EOF

# 3. Instalar, preparar e iniciar
bun install
set -a; . ./app.env; set +a
node vps/scripts/manage.mjs migrate
node vps/scripts/manage.mjs create-admin admin@local.test "Administrador"
bun run build:vps
node --env-file=app.env .output/server/worker.mjs
```

Abra `http://localhost:3000/auth` no Chrome ou Edge (eles aceitam o login em `localhost` mesmo sem HTTPS).

Para testar no celular, a câmera exige HTTPS: use um túnel, por exemplo `cloudflared tunnel --url http://localhost:3000` ou `ngrok http 3000`, e abra no celular o endereço `https://...` exibido.

```bash
docker compose -f vps/docker/docker-compose.local.yml stop      # parar o banco
docker compose -f vps/docker/docker-compose.local.yml down -v   # APAGA o banco local
```

`app.env` e `storage-local/` já estão no `.gitignore`.

## 24. Referência rápida

**Comandos de administração** (como `assinaturas`, dentro de `/opt/assinaturas/app`, depois de `set -a; . /opt/assinaturas/app.env; set +a`):

| Comando | O que faz |
| --- | --- |
| `node vps/scripts/manage.mjs migrate` | cria ou atualiza as tabelas; pode ser repetido |
| `node vps/scripts/manage.mjs create-admin EMAIL "NOME"` | cria o primeiro administrador (superadmin) |
| `node vps/scripts/manage.mjs reset-password EMAIL` | define nova senha e desconecta o login |
| `node vps/scripts/manage.mjs cleanup` | apaga sessões vencidas e tentativas antigas |
| `sudo bash vps/scripts/backup.sh` | backup do banco, dos arquivos e do `app.env` |

**Arquivos prontos no repositório:**

| Arquivo | Uso |
| --- | --- |
| `vps/deploy/app.env.example` | modelo do `app.env` |
| `vps/deploy/ecosystem.config.cjs` | configuração do PM2 |
| `vps/deploy/nginx-assinaturas.conf` | site do Nginx |
| `vps/scripts/backup.sh` | backup |
| `vps/scripts/manage.mjs` | comandos de administração |
| `vps/migrations/*.sql` | estrutura do banco (aplicada pelo `migrate`) |
| `vps/docker/docker-compose.local.yml` | PostgreSQL para teste no computador |

**Portas:** 22 (SSH), 80 e 443 (Nginx) abertas; 3000 (aplicação) e 5432 (banco) só dentro da VPS.

**Limites:** documento de até 10 MB; 20 MB por solicitação; até 10 documentos por solicitação; foto de até 2 MB (o celular já reduz antes de enviar); importação de até 1.000 clientes por arquivo CSV de até 2 MB; senha de 12 a 128 caracteres.
