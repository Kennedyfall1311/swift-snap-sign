// Copie para /opt/assinaturas/app/ecosystem.config.cjs (ou use direto: pm2 start vps/deploy/ecosystem.config.cjs).
module.exports = {
  apps: [{
    name: 'assinaturas',
    script: '.output/server/worker.mjs',  // o processo que divide a porta com os demais
    cwd: '/opt/assinaturas/app',
    node_args: '--env-file=/opt/assinaturas/app.env',
    exec_mode: 'cluster',
    instances: 2,              // um processo por vCPU; em VPS de 1 vCPU use 1
    max_memory_restart: '500M',
    kill_timeout: 10000,       // tempo para terminar os pedidos em andamento ao recarregar
    time: true,                // data e hora em cada linha do log
  }],
};
