<#
  Restores a backup made by scripts\backup-db.ps1 into a NEW local database, so you can check it
  without touching your working data.

  Usage (from the ifali-sms folder):
    powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File backups\ifali_sms_dev-20261206-120000.dump
    powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File <file> -Target ifali_sms_restored

  It refuses to restore over an existing database. To really replace your development data,
  restore into a new name first, check it, then point DATABASE_URL in .env at that name.
#>
param(
  [Parameter(Mandatory = $true)][string]$File,
  [string]$Target = "ifali_sms_restore_check",
  [string]$Container = "ifali-sms-db",
  [string]$User = "ifali"
)
$ErrorActionPreference = "Stop"
if ($Target -notmatch '^[a-z0-9_]+$') { throw "Target database name may only contain a-z, 0-9 and _." }
if (-not (Test-Path $File)) { throw "Backup file not found: $File" }

$exists = docker exec $Container psql -U $User -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$Target'"
if ($exists -eq "1") { throw "Database '$Target' already exists. Choose another -Target name (nothing was changed)." }

docker cp $File "${Container}:/tmp/restore.dump"
if ($LASTEXITCODE -ne 0) { throw "Copying the backup into the container failed." }

# The restricted role used by Row-Level Security belongs to the server, not to one database,
# so make sure it exists before the restore (docs/adr/0001-multi-tenancy.md).
docker exec $Container psql -U $User -d postgres -v ON_ERROR_STOP=1 -c "DO `$`$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ifali_app') THEN CREATE ROLE ifali_app NOLOGIN NOINHERIT NOBYPASSRLS; END IF; END `$`$;" | Out-Null
docker exec $Container createdb -U $User $Target
if ($LASTEXITCODE -ne 0) { throw "Could not create database '$Target'." }
docker exec $Container pg_restore -U $User -d $Target --no-owner --exit-on-error /tmp/restore.dump
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed. The half-restored database '$Target' can be removed with: docker exec $Container dropdb -U $User $Target" }
docker exec $Container rm -f /tmp/restore.dump | Out-Null

$summary = docker exec $Container psql -U $User -d $Target -tAc "SELECT (SELECT count(*) FROM schools) || ' schools, ' || (SELECT count(*) FROM students) || ' students, ' || (SELECT count(*) FROM payments) || ' payments, ' || (SELECT count(*) FROM _prisma_migrations) || ' migrations'"
Write-Host "Restored into '$Target': $summary"
Write-Host "When you have finished checking it, remove it with: docker exec $Container dropdb -U $User $Target"
