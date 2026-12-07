$ErrorActionPreference='Stop'
$appFolder=Join-Path $PSScriptRoot 'outputs\qwen-web'
$runtimeFolder=Join-Path $PSScriptRoot 'work\qwen-web-runtime'
if(Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue){throw 'The web service is already running. Stop it before choosing a different exposure mode.'}
$env:QWEN_TUNNEL='off'
if(-not $env:QWEN_PUBLIC_URL){$env:QWEN_PUBLIC_URL=''}
Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'server.mjs' -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtimeFolder 'server.log') -RedirectStandardError (Join-Path $runtimeFolder 'server-error.log')
Write-Host 'Private server started on 127.0.0.1:8787. Use an authenticated SSH tunnel or Tailscale Serve to reach it.'
