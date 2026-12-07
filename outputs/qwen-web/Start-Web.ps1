$ErrorActionPreference = 'Stop'
$appFolder = $PSScriptRoot
$runtimeFolder = [IO.Path]::GetFullPath((Join-Path $appFolder '..\..\work\qwen-web-runtime'))
$nodeExe = (Get-Command node.exe).Source
$isRunning = $false
try { $response = Invoke-WebRequest 'http://127.0.0.1:8787/' -TimeoutSec 2; $isRunning = $response.StatusCode -eq 200 -and $response.Content.Contains('Computer assistant') } catch {}
if (-not $isRunning) {
  Start-Process -FilePath $nodeExe -ArgumentList 'server.mjs' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtimeFolder 'server.log') -RedirectStandardError (Join-Path $runtimeFolder 'server-error.log')
  Start-Sleep -Seconds 2
}
$chatUrl = 'http://127.0.0.1:8787'
for ($attempt = 0; $attempt -lt 35; $attempt++) {
  $addressFile = Join-Path $runtimeFolder 'public-url.txt'
  if (Test-Path -LiteralPath $addressFile) {
    # The server creates this file empty until the tunnel reports its address
    $address = "$(Get-Content -LiteralPath $addressFile -Raw)".Trim()
    if ($address -match '^https://[a-z0-9-]+\.trycloudflare\.com$') { $chatUrl = $address; break }
  }
  Start-Sleep -Seconds 1
}
Write-Host "Chat address: $chatUrl"
Start-Process $chatUrl
