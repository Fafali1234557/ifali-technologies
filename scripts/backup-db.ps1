<#
  Backs up the LOCAL development database (in Docker) to a single file in .\backups.

  Usage (from the ifali-sms folder):
    powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1                      # backs up ifali_sms_dev
    powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1 -Database ifali_sms_test

  The file is PostgreSQL's "custom" format (compressed, restorable with scripts\restore-db.ps1).
  Backups contain personal data about children and families: keep them private, never commit
  them (the backups folder is git-ignored), and delete old ones you no longer need.

  Production backups are different: see docs/backup-and-restore.md.
#>
param(
  [string]$Database = "ifali_sms_dev",
  [string]$Container = "ifali-sms-db",
  [string]$User = "ifali"
)
$ErrorActionPreference = "Stop"
if ($Database -notmatch '^[a-z0-9_]+$') { throw "Database name may only contain a-z, 0-9 and _." }

$folder = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\backups"))
New-Item -ItemType Directory -Force $folder | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$file = Join-Path $folder "$Database-$stamp.dump"

# Dump inside the container, then copy the file out (avoids Windows pipes changing the bytes).
docker exec $Container pg_dump -U $User -d $Database --format=custom --no-owner --file=/tmp/backup.dump
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed." }
docker cp "${Container}:/tmp/backup.dump" $file
if ($LASTEXITCODE -ne 0) { throw "Copying the backup out of the container failed." }
docker exec $Container rm -f /tmp/backup.dump | Out-Null

$size = [math]::Round((Get-Item $file).Length / 1KB, 1)
Write-Host "Backup saved: $file ($size KB)"
