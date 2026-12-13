# SELF CASTLE - crea il collegamento sul desktop (Windows).
# Uso: tasto destro su questo file -> "Esegui con PowerShell".
# Crea "SELF CASTLE.lnk" sul desktop: avvia start.bat a finestra ridotta, con l'icona del castello.
# Non richiede privilegi di amministratore e non modifica nient'altro.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root "start.bat"
$icon = Join-Path $PSScriptRoot "self-castle.ico"
if (-not (Test-Path $target)) { Write-Host "start.bat non trovato in $root"; exit 1 }
$desktop = [Environment]::GetFolderPath("Desktop")
$link = Join-Path $desktop "SELF CASTLE.lnk"
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($link)
$s.TargetPath = $target
$s.WorkingDirectory = $root
$s.IconLocation = "$icon,0"
$s.WindowStyle = 7          # ridotta a icona: resta visibile la sola finestra dell'app
$s.Description = "SELF CASTLE - The Knowledge Castle"
$s.Save()
Write-Host "Collegamento creato: $link"
