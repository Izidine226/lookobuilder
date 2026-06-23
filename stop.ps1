# ============================================
# LOOKO - Tout arreter en une commande
# Usage: .\stop.ps1
# ============================================

Write-Host ""
Write-Host "  LOOKO. - Arret du studio" -ForegroundColor Red
Write-Host "  ========================" -ForegroundColor DarkGray
Write-Host ""

# --- 1. Arreter Supabase ---
Write-Host "[1/2] Arret de Supabase..." -ForegroundColor Yellow
Push-Location "$PSScriptRoot\apps\database"
npx supabase stop 2>$null
Pop-Location
Write-Host "[1/2] Supabase arrete." -ForegroundColor Green

# --- 2. Arreter Docker Desktop ---
Write-Host "[2/2] Arret de Docker Desktop..." -ForegroundColor Yellow
taskkill /IM "Docker Desktop.exe" /F 2>$null
taskkill /IM "com.docker.backend.exe" /F 2>$null
Write-Host "[2/2] Docker arrete." -ForegroundColor Green

Write-Host ""
Write-Host "  Tout est arrete. A bientot !" -ForegroundColor Cyan
Write-Host ""
