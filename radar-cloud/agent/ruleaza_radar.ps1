# Task Windows "Dirijor-Radar-Facebook", de două ori pe zi. Doar citește și trimite lista pe telefon.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $OutputEncoding
$Log = Join-Path $PSScriptRoot 'rulari.log'
$Lock = Join-Path $PSScriptRoot '.lock'
if ((Test-Path $Lock) -and ((Get-Date) - (Get-Item $Lock).LastWriteTime).TotalMinutes -lt 90) { exit 0 }
New-Item -ItemType File -Path $Lock -Force | Out-Null
try { python -X utf8 (Join-Path $PSScriptRoot 'radar_fb.py') ruleaza 2>&1 | Out-File -FilePath $Log -Append -Encoding utf8 }
finally { Remove-Item $Lock -Force -ErrorAction SilentlyContinue }
