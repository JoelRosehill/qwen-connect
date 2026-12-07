import {generateKeyPairSync,sign,verify,createHash,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,chmodSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {execFileSync} from 'node:child_process';

const ps=join(process.env.SystemRoot||'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
function dpapi(value,decrypt=false){
 const script=`Add-Type -AssemblyName System.Security; $inputText=[Console]::In.ReadToEnd(); $bytes=${decrypt?'[Convert]::FromBase64String($inputText)':'[Text.Encoding]::UTF8.GetBytes($inputText)'}; $result=[Security.Cryptography.ProtectedData]::${decrypt?'Unprotect':'Protect'}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write(${decrypt?'[Text.Encoding]::UTF8.GetString($result)':'[Convert]::ToBase64String($result)'})`;
 return execFileSync(ps,['-NoProfile','-NonInteractive','-Command',script],{input:value,encoding:'utf8',windowsHide:true,timeout:15000}).trim();
}
export function privateWrite(file,value){
 const dir=dirname(file);mkdirSync(dir,{recursive:true,mode:0o700});
 const data=process.platform==='win32'?{format:'dpapi-current-user',data:dpapi(JSON.stringify(value))}:value;
 const temp=file+'.'+randomBytes(6).toString('hex')+'.tmp';writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600});
 if(process.platform==='win32'){
  // Restrict credentials to the current account and SYSTEM; paths travel over stdin.
  const script='$ErrorActionPreference="Stop"; $p=[Console]::In.ReadToEnd(); $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $acl=New-Object Security.AccessControl.FileSecurity; $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false); $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,"FullControl","Allow"))); $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier("S-1-5-18")),"FullControl","Allow"))); [IO.File]::SetAccessControl($p,$acl)';
  execFileSync(ps,['-NoProfile','-NonInteractive','-Command',script],{input:temp,encoding:'utf8',windowsHide:true,timeout:15000});
 }else{chmodSync(dir,0o700);chmodSync(temp,0o600);}
 renameSync(temp,file);
}
export function privateRead(file){const value=JSON.parse(readFileSync(file,'utf8'));return value.format==='dpapi-current-user'?JSON.parse(dpapi(value.data,true)):value;}
export function keyPair(){const p=generateKeyPairSync('ed25519');return {privateKey:p.privateKey.export({type:'pkcs8',format:'pem'}),publicKey:p.publicKey.export({type:'spki',format:'pem'})};}
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function requestHeaders(path,data,privateKey,time=Date.now(),nonce=randomBytes(16).toString('hex')){
 const canonical=`POST\n${path}\n${time}\n${nonce}\n${digest(JSON.stringify(data))}`;
 return {'x-device-time':String(time),'x-device-nonce':nonce,'x-device-signature':sign(null,Buffer.from(canonical),privateKey).toString('base64url')};
}
export function verifyRequest(path,data,headers,publicKey,seen,now=Date.now()){
 const time=String(headers['x-device-time']||''),nonce=String(headers['x-device-nonce']||''),signature=String(headers['x-device-signature']||'');
 if(!/^\d{13}$/.test(time)||Math.abs(now-Number(time))>120000||!/^[a-f0-9]{32}$/.test(nonce)||seen.has(nonce))return false;
 try{if(!verify(null,Buffer.from(`POST\n${path}\n${time}\n${nonce}\n${digest(JSON.stringify(data))}`),publicKey,Buffer.from(signature,'base64url')))return false;}catch{return false;}
 for(const [key,t] of seen)if(now-t>240000)seen.delete(key);if(seen.size>=4096)return false;seen.set(nonce,now);return true;
}
export function signJob(job,deviceId,privateKey){const payload={...job,deviceId,issuedAt:Date.now(),expiresAt:Date.now()+120000};return {...payload,signature:sign(null,Buffer.from(JSON.stringify(payload)),privateKey).toString('base64url')};}
export function verifyJob(job,deviceId,publicKey,now=Date.now()){
 const {signature,...payload}=job;if(payload.deviceId!==deviceId||payload.expiresAt<now||payload.issuedAt>now+120000||payload.expiresAt-payload.issuedAt>121000)return false;
 try{return verify(null,Buffer.from(JSON.stringify(payload)),publicKey,Buffer.from(signature||'','base64url'));}catch{return false;}
}
