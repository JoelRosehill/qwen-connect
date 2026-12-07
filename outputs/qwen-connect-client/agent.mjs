#!/usr/bin/env node
// Headless Windows/macOS/Linux command API. Inference remains on the hub.
import http from 'node:http';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, open,stat,unlink } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import {privateRead,privateWrite,keyPair,requestHeaders,verifyJob} from './security.mjs';
import {makeTransport,normalizeServer} from './transport.mjs';
import {networkProfile,startNetwork,egressConfig,startEgress,egressEnv} from './network.mjs';

const exec=promisify(execFile), state=process.env.QWEN_CONNECT_STATE||(process.platform==='win32'?join(process.env.LOCALAPPDATA||os.homedir(),'QwenConnect'):join(os.homedir(),'.config/qwen-connect'));
const configPath=join(state,'config.json'), command=process.argv[2]||'serve';
const running=new Map(), canceled=new Map(), results=new Map(),seenJobs=new Map();
const stop=new AbortController();let config,info={},lastConnected=0,quitting=false,startedAt=Date.now(),transport,network;
let egress={mode:'off',proxy:null,wrap:false,close:async()=>{}},egressWrapper=null;
async function which(bin){try{await exec(process.platform==='win32'?'where':'which',[bin],{timeout:3000,windowsHide:true});return bin;}catch{return null;}}
// Optional command wrapper so dynamically-linked tools that ignore proxy env still route through the egress proxy (Linux/macOS).
async function buildWrapper(proxyUrl){
 const u=new URL(proxyUrl),host=u.hostname.replace(/^\[|\]$/g,''),port=Number(u.port);
 const pc=await which('proxychains4')||await which('proxychains');
 if(pc){const conf=join(state,'proxychains-egress.conf');await writeFile(conf,`strict_chain\nproxy_dns\nremote_dns_subnet 224\ntcp_read_time_out 15000\ntcp_connect_time_out 8000\n[ProxyList]\nsocks5 ${host} ${port}\n`);return {file:pc,args:['-q','-f',conf],env:{}};}
 const ts=await which('torsocks');
 if(ts){const conf=join(state,'torsocks-egress.conf');await writeFile(conf,`TorAddress ${host}\nTorPort ${port}\nAllowInbound 0\n`);return {file:ts,args:[],env:{TORSOCKS_CONF_FILE:conf}};}
 return null; // no wrapper available: proxy-aware tools still use the env vars
}
async function applyEgress(){
 try{await egress.close?.();}catch{}
 const cfg=egressConfig(state);
 if(!cfg||!cfg.mode||cfg.mode==='off'){egress={mode:'off',proxy:null,wrap:false,close:async()=>{}};egressWrapper=null;log('Secure egress off; commands use the normal network.');return;}
 try{
  egress=await startEgress(state);
  egressWrapper=(egress.mode!=='off'&&egress.wrap&&process.platform!=='win32'&&egress.proxy)?await buildWrapper(egress.proxy):null;
  log('Secure egress on: '+egress.mode+' via '+egress.proxy+(egressWrapper?' (wrapped: '+egressWrapper.file+')':' (proxy env only)'));
 }catch(e){egress={mode:cfg.mode,proxy:null,wrap:cfg.wrap!==false,close:async()=>{}};egressWrapper=null;log('Secure egress ('+cfg.mode+') failed to start: '+e.message+'. Commands are blocked until it starts or egress is turned off.');}
}
process.umask(0o077);
const log=s=>console.log(new Date().toISOString(),s);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const delay=ms=>new Promise(r=>{const done=()=>{clearTimeout(t);stop.signal.removeEventListener('abort',done);r();};const t=setTimeout(done,ms);stop.signal.addEventListener('abort',done,{once:true});});
const serverUrl=value=>normalizeServer(value,{privateNetwork:network?.privateNetwork||['tailscale','tailscale-userspace','tor'].includes(networkProfile(state).name)});
async function load(){try{return privateRead(configPath);}catch{throw new Error('Not paired or credentials unavailable to this account. Run the Connect launcher.');}}
async function save(value){privateWrite(configPath,value);}
function argument(name){const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1];}
async function askCode(){const {createInterface}=await import('node:readline/promises');const rl=createInterface({input:process.stdin,output:process.stdout});try{return await rl.question('One-use pairing code from the web controller: ');}finally{rl.close();}}
async function request(path,data,timeout=60000){await network?.guard?.();return transport(config.server,path,data,{headers:{Authorization:'Bearer '+config.token,...(config.privateKey?requestHeaders(path,data,config.privateKey):{})},signal:stop.signal,timeout});}
function pathOnClient(p){if(typeof p!=='string'||!p||p.includes('\0'))throw new Error('A valid file path is required.');return resolve(config.cwd,p==='~'?os.homedir():p.startsWith('~/')?join(os.homedir(),p.slice(2)):p);}
function terminate(id){const task=running.get(id);if(!task)return false;task.abort.abort();if(task.child){if(process.platform==='win32'){execFile('taskkill.exe',['/PID',String(task.child.pid),'/T','/F'],{windowsHide:true},()=>{});}else{try{process.kill(-task.child.pid,'SIGTERM');}catch{}task.killTimer=setTimeout(()=>{try{process.kill(-task.child.pid,'SIGKILL');}catch{}},1000);task.killTimer.unref();}}return true;}
const powerShell=join(process.env.SystemRoot||'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
async function identity(){
 let sudoReady=false,elevated=process.getuid?.()===0;
 if(process.platform==='win32'){try{const r=await exec(powerShell,['-NoProfile','-NonInteractive','-Command','([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'],{timeout:5000,windowsHide:true});elevated=r.stdout.trim()==='True';}catch{}}
 else{sudoReady=elevated;if(!sudoReady)try{await exec('sudo',['-n','true'],{timeout:3000});sudoReady=true;}catch{}}
 const user=os.userInfo();info={platform:process.platform,os:`${os.type()} ${os.release()} ${os.arch()}`,hostname:os.hostname(),username:user.username,home:user.homedir,cwd:config.cwd,shell:process.platform==='win32'?'PowerShell':'Bash',sudoReady,elevated,mode:config.mode||'standard',network:network?.name||'direct',egress:egress?.mode||'off',protocol:2,apiPort:config.port};return info;
}
function shell(id,args,task){
 return new Promise((resolveResult,reject)=>{
  if(typeof args.command!=='string'||!args.command.trim()||args.command.length>64000)return reject(new Error('Command must contain 1–64,000 characters.'));
  if(egress.mode!=='off'&&!egress.proxy)return reject(new Error('Secure egress ('+egress.mode+') is on but its proxy is not ready. Wait a moment, or turn egress off to use the normal network.'));
  const timeout=Math.min(Math.max(Number(args.timeout_ms)||120000,1000),600000),cwd=args.cwd?pathOnClient(args.cwd):config.cwd;
  const windows=process.platform==='win32';
  const env={...process.env,HOME:os.homedir(),...(egress.mode!=='off'?egressEnv(egress.proxy):{})};
  let file,spawnArgs;
  if(windows){file=powerShell;spawnArgs=['-NoLogo','-NoProfile','-NonInteractive','-Command',"[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false); "+args.command];}
  else if(egress.mode!=='off'&&egressWrapper){file=egressWrapper.file;spawnArgs=[...egressWrapper.args,'/bin/bash','-lc',args.command];Object.assign(env,egressWrapper.env||{});}
  else{file='/bin/bash';spawnArgs=['-lc',args.command];}
  const child=spawn(file,spawnArgs,{cwd,detached:!windows,windowsHide:true,stdio:['ignore','pipe','pipe'],env});task.child=child;
  let output='',cut=false;const append=chunk=>{if(output.length<16000)output+=chunk.toString().slice(0,16000-output.length);else cut=true;};child.stdout.on('data',append);child.stderr.on('data',append);
  const timer=setTimeout(()=>{task.timedOut=true;terminate(id);},timeout);timer.unref();
  child.once('error',e=>{clearTimeout(timer);clearTimeout(task.killTimer);reject(e);});
  child.once('close',(code,signal)=>{clearTimeout(timer);clearTimeout(task.killTimer);resolveResult({output:output+(cut?'\n[Output truncated]':'')+(task.timedOut?'\n[Command timed out]':task.abort.signal.aborted?'\n[Command canceled]':''),exit:code??(signal?130:1),error:task.abort.signal.aborted||code!==0});});
 });
}
async function execute(id,name,args={}){
 if(!/^[a-zA-Z0-9_-]{8,100}$/.test(id))throw fail(400,'Invalid job ID.');
 if(running.has(id))throw fail(409,'Job is already running.');if(running.size>=4)throw fail(429,'Four jobs are already running.');
 if(canceled.has(id))return {output:'Job canceled before execution.',exit:130,error:true};
 const task={abort:new AbortController()};running.set(id,task);
 try{
  if(name==='run')return await shell(id,args,task);
  if(name==='system_info')return {output:JSON.stringify(await identity(),null,2),exit:0};
  if(name==='read_file'){
   const file=pathOnClient(args.path);if(!(await stat(file)).isFile())throw new Error('Path must be a regular file.');const limit=Math.min(Math.max(Number(args.max_chars)||16000,1),16000),h=await open(file,'r');
   try{const stat=await h.stat();if(!stat.isFile())throw new Error('Path must be a regular file.');const b=Buffer.alloc(limit*4);const {bytesRead}=await h.read(b,0,b.length,0);const text=b.subarray(0,bytesRead).toString('utf8');return {output:text.slice(0,limit)+(stat.size>bytesRead||text.length>limit?'\n[File truncated]':''),exit:0};}finally{await h.close();}
  }
  if(name==='write_file'){
   if(typeof args.content!=='string'||Buffer.byteLength(args.content)>131072)throw new Error('File content must be UTF-8 text under 128 KiB.');const file=pathOnClient(args.path);await mkdir(dirname(file),{recursive:true});if(task.abort.signal.aborted)throw new Error('Job canceled.');await writeFile(file,args.content);return {output:'Wrote '+file,exit:0};
  }
  throw fail(400,'Unknown tool.');
 }catch(e){return {output:e.message,exit:1,error:true};}finally{running.delete(id);}
}
function cancel(id){canceled.set(id,Date.now());for(const [key,t] of canceled)if(Date.now()-t>120000||canceled.size>256)canceled.delete(key);return terminate(id);}
async function deliver(id,result){results.set(id,result);try{await request('/device/result',{id,...result});results.delete(id);}catch(e){if(e.status===401)await shutdown('Pairing revoked.');}}
async function poll(){
 while(!stop.signal.aborted){
  try{
   const data=await request('/device/poll',{info});lastConnected=Date.now();
   for(const job of data.jobs||[]){
    if(!verifyJob(job,config.id,config.serverKey)){log('Rejected an invalid or expired server job.');continue;}
    if(seenJobs.has(job.id))continue;for(const [id,t] of seenJobs)if(Date.now()-t>600000)seenJobs.delete(id);if(seenJobs.size>=4096){log('Replay cache full; refusing extra jobs.');continue;}seenJobs.set(job.id,Date.now());
    if(job.kind==='cancel'){cancel(job.target);continue;}
    if(job.kind==='egress'){try{const cfg={mode:['off','tor','proxy'].includes(job.mode)?job.mode:'off',wrap:job.wrap!==false};if(job.proxy)cfg.proxy=job.proxy;if(job.port)cfg.port=Number(job.port);privateWrite(join(state,'egress.json'),cfg);await applyEgress();log('Egress set to '+cfg.mode+' by the controller.');}catch(e){log('Egress control job failed: '+e.message);}continue;}
    if(job.kind!=='execute'||running.has(job.id)||results.has(job.id))continue;execute(job.id,job.name,job.args).then(result=>deliver(job.id,result)).catch(e=>deliver(job.id,{output:e.message,exit:1,error:true}));}
   for(const [id,result] of [...results])await deliver(id,result);
  }catch(e){if(stop.signal.aborted)break;if(e.status===401){await shutdown('Pairing revoked. Create a new code in the controller and pair again.');break;}log('Connection unavailable; retrying.');if(Date.now()-(lastConnected||startedAt)>90000)for(const id of running.keys())cancel(id);await delay(3000);}
 }
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function body(req){let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>196608)throw fail(413,'Request too large.');}try{return JSON.parse(text||'{}');}catch{throw fail(400,'Invalid JSON.');}}
function authorized(req){const token=Buffer.from((req.headers.authorization||'').replace(/^Bearer /,'')),expected=Buffer.from(config.apiToken);return token.length===expected.length&&timingSafeEqual(token,expected);}
let api;
async function shutdown(message='Stopping computer API.'){
 if(quitting)return;quitting=true;log(message);stop.abort();for(const id of running.keys())cancel(id);api?.close();try{await egress.close?.();}catch{}await network?.close();setTimeout(()=>process.exit(0),1500).unref();
}
async function serve(){
 if(!['linux','darwin','win32'].includes(process.platform))throw new Error('Supported systems: Windows, macOS and Linux.');config=await load();network=await startNetwork(state);transport=makeTransport(network);await applyEgress();config.server=serverUrl(config.server);config.cwd=resolve(config.cwd||os.homedir());config.port=Number(config.port)||8790;
 if(!config.privateKey||!config.serverKey){if(!config.privateKey){Object.assign(config,keyPair());await save(config);}const d=await request('/device/enroll-key',{publicKey:config.publicKey});Object.assign(config,{serverKey:d.serverKey,protocol:2});await save(config);}
 await identity();
 api=http.createServer(async(req,res)=>{
  try{
   if(req.headers.origin||req.headers['sec-fetch-site']==='cross-site')throw fail(403,'Browser requests are not allowed on the local command API.');
   if(!authorized(req))throw fail(401,'Local API bearer key required.');
   if(req.method==='GET'&&req.url==='/v1/health'){json(res,200,{ok:true,info,connected:lastConnected>0&&Date.now()-lastConnected<45000,running:[...running.keys()]});return;}
   if(req.method==='POST'&&req.url==='/v1/execute'){const d=await body(req),id=d.id||'api_'+randomBytes(12).toString('hex');const result=await execute(id,d.name,d.args);json(res,200,{id,...result});return;}
   if(req.method==='POST'&&req.url==='/v1/cancel'){const d=await body(req);json(res,200,{ok:true,running:cancel(String(d.id))});return;}
   if(req.method==='POST'&&req.url==='/v1/stop'){await body(req);json(res,200,{ok:true});setTimeout(()=>shutdown(),50);return;}
   throw fail(404,'Endpoint not found.');
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Computer API request failed.'});}
 });
 api.requestTimeout=30000;api.headersTimeout=10000;
 for(let attempt=0;;attempt++){try{await new Promise((r,j)=>{const bad=e=>{api.off('listening',good);j(e);},good=()=>{api.off('error',bad);r();};api.once('error',bad);api.once('listening',good);api.listen(config.port,'127.0.0.1');});break;}catch(e){if(e.code!=='EADDRINUSE'||attempt>=35)throw e;await delay(1000);}}
 await writeFile(join(state,'service.pid'),String(process.pid));
 log(`Computer API ready on 127.0.0.1:${config.port}; ${network.name} transport to ${config.server}`);
 const timer=setInterval(()=>identity().catch(()=>{}),30000);timer.unref();process.on('SIGTERM',()=>shutdown());process.on('SIGINT',()=>shutdown());await poll();
}
try{
 if(command==='pair'){
  network=await startNetwork(state);transport=makeTransport(network);const server=serverUrl(argument('--server')||''),code=argument('--code')||await askCode(),name=argument('--name')||os.hostname(),keys=keyPair();
  await network.guard?.();const d=await transport(server,'/device/pair',{code,name,protocol:2,publicKey:keys.publicKey},{timeout:60000});if(!d.serverKey)throw new Error('Update the Qwen server before pairing this client.');
  await save({server,id:d.id,name:d.name,token:d.token,...keys,serverKey:d.serverKey,protocol:2,apiToken:randomBytes(32).toString('base64url'),cwd:os.homedir(),port:Number(argument('--port'))||8790,mode:argument('--mode')||'standard'});await network.close();log('Paired '+d.name+'. Private credentials saved.');
 }else if(command==='server'){
  config=await load();config.server=serverUrl(process.argv[3]||'');await save(config);log('Server address updated. Restart the service.');
 }else if(command==='status'||command==='stop'){
  config=await load();const r=await fetch(`http://127.0.0.1:${config.port||8790}/v1/${command==='stop'?'stop':'health'}`,{method:command==='stop'?'POST':'GET',headers:{Authorization:'Bearer '+config.apiToken},signal:AbortSignal.timeout(3000)});if(!r.ok)throw new Error('Local API returned '+r.status);console.log(JSON.stringify(await r.json(),null,2));
 }else if(command==='egress'){
  const file=join(state,'egress.json');
  if(!process.argv[3]||process.argv[3]==='status'){try{console.log(JSON.stringify(egressConfig(state),null,2));}catch{console.log('{\"mode\":\"off\"}');}}
  else if(process.argv[3]==='off'){privateWrite(file,{mode:'off'});log('Secure egress off. Restart the service (or toggle from the controller) to apply.');}
  else if(process.argv[3]==='tor'){const cfg={mode:'tor',wrap:argument('--wrap')!=='false'};const port=argument('--port');if(port)cfg.port=Number(port);privateWrite(file,cfg);log('Secure egress: Tor'+(cfg.wrap?' (wrapped)':'')+'. Restart the service to apply.');}
  else if(process.argv[3]==='proxy'){const url=argument('--proxy');if(!url)throw new Error('egress proxy needs --proxy socks5h://127.0.0.1:PORT');const cfg={mode:'proxy',proxy:url,wrap:argument('--wrap')==='true'};privateWrite(file,cfg);log('Secure egress: proxy '+url+'. Restart the service to apply.');}
  else throw new Error('egress sub-commands: status, off, tor [--wrap false] [--port N], proxy --proxy URL [--wrap true]');
 }else if(command==='mode'){
  const mode=process.argv[3];if(!['standard','admin'].includes(mode))throw new Error('Mode must be standard or admin.');config=await load();config.mode=mode;await save(config);
 }else if(command==='serve')await serve();else throw new Error('Commands: pair --server URL [--name NAME], serve, status, server URL, egress status|off|tor|proxy');
}catch(e){console.error(e.message);await network?.close();process.exitCode=1;}
