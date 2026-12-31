# Task Windows "Dirijor-Regizor", la 30 de minute. Pornește agentul Claude doar dacă Marian a aprobat ceva.
$ErrorActionPreference = 'Continue'
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $OutputEncoding
$Proiect = Split-Path $PSScriptRoot -Parent
$Log = Join-Path $PSScriptRoot 'rulari.log'
$Lock = Join-Path $PSScriptRoot '.lock'
function Scrie-Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Out-File -FilePath $Log -Append -Encoding utf8 }
if (Test-Path (Join-Path $Proiect 'operare\STOP')) { exit 3 }
if ((Test-Path $Lock) -and ((Get-Date) - (Get-Item $Lock).LastWriteTime).TotalMinutes -lt 120) { exit 0 }
New-Item -ItemType File -Path $Lock -Force | Out-Null
try {
    Set-Location $Proiect
    python -X utf8 regizor\regizor_cloud.py sincronizeaza 2>&1 | Out-File -FilePath $Log -Append -Encoding utf8
    python -X utf8 regizor\regizor_cloud.py arhiveaza 2>&1 | Out-File -FilePath $Log -Append -Encoding utf8
    python -X utf8 regizor\regizor_cloud.py asteapta 2>&1 | Out-File -FilePath $Log -Append -Encoding utf8
    if ($LASTEXITCODE -ne 10) { exit $LASTEXITCODE }
    $exe = (Get-Command claude -ErrorAction SilentlyContinue).Source
    if (-not $exe) { $exe = Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
    Scrie-Log 'START agent'
    Get-Content (Join-Path $PSScriptRoot 'prompt_agent.md') -Raw -Encoding utf8 | & $exe -p --model sonnet --permission-mode dontAsk `
        --allowedTools 'Read,Glob,Grep,Write(regizor/videouri/**),Edit(regizor/videouri/**),Bash(python regizor/regizor_cloud.py:*)' `
        --output-format text 2>&1 | Out-File -FilePath $Log -Append -Encoding utf8
    Scrie-Log "STOP agent cod=$LASTEXITCODE"
} finally { Remove-Item $Lock -Force -ErrorAction SilentlyContinue }
