#!/bin/sh
# Daily cron: 0 2 * * * /opt/smartshop/scripts/backup.sh   (needs postgresql-client; DATABASE_URL in env)
set -e; . /opt/smartshop/.env
mkdir -p /var/backups/smartshop
pg_dump "$DATABASE_URL" | gzip > /var/backups/smartshop/db-$(date +%F).sql.gz
find /var/backups/smartshop -mtime +14 -delete
