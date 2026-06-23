# ============================================
# LOOKO - Tout demarrer en une commande
# Usage: .\start.ps1
# ============================================

Write-Host ""
Write-Host "  LOOKO. - Demarrage du studio" -ForegroundColor Red
Write-Host "  =============================" -ForegroundColor DarkGray
Write-Host ""

# --- 1. Demarrer Docker Desktop ---
$dockerRunning = $false
try {
    $null = docker ps 2>$null
    if ($LASTEXITCODE -eq 0) { $dockerRunning = $true }
} catch {}

if (-not $dockerRunning) {
    Write-Host "[1/3] Demarrage de Docker Desktop..." -ForegroundColor Yellow
    Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    
    $timeout = 180
    $elapsed = 0
    while ($elapsed -lt $timeout) {
        Start-Sleep -Seconds 5
        $elapsed += 5
        try {
            $null = docker ps 2>$null
            if ($LASTEXITCODE -eq 0) {
                $dockerRunning = $true
                break
            }
        } catch {}
        Write-Host "  Attente de Docker... ${elapsed}s" -ForegroundColor DarkGray
    }
    
    if (-not $dockerRunning) {
        Write-Host "[ERREUR] Docker non demarre apres ${timeout}s." -ForegroundColor Red
        Write-Host "  Ouvrez Docker Desktop manuellement et relancez ce script." -ForegroundColor Yellow
        exit 1
    }
    Write-Host "[1/3] Docker est pret !" -ForegroundColor Green
} else {
    Write-Host "[1/3] Docker deja en cours." -ForegroundColor Green
}

# --- 2. Demarrer Supabase ---
Write-Host "[2/3] Demarrage de Supabase..." -ForegroundColor Yellow
Push-Location "$PSScriptRoot\apps\database"
npx supabase start
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERREUR] Supabase non demarre." -ForegroundColor Red
    Pop-Location
    exit 1
}
Pop-Location
Write-Host "[2/3] Supabase est pret !" -ForegroundColor Green

# --- 3. Demarrer le serveur Next.js ---
Write-Host "[3/3] Demarrage du serveur dev..." -ForegroundColor Yellow
Push-Location "$PSScriptRoot\apps\web"
Write-Host ""
Write-Host "  Studio: http://localhost:3001" -ForegroundColor Cyan
Write-Host "  Supabase Studio: http://localhost:54323" -ForegroundColor Cyan
Write-Host "  Ctrl+C pour arreter" -ForegroundColor DarkGray
Write-Host ""
pnpm dev
Pop-Location
