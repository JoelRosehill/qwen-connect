param(
 [ValidateSet('Connect','Stop','Status','Uninstall','Network')][string]$Action='Connect',
 [ValidateSet('Standard','Admin')][string]$Mode='Standard',
 [string]$Server='', [string]$Code='', [int]$Port=8790,
 [switch]$NoStartup,[switch]$NoStart
)
$ErrorActionPreference='Stop'
$env:PSModulePath=(Join-Path $PSHOME 'Modules')+';'+(Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules')+';'+(Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WindowsPowerShell\Modules')
$sourceFolder=$PSScriptRoot
$appFolder=if($env:QWEN_CONNECT_APP){$env:QWEN_CONNECT_APP}else{Join-Path $env:LOCALAPPDATA 'QwenConnect\app'}
$stateFolder=if($env:QWEN_CONNECT_STATE){$env:QWEN_CONNECT_STATE}else{Join-Path $env:LOCALAPPDATA 'QwenConnect'}
$env:QWEN_CONNECT_STATE=$stateFolder
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin=([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$taskName='QwenConnect-'+$identity.User.Value
if($Server -match '["\r\n]'){throw 'Invalid server address.'}
if($Mode -eq 'Admin' -and -not $isAdmin -and $Action -in @('Connect','Uninstall')){
 $elevatedArgs=@('-NoProfile','-ExecutionPolicy','Bypass','-File',('"'+$PSCommandPath+'"'),'-Mode','Admin','-Action',$Action)
 if($Server){$elevatedArgs+=@('-Server',('"'+$Server+'"'))};if($Code){$elevatedArgs+=@('-Code',('"'+$Code+'"'))};$elevatedArgs+=@('-Port',[string]$Port)
 if($NoStartup){$elevatedArgs+='-NoStartup'};if($NoStart){$elevatedArgs+='-NoStart'}
 $child=Start-Process -FilePath 'powershell.exe' -ArgumentList $elevatedArgs -Verb RunAs -Wait -PassThru
 exit $child.ExitCode
}
$nodePath=Join-Path $appFolder 'bin\node.exe';$agentPath=Join-Path $appFolder 'agent.mjs'
function Invoke-Agent {param([string[]]$AgentArgs) & $nodePath $agentPath @AgentArgs; if($LASTEXITCODE -ne 0){throw 'Qwen client command failed. See the message above.'}}
if($Action -eq 'Status'){Invoke-Agent -AgentArgs @('status');exit 0}
if($Action -eq 'Stop'){Invoke-Agent -AgentArgs @('stop');Write-Host 'Computer API stopped.';exit 0}
if($Action -eq 'Network'){& $nodePath (Join-Path $appFolder 'network.mjs') status;exit $LASTEXITCODE}
if($Action -eq 'Uninstall'){
 if(Test-Path -LiteralPath $nodePath){& $nodePath $agentPath stop 2>$null}
 Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'QwenConnect' -ErrorAction SilentlyContinue
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($task){if(-not $isAdmin){throw 'Run Uninstall from an Administrator PowerShell to remove the elevated startup task.'};Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}
 $expectedState=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'QwenConnect'))
 if([IO.Path]::GetFullPath($stateFolder) -ne $expectedState -or [IO.Path]::GetFullPath($appFolder) -ne (Join-Path $expectedState 'app')){Write-Warning 'Custom installation retained. Remove its files manually after checking the paths.';exit 0}
 if(Test-Path -LiteralPath $expectedState){Remove-Item -LiteralPath $expectedState -Recurse -Force}
 Write-Host 'Qwen Connect removed. Revoke this computer in the web controller too.';exit 0
}
if($Mode -eq 'Standard' -and $isAdmin){throw 'Run Standard mode from a normal, unelevated session. Use Start-Admin.cmd for elevated mode.'}
New-Item -ItemType Directory -Path (Join-Path $appFolder 'bin'),$stateFolder -Force | Out-Null
if((Test-Path -LiteralPath $nodePath) -and (Test-Path -LiteralPath (Join-Path $stateFolder 'config.json'))){
 try{& $nodePath $agentPath stop 2>$null | Out-Null}catch{}
 $pidFile=Join-Path $stateFolder 'service.pid'
 if(Test-Path -LiteralPath $pidFile){$oldPidText=(Get-Content -LiteralPath $pidFile -Raw).Trim();if($oldPidText -match '^\d+$'){$oldProcess=Get-Process -Id ([int]$oldPidText) -ErrorAction SilentlyContinue;if($oldProcess -and $oldProcess.Path -eq $nodePath){$null=$oldProcess.WaitForExit(6000)}}}
}
$architecture=if($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64'){'arm64'}else{'x64'}
$runtime=Join-Path $sourceFolder "runtimes\$architecture\node.exe"
if(-not(Test-Path -LiteralPath $runtime)){$runtime=Join-Path $sourceFolder 'bin\node.exe'}
if(-not(Test-Path -LiteralPath $runtime)){throw 'Missing runtime. Extract the entire Windows package first.'}
if([IO.Path]::GetFullPath($sourceFolder) -ne [IO.Path]::GetFullPath($appFolder)){
 Copy-Item -LiteralPath $runtime -Destination ($nodePath+'.new') -Force
 Move-Item -LiteralPath ($nodePath+'.new') -Destination $nodePath -Force
 Get-ChildItem -LiteralPath $sourceFolder -File | Where-Object {$_.Extension -in @('.mjs','.md','.ps1')} | Copy-Item -Destination $appFolder -Force
 if(Test-Path -LiteralPath (Join-Path $sourceFolder 'tor')){Copy-Item -LiteralPath (Join-Path $sourceFolder 'tor') -Destination $appFolder -Recurse -Force}
}
if(Test-Path -LiteralPath (Join-Path $stateFolder 'config.json')){
 & $nodePath $agentPath stop 2>$null
 if($Server){Invoke-Agent -AgentArgs @('server',$Server)}
 Invoke-Agent -AgentArgs @('mode',$Mode.ToLowerInvariant())
}else{
 if(-not $Server){$preset=Join-Path $sourceFolder 'server.txt';if(Test-Path -LiteralPath $preset){$Server=(Get-Content -LiteralPath $preset -Raw).Trim()}}
 if(-not $Server){$Server=Read-Host 'Qwen server HTTPS address'}
 $pairArgs=@('pair','--server',$Server,'--mode',$Mode.ToLowerInvariant(),'--port',[string]$Port)
 if($Code){$pairArgs+=@('--code',$Code)}
 Invoke-Agent -AgentArgs $pairArgs
}
if(-not $NoStartup){
 $runner=Join-Path $appFolder 'Start-Background.ps1'
 $startupArgs='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$runner+'"'
 if($Mode -eq 'Admin'){
  $taskAction=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $startupArgs
  $trigger=New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
  $principal=New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Highest
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Remove-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name QwenConnect -ErrorAction SilentlyContinue
 }else{
  if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'Remove the old Admin startup task before switching its persistent installation to Standard mode.'}
  New-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Force | Out-Null
  Set-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name QwenConnect -Value ('powershell.exe '+$startupArgs)
 }
}
if(-not $NoStart){& (Join-Path $appFolder 'Start-Background.ps1')}
Write-Host "Qwen Connect $Mode is installed. Select this computer in the web controller."
