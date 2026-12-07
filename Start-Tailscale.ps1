$ErrorActionPreference='Stop'
$tailscaleCommand=Get-Command tailscale.exe -ErrorAction SilentlyContinue
$tailscalePath=if($tailscaleCommand){$tailscaleCommand.Source}else{Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'}
if(-not(Test-Path -LiteralPath $tailscalePath)){throw 'Install and sign in to the official free Tailscale client first.'}
$tailnet=& $tailscalePath status --json | ConvertFrom-Json
if($LASTEXITCODE -ne 0 -or $tailnet.BackendState -ne 'Running'){throw 'Sign in to Tailscale before starting this profile.'}
$name=([string]$tailnet.Self.DNSName).TrimEnd('.')
if($name -notmatch '^[a-zA-Z0-9.-]+\.ts\.net$'){throw 'No usable private Tailscale hostname was returned.'}
$env:QWEN_PUBLIC_URL='https://'+$name
& $tailscalePath serve --bg http://127.0.0.1:8787
if($LASTEXITCODE -ne 0){throw 'Tailscale Serve needs its one-time tailnet HTTPS setup. Complete the local instruction above.'}
& (Join-Path $PSScriptRoot 'Start-Private.ps1')
Write-Host ('Tailnet controller: '+$env:QWEN_PUBLIC_URL)
