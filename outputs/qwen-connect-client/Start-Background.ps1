$ErrorActionPreference = 'Stop'
$appFolder = $PSScriptRoot
$stateFolder = if ($env:QWEN_CONNECT_STATE) { $env:QWEN_CONNECT_STATE } else { Join-Path $env:LOCALAPPDATA 'QwenConnect' }
$env:QWEN_CONNECT_STATE = $stateFolder
$nodePath = Join-Path $appFolder 'bin\node.exe'
$agentPath = Join-Path $appFolder 'agent.mjs'
Start-Process -FilePath $nodePath -ArgumentList @(('"' + $agentPath + '"'),'serve') -WorkingDirectory $appFolder -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stateFolder 'service.log') -RedirectStandardError (Join-Path $stateFolder 'service-error.log')
