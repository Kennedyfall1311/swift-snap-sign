#!/usr/bin/env bash
# Backup completo: banco, arquivos (fotos, documentos, assinaturas) e app.env. Execute como root.
# Uso: sudo bash /opt/assinaturas/app/vps/scripts/backup.sh
# Variáveis opcionais: BACKUP_DIR, DB_NAME, STORAGE_DIR, ENV_FILE, KEEP_DAYS.
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/assinaturas}"
DB_NAME="${DB_NAME:-assinaturas}"
STORAGE_DIR="${STORAGE_DIR:-/var/lib/assinaturas}"
ENV_FILE="${ENV_FILE:-/opt/assinaturas/app.env}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date +%F-%H%M)"

mkdir -p "$BACKUP_DIR"
# O banco é gravado pelo usuário postgres; os demais arquivos, por quem executa o script.
if [ "$(id -u)" = "0" ]; then
  runuser -u postgres -- pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/banco-$STAMP.dump"
else
  pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/banco-$STAMP.dump"
fi
tar -C "$(dirname "$STORAGE_DIR")" -czf "$BACKUP_DIR/arquivos-$STAMP.tar.gz" "$(basename "$STORAGE_DIR")"
cp "$ENV_FILE" "$BACKUP_DIR/app-$STAMP.env"
chmod 0600 "$BACKUP_DIR"/*

# Apaga backups antigos.
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'banco-*.dump' -o -name 'arquivos-*.tar.gz' -o -name 'app-*.env' \) -mtime "+$KEEP_DAYS" -delete

echo "Backup concluído em $BACKUP_DIR:"
ls -lh "$BACKUP_DIR" | grep "$STAMP"
