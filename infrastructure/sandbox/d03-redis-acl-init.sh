#!/bin/sh
set -eu

umask 077
acl_file=/data/d03-users.acl
if [ -e "$acl_file" ]; then
  exit 0
fi

password_hash() {
  printf '%s' "$1" | sha256sum | cut -d ' ' -f 1
}

admin_hash=$(password_hash "$D03_REDIS_ADMIN_PASSWORD")
producer_hash=$(password_hash "$D03_REDIS_PRODUCER_PASSWORD")
worker_hash=$(password_hash "$D03_REDIS_WORKER_PASSWORD")
security_hash=$(password_hash "$D03_REDIS_SECURITY_PASSWORD")

{
  printf 'user default off resetpass resetkeys -@all\n'
  printf 'user d03-redis-admin on #%s ~* +@all\n' "$admin_hash"
  printf 'user d03-producer on #%s resetkeys resetchannels -@all +ping +hello +client|setinfo (+eval +evalsha %%RW~document-ingestion:published:* %%RW~document-ingestion) (+exists +set %%RW~document-ingestion:published:*) (+xadd %%W~document-ingestion)\n' "$producer_hash"
  printf 'user d03-worker on #%s resetkeys resetchannels -@all +ping +hello +client|setinfo +exists +xgroup|create +xpending +xclaim +xreadgroup +xack %%RW~document-ingestion (+eval +evalsha %%RW~document-ingestion-dlq:published:* %%RW~document-ingestion-dlq) (+get +set %%RW~document-ingestion-dlq:published:*) (+xadd %%W~document-ingestion-dlq) (+eval +evalsha %%RW~document-extraction-security-quarantine:published:* %%RW~document-extraction-security-quarantine) (+get +set %%RW~document-extraction-security-quarantine:published:*) (+xadd %%W~document-extraction-security-quarantine)\n' "$worker_hash"
  printf 'user d03-security-operator on #%s resetkeys resetchannels -@all +ping +hello +client|setinfo +xrange +xlen %%R~document-ingestion-dlq %%R~document-extraction-security-quarantine\n' "$security_hash"
} > "$acl_file"

chown redis:redis "$acl_file"
chmod 600 "$acl_file"
