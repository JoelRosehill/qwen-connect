#!/usr/bin/env node
// Headless Linux command API and outbound connector. No model runs on this machine.
import http from 'node:http';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, chmod, open } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const exec=promisify(execFile), state=process.env.QWEN_CONNECT_STATE||join(os.homedir(),'.config/qwen-connect');
const configPath=join(state,'config.json'), command=process.argv[2]||'serve';
const running=new Map(), canceled=new Map(), results=new Map();
const stop=new AbortController();let config,info={},lastConnected=0,quitting=false,startedAt=Date.now();
process.umask(0o077);
const log=s=>console.log(new Date().toISOString(),s);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const delay=ms=>new Promise(r=>{const t=setTimeout(r,ms);stop.signal.addEventListener('abort',()=>{clearTimeout(t);r();},{once:true,signal:AbortSignal.timeout(ms+100)});});
function serverUrl(value){const u=new URL(value);if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw new Error('Use an HTTPS server URL (HTTP is allowed on localhost only).');if(u.username||u.password||u.search||u.hash||u.pathname!=='/')throw new Error('Use the server origin, without a path, password, query, or fragment.');return u.origin;}
async function load(){try{return JSON.parse(await readFile(configPath,'utf8'));}catch{throw new Error('Not paired. Run: ./run.sh pair --server https://YOUR-SERVER');}}
async function save(value){await mkdir(state,{recursive:true,mode:0o700});await chmod(state,0o700);await writeFile(configPath,JSON.stringify(value,null,2)+'\n',{mode:0o600});await chmod(configPath,0o600);}
function argument(name){const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1];}
async function askCode(){const {createInterface}=await import('node:readline/promises');const rl=createInterface({input:process.stdin,output:process.stdout});try{return await rl.question('One-use pairing code from the web controller: ');}finally{rl.close();}}
async function request(path,data,timeout=35000){const r=await fetch(config.server+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.token},body:JSON.stringify(data),signal:AbortSignal.any([stop.signal,AbortSignal.timeout(timeout)])});let result;try{result=await r.json();}catch{throw fail(502,'Server returned an invalid response.');}if(!r.ok)throw fail(r.status,result.error||'Server request failed.');return result;}
function pathOnClient(p){if(typeof p!=='string'||!p||p.includes('\0'))throw new Error('A valid Linux path is required.');return resolve(config.cwd,p==='~'?os.homedir():p.startsWith('~/')?join(os.homedir(),p.slice(2)):p);}
function terminate(id){const task=running.get(id);if(!task)return false;task.abort.abort();if(task.child){try{process.kill(-task.child.pid,'SIGTERM');}catch{}task.killTimer=setTimeout(()=>{try{process.kill(-task.child.pid,'SIGKILL');}catch{}},1000);task.killTimer.unref();}return true;}
async function identity(){let sudoReady=process.getuid?.()===0;try{if(!sudoReady)await exec('sudo',['-n','true'],{timeout:3000});sudoReady=true;}catch{}const user=os.userInfo();info={os:`${os.type()} ${os.release()} ${os.arch()}`,hostname:os.hostname(),username:user.username,home:user.homedir,cwd:config.cwd,sudoReady,apiPort:config.port};return info;}
function shell(id,args,task){
 return new Promise((resolveResult,reject)=>{
  if(typeof args.command!=='string'||!args.command.trim()||args.command.length>64000)return reject(new Error('Command must contain 1–64,000 characters.'));
  const timeout=Math.min(Math.max(Number(args.timeout_ms)||120000,1000),600000),cwd=args.cwd?pathOnClient(args.cwd):config.cwd;
  const child=spawn('/bin/bash',['-lc',args.command],{cwd,detached:true,stdio:['ignore','pipe','pipe'],env:{...process.env,HOME:os.homedir()}});task.child=child;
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
   const limit=Math.min(Math.max(Number(args.max_chars)||16000,1),16000),h=await open(pathOnClient(args.path),'r');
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
   for(const job of data.jobs||[]){if(job.kind==='cancel'){cancel(job.target);continue;}if(job.kind!=='execute'||running.has(job.id)||results.has(job.id))continue;execute(job.id,job.name,job.args).then(result=>deliver(job.id,result)).catch(e=>deliver(job.id,{output:e.message,exit:1,error:true}));}
   for(const [id,result] of [...results])await deliver(id,result);
  }catch(e){if(stop.signal.aborted)break;if(e.status===401){await shutdown('Pairing revoked. Create a new code in the controller and pair again.');break;}log('Connection unavailable; retrying.');if(Date.now()-(lastConnected||startedAt)>90000)for(const id of running.keys())cancel(id);await delay(3000);}
 }
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
async function body(req){let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>196608)throw fail(413,'Request too large.');}try{return JSON.parse(text||'{}');}catch{throw fail(400,'Invalid JSON.');}}
function authorized(req){const token=(req.headers.authorization||'').replace(/^Bearer /,'');return token.length===config.apiToken.length&&timingSafeEqual(Buffer.from(token),Buffer.from(config.apiToken));}
let api;
async function shutdown(message='Stopping Linux API.'){
 if(quitting)return;quitting=true;log(message);stop.abort();for(const id of running.keys())cancel(id);api?.close();setTimeout(()=>process.exit(0),1500).unref();
}
async function serve(){
 if(process.platform!=='linux')throw new Error('This API service is for Linux.');config=await load();config.server=serverUrl(config.server);config.cwd=resolve(config.cwd||os.homedir());config.port=Number(config.port)||8790;await identity();
 api=http.createServer(async(req,res)=>{
  try{
   if(req.headers.origin||req.headers['sec-fetch-site']==='cross-site')throw fail(403,'Browser requests are not allowed on the local command API.');
   if(!authorized(req))throw fail(401,'Local API bearer key required.');
   if(req.method==='GET'&&req.url==='/v1/health'){json(res,200,{ok:true,info,connected:lastConnected>0&&Date.now()-lastConnected<45000,running:[...running.keys()]});return;}
   if(req.method==='POST'&&req.url==='/v1/execute'){const d=await body(req),id=d.id||'api_'+randomBytes(12).toString('hex');const result=await execute(id,d.name,d.args);json(res,200,{id,...result});return;}
   if(req.method==='POST'&&req.url==='/v1/cancel'){const d=await body(req);json(res,200,{ok:true,running:cancel(String(d.id))});return;}
   throw fail(404,'Endpoint not found.');
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Linux API request failed.'});}
 });
 api.requestTimeout=30000;api.headersTimeout=10000;
 await new Promise((r,j)=>api.listen(config.port,'127.0.0.1',r).once('error',j));
 await writeFile(join(state,'service.pid'),String(process.pid));
 log(`Linux API ready on 127.0.0.1:${config.port}; connecting to ${config.server}`);
 const timer=setInterval(()=>identity().catch(()=>{}),30000);timer.unref();process.on('SIGTERM',()=>shutdown());process.on('SIGINT',()=>shutdown());await poll();
}
try{
 if(command==='pair'){
  const server=serverUrl(argument('--server')||''),code=argument('--code')||await askCode(),name=argument('--name')||os.hostname();
  const r=await fetch(server+'/device/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,name}),signal:AbortSignal.timeout(30000)});const d=await r.json();if(!r.ok)throw new Error(d.error||'Pairing failed.');
  await save({server,id:d.id,name:d.name,token:d.token,apiToken:randomBytes(32).toString('base64url'),cwd:os.homedir(),port:8790});log('Paired '+d.name+'. Credentials saved privately. Start with ./run.sh serve.');
 }else if(command==='server'){
  config=await load();config.server=serverUrl(process.argv[3]||'');await save(config);log('Server address updated. Restart the service.');
 }else if(command==='status'){
  config=await load();const r=await fetch(`http://127.0.0.1:${config.port||8790}/v1/health`,{headers:{Authorization:'Bearer '+config.apiToken},signal:AbortSignal.timeout(3000)});console.log(JSON.stringify(await r.json(),null,2));
 }else if(command==='serve')await serve();else throw new Error('Commands: pair --server URL [--name NAME], serve, status, server URL');
}catch(e){console.error(e.message);process.exitCode=1;}
