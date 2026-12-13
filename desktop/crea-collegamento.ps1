# SELF CASTLE - crea il collegamento sul desktop e nel menu Start (Windows).
# Uso piu' semplice: doppio clic su desktop\crea-collegamento.bat (oppure "start.bat collegamento").
# Crea "SELF CASTLE.lnk" sul desktop e nel menu Start: avvia start.bat a finestra ridotta,
# con l'icona del castello. Non richiede privilegi di amministratore e non modifica nient'altro.
#   -SeManca   crea solo i collegamenti che non esistono ancora (usato al primo avvio)
param([switch]$SeManca)
$ErrorActionPreference = "Stop"
try {
    $root = Split-Path -Parent $PSScriptRoot
    $target = Join-Path $root "start.bat"
    $icon = Join-Path $PSScriptRoot "self-castle.ico"
    if (-not (Test-Path -LiteralPath $target)) { throw "start.bat non trovato in $root" }

    # Il desktop puo' essere spostato (OneDrive, altro disco): lo chiediamo a Windows.
    $places = @(
        @{ Name = "desktop";    Dir = [Environment]::GetFolderPath("Desktop") },
        @{ Name = "menu Start"; Dir = [Environment]::GetFolderPath("Programs") }
    )
    $shell = New-Object -ComObject WScript.Shell
    foreach ($p in $places) {
        $dir = $p.Dir
        if (-not $dir) { $dir = Join-Path $env:USERPROFILE "Desktop" }
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        $link = Join-Path $dir "SELF CASTLE.lnk"
        if ($SeManca -and (Test-Path -LiteralPath $link)) { continue }
        $s = $shell.CreateShortcut($link)
        $s.TargetPath = $target
        $s.WorkingDirectory = $root
        if (Test-Path -LiteralPath $icon) { $s.IconLocation = "$icon,0" }
        $s.WindowStyle = 7      # console ridotta a icona: resta visibile la sola finestra dell'app
        $s.Description = "SELF CASTLE - The Knowledge Castle"
        $s.Save()
        if (-not (Test-Path -LiteralPath $link)) { throw "Windows non ha salvato $link" }
        Write-Host "Collegamento creato ($($p.Name)): $link"
    }
    exit 0
} catch {
    Write-Host "[!] Collegamento non creato: $($_.Exception.Message)"
    Write-Host "    In alternativa: tasto destro su start.bat -> Invia a -> Desktop (crea collegamento)."
    exit 1
}
