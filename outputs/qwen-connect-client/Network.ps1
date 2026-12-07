param([Parameter(ValueFromRemainingArguments=$true)][string[]]$NetworkArgs)
$ErrorActionPreference='Stop'
$appFolder=Join-Path $env:LOCALAPPDATA 'QwenConnect\app'
& (Join-Path $appFolder 'bin\node.exe') (Join-Path $appFolder 'network.mjs') @NetworkArgs
exit $LASTEXITCODE
