import http from 'node:http';
import net from 'node:net';
import { readFileSync, writeFileSync, mkdirSync, openSync, existsSync, createReadStream, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRemoteComputers } from './remote-computers.mjs';

const ROOT=dirname(fileURLToPath(import.meta.url));
const RUNTIME=resolve(ROOT,'../../work/qwen-web-runtime');
mkdirSync(RUNTIME,{recursive:true});
const secret=JSON.parse(readFileSync(join(RUNTIME,'auth.json'),'utf8'));
const MODEL='qwen38-agent', PORT=8787, OC='http://127.0.0.1:4096', OLLAMA='http://127.0.0.1:11434';
// 2080 Ti has ~11 GB; at 24576 ctx the KV cache spills off-GPU and prompt eval runs minutes, tripping ollama's runner timeout. 12288 keeps eval on-GPU and fast.
const NUM_CTX=Number(process.env.QWEN_NUM_CTX)||12288;
const ocAuth='Basic '+Buffer.from('internal:'+secret.internal).toString('base64');
const PROJECT=resolve(ROOT,'../..');
const sessions=new Map(), attempts=new Map(), children=[];
const appSessionsFile=join(RUNTIME,'app-sessions.json');
const appSessions=new Set(existsSync(appSessionsFile)?JSON.parse(readFileSync(appSessionsFile,'utf8')):[]);
let active=null, activeAt=0, phase='stopped', shuttingDown=false, publicUrl='',loadingPromise=null,bridgeRequests=0;
const log=(s)=>console.log(new Date().toISOString(),s);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const error=(status,message)=>Object.assign(new Error(message),{status});
async function upstream(base,path,{method='GET',body,timeout=15000,headers={}}={}) {
  const response=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout)});
  const text=await response.text(); let data; try {data=JSON.parse(text);} catch {data=text;}
  if(!response.ok) throw error(502, typeof data?.error==='string'?data.error:typeof data?.message==='string'?data.message:`Backend returned ${response.status}`);
  return data;
}
const oc=(path,options={})=>upstream(OC,path,{...options,headers:{Authorization:ocAuth,'x-opencode-directory':PROJECT,...options.headers}});
function child(file,args,name,env={}) {
  const fd=openSync(join(RUNTIME,name+'.log'),'a');
  const process=spawn(file,args,{cwd:PROJECT,env:{...globalThis.process.env,...env},windowsHide:true,stdio:['ignore',fd,fd]});
  children.push(process); process.on('error',e=>log(name+': '+e.message));
  process.on('exit',code=>log(name+' exited '+code)); return process;
}
async function ensureOllama(){
  try{await upstream(OLLAMA,'/api/version',{timeout:2000});return;}catch{}
  child(join(process.env.LOCALAPPDATA,'Programs/Ollama/ollama.exe'),['serve'],'ollama', {OLLAMA_HOST:'127.0.0.1:11434'});
  for(let i=0;i<30;i++){await delay(500);try{await upstream(OLLAMA,'/api/version',{timeout:1000});return;}catch{}}
  throw error(503,'Ollama could not start. Open Ollama on the PC and retry.');
}
async function startModel(){
  if(phase==='loading')return loadingPromise;
  if(phase==='running')return;
  if(active)throw error(409,'Finish or stop the current task first.');
  phase='loading';
  // Warm up at the same context size the agent loop uses, so the first real message does not trigger a model reload.
  loadingPromise=(async()=>{try{await ensureOllama(); await upstream(OLLAMA,'/api/generate',{method:'POST',body:{model:MODEL,stream:false,keep_alive:-1,options:{num_ctx:NUM_CTX}},timeout:600000});phase='running';}catch(e){phase='stopped';throw e;}finally{loadingPromise=null;}})();
  return loadingPromise;
}
async function stopModel(){
  if(phase==='loading')throw error(409,'Qwen is still loading. Wait for loading to finish, then stop it.');
  if(phase==='stopping')throw error(409,'Qwen is already stopping.');
  phase='stopping';
  try{
    await remote.abortAll();
    const states=await oc('/session/status').catch(()=>({}));
    const tasks=new Set([active,...Object.entries(states).filter(([,s])=>s.type!=='idle').map(([id])=>id)].filter(Boolean));
    for(const task of tasks)await oc(`/session/${task}/abort`,{method:'POST',body:{}});
    active=null;
    await upstream(OLLAMA,'/api/generate',{method:'POST',body:{model:MODEL,keep_alive:0,stream:false},timeout:120000});phase='stopped';
  }
  catch(e){phase='unknown';throw e;}
}
async function status(){
  let loaded=false, memory=0, gpu=0, backend=false;
  try{const ps=await upstream(OLLAMA,'/api/ps',{timeout:3000});const m=ps.models.find(m=>m.name===MODEL+':latest'||m.name===MODEL);loaded=!!m;memory=m?.size||0;gpu=m?.size_vram||0;}catch{}
  try{backend=!!(await oc('/global/health',{timeout:3000})).healthy;}catch{}
  if(phase!=='loading'&&phase!=='stopping')phase=loaded?'running':'stopped';
  try{const states=await oc('/session/status',{timeout:3000});const task=Object.entries(states).find(([,s])=>s.type!=='idle');if(task)active=task[0];else if(Date.now()-activeAt>3000)active=null;}catch{}
  return {phase,backend,active,globalBusy:remote.busy||bridgeRequests>0||!!active,model:'Qwen 3.8 · 27B · IQ4_XS',context:NUM_CTX,memory,gpu,publicUrl,workspace:PROJECT,hostEgress:hostEgress.mode};
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
async function body(req,limit=32768){let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>limit)throw error(413,'Request is too large.');}try{return JSON.parse(data||'{}');}catch{throw error(400,'Invalid JSON.');}}
function session(req){const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('qwen_session='))?.slice(13);const s=sessions.get(token);if(s&&s.expires>Date.now())return {...s,token};if(token)sessions.delete(token);return null;}
function sameOrigin(req){const origin=req.headers.origin;if(origin&&origin!==publicUrl&&origin!==`https://${req.headers.host}`&&origin!==`http://${req.headers.host}`)throw error(403,'Origin rejected.');if(req.headers['sec-fetch-site']==='cross-site')throw error(403,'Cross-site request rejected.');}
function ip(req){return req.headers['cf-connecting-ip']||req.socket.remoteAddress;}
async function ensureBackend(){await ensureOllama();await upstream(OLLAMA,'/api/generate',{method:'POST',body:{model:MODEL,stream:false,keep_alive:-1,options:{num_ctx:NUM_CTX}},timeout:600000});}
const remote=createRemoteComputers({runtime:RUNTIME,model:MODEL,ollama:OLLAMA,numCtx:NUM_CTX,ensureBackend,json,body,startModel,modelStatus:status,hostBusy:()=>Boolean(active)||phase==='loading'||phase==='stopping'||bridgeRequests>0});
// Secure egress for host (OpenCode) command traffic: route it through a bundled Tor SOCKS proxy. Toggle restarts OpenCode so its shells inherit the proxy env.
const HOST_TOR_DIR=join(ROOT,'bin','tor');
let hostEgress={mode:'off',proxy:null,close:async()=>{}},opencodeChild=null;
function tcpReady(port){return new Promise(r=>{const s=net.connect({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));s.setTimeout(300,()=>{s.destroy();r(false);});});}
function startOpenCode(){
  const env={OPENCODE_CONFIG:join(ROOT,'opencode.json'),OPENCODE_SERVER_USERNAME:'internal',OPENCODE_SERVER_PASSWORD:secret.internal,OPENCODE_GIT_BASH_PATH:'C:\\Program Files\\Git\\bin\\bash.exe',OPENCODE_DISABLE_AUTOUPDATE:'true'};
  if(hostEgress.proxy){const u=hostEgress.proxy;Object.assign(env,{HTTP_PROXY:u,HTTPS_PROXY:u,ALL_PROXY:u,http_proxy:u,https_proxy:u,all_proxy:u,NO_PROXY:'127.0.0.1,localhost,::1',no_proxy:'127.0.0.1,localhost,::1'});}
  opencodeChild=child(join(process.env.APPDATA,'npm/node_modules/opencode-ai/bin/opencode.exe'),['serve','--hostname','127.0.0.1','--port','4096','--pure'],'opencode',env);
}
async function restartOpenCode(){try{opencodeChild?.kill();}catch{}const i=children.indexOf(opencodeChild);if(i>=0)children.splice(i,1);await delay(1500);startOpenCode();await delay(2500);}
async function startHostTor(){
  const exe=join(HOST_TOR_DIR,'tor.exe');if(!existsSync(exe))throw error(503,'Host Tor is not installed (bin/tor/tor.exe missing).');
  const port=9063,data=join(RUNTIME,'tor-host');mkdirSync(data,{recursive:true});
  const args=['--ClientOnly','1','--SocksPort','127.0.0.1:'+port,'--DataDirectory',data,'--AvoidDiskWrites','1','--Log','err stderr'];
  for(const f of ['geoip','geoip6'])if(existsSync(join(HOST_TOR_DIR,'data',f)))args.push(f==='geoip'?'--GeoIPFile':'--GeoIPv6File',join(HOST_TOR_DIR,'data',f));
  const fd=openSync(join(RUNTIME,'tor-host.log'),'a');const proc=spawn(exe,args,{windowsHide:true,stdio:['ignore',fd,fd]});children.push(proc);proc.on('exit',c=>log('host tor exited '+c));
  for(let i=0;i<120;i++){if(proc.exitCode!=null)throw error(503,'Host Tor exited during startup.');if(await tcpReady(port))return {proxy:'socks5h://127.0.0.1:'+port,proc};await delay(500);}
  throw error(504,'Host Tor did not open its SOCKS port.');
}
async function applyHostEgress(mode){
  if(active||remote.busy||bridgeRequests||phase==='loading'||phase==='stopping')throw error(409,'Finish or stop the current task before changing secure egress; it restarts the command backend.');
  if(mode===hostEgress.mode)return;
  if(mode==='tor'){const t=await startHostTor();hostEgress={mode:'tor',proxy:t.proxy,close:async()=>{try{t.proc.kill();}catch{}}};}
  else{try{await hostEgress.close?.();}catch{}hostEgress={mode:'off',proxy:null,close:async()=>{}};}
  await restartOpenCode();log('Host secure egress: '+hostEgress.mode);
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{
    const url=new URL(req.url,'http://localhost');const path=url.pathname;
    if(req.method==='POST')sameOrigin(req);
    if(await remote.handleDevice(req,res,path))return;
    if(path==='/_shutdown'&&req.method==='POST'){
      if(req.headers['x-internal-key']!==secret.internal||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw error(403,'Forbidden');
      json(res,200,{ok:true});setTimeout(shutdown,100);return;
    }
    if(req.method==='GET'&&['/','/app.js','/style.css'].includes(path)){
      const file=path==='/'?'index.html':path.slice(1);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');res.end(readFileSync(join(ROOT,'public',file)));return;
    }
    const clientDownload=/^\/downloads\/qwen-connect-(windows|macos|linux)-(standard|admin)\.zip$/.test(path);
    if(['GET','HEAD'].includes(req.method)&&(clientDownload||['/downloads/qwen-connect-linux-x64.tar.gz','/downloads/qwen-connect-linux-arm64.tar.gz'].includes(path))){
      const name=path.split('/').at(-1),file=join(ROOT,clientDownload?'../clients':'../',name);if(!existsSync(file))throw error(404,'Computer API package is not available.');res.writeHead(200,{'Content-Type':clientDownload?'application/zip':'application/gzip','Content-Length':statSync(file).size,'Content-Disposition':`attachment; filename="${name}"`});if(req.method==='HEAD')res.end();else createReadStream(file).pipe(res);return;
    }
    if(path==='/api/login'&&req.method==='POST'){
      const key=ip(req),now=Date.now(),a=attempts.get(key)||{count:0,start:now};if(now-a.start>600000){a.count=0;a.start=now;}a.count++;attempts.set(key,a);
      if(a.count>8)throw error(429,'Too many login attempts. Try again in 10 minutes.');
      if(attempts.size>10000)attempts.clear();
      const data=await body(req,2048);const password=typeof data.password==='string'?data.password:'';
      const hash=scryptSync(password,secret.salt,64);const valid=timingSafeEqual(hash,Buffer.from(secret.hash,'hex'))&&data.username===secret.username;
      if(!valid){await delay(750);throw error(401,'Username or password is incorrect.');}
      attempts.delete(key);if(sessions.size>=100)sessions.delete(sessions.keys().next().value);
      const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');sessions.set(token,{csrf,expires:now+8*3600000});
      const secure=req.headers['x-forwarded-proto']==='https'||(publicUrl.startsWith('https://')&&req.headers.origin===publicUrl);res.setHeader('Set-Cookie',`qwen_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure?'; Secure':''}`);json(res,200,{csrf,username:secret.username});return;
    }
    const user=session(req);if(!user)throw error(401,'Please sign in.');
    if(req.method==='POST'&&req.headers['x-csrf-token']!==user.csrf)throw error(403,'Session check failed. Refresh and try again.');
    if(await remote.handleAdmin(req,res,path))return;
    if(await remote.handleTarget(req,res,path,req.headers['x-qwen-device']))return;
    if(path==='/api/me'&&req.method==='GET'){json(res,200,{csrf:user.csrf,username:secret.username});return;}
    if(path==='/api/logout'&&req.method==='POST'){sessions.delete(user.token);res.setHeader('Set-Cookie','qwen_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');json(res,200,{ok:true});return;}
    if(path==='/api/status'&&req.method==='GET'){json(res,200,await status());return;}
    if(path==='/api/model/start'&&req.method==='POST'){if(active||remote.busy||phase==='stopping')throw error(409,'Qwen is busy.');startModel().catch(e=>log('Model start: '+e.message));json(res,202,{ok:true,phase});return;}
    if(path==='/api/model/stop'&&req.method==='POST'){await stopModel();json(res,200,{ok:true});return;}
    if(path==='/api/host/egress'&&req.method==='POST'){const d=await body(req);await applyHostEgress(['off','tor'].includes(d.mode)?d.mode:'off');json(res,200,{ok:true,hostEgress:hostEgress.mode});return;}
    if(path==='/api/sessions'&&req.method==='GET'){const list=await oc('/session');json(res,200,list.filter(s=>appSessions.has(s.id)&&!s.parentID).map(s=>({id:s.id,title:s.title,time:s.time})).slice(0,50));return;}
    if(path==='/api/sessions'&&req.method==='POST'){const s=await oc('/session',{method:'POST',body:{title:'New chat'}});appSessions.add(s.id);writeFileSync(appSessionsFile,JSON.stringify([...appSessions]));json(res,200,{id:s.id,title:s.title});return;}
    const match=path.match(/^\/api\/sessions\/(ses_[a-zA-Z0-9]+)(?:\/(prompt|abort))?$/);
    if(match){const id=match[1],action=match[2];if(!appSessions.has(id))throw error(404,'Conversation not found.');
      if(req.method==='GET'&&!action){const [messages,states]=await Promise.all([oc(`/session/${id}/message?limit=100`),oc('/session/status')]);if(active===id&&(!states[id]||states[id].type==='idle'))active=null;json(res,200,{messages,state:states[id]||{type:'idle'}});return;}
      if(req.method==='POST'&&action==='prompt'){
        const data=await body(req);if(typeof data.text!=='string'||!data.text.trim()||data.text.length>12000)throw error(400,'Enter a message under 12,000 characters.');
        if(active||remote.busy||bridgeRequests||phase==='loading'||phase==='stopping')throw error(409,'A task is already running. Stop it or wait for it to finish.');
        if(phase!=='running')throw error(409,'Start Qwen before sending a message.');
        active=id;activeAt=Date.now();
        try{await oc(`/session/${id}/prompt_async`,{method:'POST',body:{agent:'computer',model:{providerID:'qwen-local',modelID:MODEL},parts:[{type:'text',text:data.text}]}});}catch(e){active=null;throw e;}
        json(res,202,{ok:true});return;
      }
      if(req.method==='POST'&&action==='abort'){await oc(`/session/${id}/abort`,{method:'POST',body:{}});if(active===id)active=null;json(res,200,{ok:true});return;}
    }
    throw error(404,'Not found.');
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Something went wrong. Check the server log.'});else res.end();log(`${req.method} ${req.url.split('?')[0]} ${e.status||500}`);}
});
server.requestTimeout=30000;server.headersTimeout=15000;

// Local-only provider bridge. No OpenCode or Ollama API is forwarded publicly.
const bridge=http.createServer(async(req,res)=>{
  let reserved=false;
  try{
    if(req.url==='/v1/models'){const r=await fetch(OLLAMA+'/v1/models');res.writeHead(r.status,{'Content-Type':'application/json'});res.end(await r.text());return;}
    if(req.method!=='POST'||req.url!=='/v1/chat/completions')throw error(404,'Not found');
    const data=await body(req,2*1024*1024);data.model=MODEL;data.think=false;data.reasoning_effort='none';data.keep_alive=-1;
    const cancelled=new AbortController();res.on('close',()=>cancelled.abort());
    while(remote.busy&&!cancelled.signal.aborted)await delay(250);if(cancelled.signal.aborted)return;bridgeRequests++;reserved=true;
    const r=await fetch(OLLAMA+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.any([cancelled.signal,AbortSignal.timeout(1200000)])});
    res.writeHead(r.status,{'Content-Type':r.headers.get('content-type')||'application/json'});
    for await(const chunk of r.body){if(res.destroyed)break;res.write(chunk);}res.end();
  }catch(e){if(!res.headersSent)json(res,e.status||502,{error:e.message});else res.end();}finally{if(reserved)bridgeRequests--;}
});
async function shutdown(){if(shuttingDown)return;shuttingDown=true;log('Stopping web service');await remote.shutdown();try{await hostEgress.close?.();}catch{}try{await stopModel();}catch{}for(const c of children)c.kill();bridge.close();server.close();setTimeout(()=>process.exit(0),1000);}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);

if(process.argv[2]==='stop'){
  try{await fetch('http://127.0.0.1:8787/_shutdown',{method:'POST',headers:{'x-internal-key':secret.internal}});console.log('Web service is stopping.');}catch{console.log('Web service is not running.');}process.exit(0);
}
publicUrl=process.env.QWEN_PUBLIC_URL||'';if(publicUrl){const u=new URL(publicUrl);if(u.protocol!=='https:'||u.origin!==publicUrl)throw new Error('QWEN_PUBLIC_URL must be an HTTPS origin.');}writeFileSync(join(RUNTIME,'public-url.txt'),publicUrl);
await new Promise((r,j)=>bridge.listen(11435,'127.0.0.1',r).once('error',j));
await new Promise((r,j)=>server.listen(PORT,'127.0.0.1',r).once('error',j));
writeFileSync(join(RUNTIME,'service.pid'),String(process.pid));
startOpenCode();
await ensureOllama();
if(process.env.QWEN_TUNNEL!=='off'){
const tunnel=spawn(join(ROOT,'bin/cloudflared.exe'),['tunnel','--url','http://127.0.0.1:8787','--no-autoupdate','--protocol','http2'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
children.push(tunnel);
const tunnelLog=openSync(join(RUNTIME,'tunnel.log'),'a');
const {writeSync}=await import('node:fs');
for(const stream of [tunnel.stdout,tunnel.stderr])stream.on('data',chunk=>{
  writeSync(tunnelLog,chunk);const match=chunk.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if(match){publicUrl=match[0];writeFileSync(join(RUNTIME,'public-url.txt'),publicUrl);writeFileSync(join(ROOT,'Open-Public-Chat.url'),`[InternetShortcut]\r\nURL=${publicUrl}\r\n`);log('Public chat: '+publicUrl);}
});
tunnel.on('error',e=>log('Tunnel failed: '+e.message));
tunnel.on('exit',code=>{log('Tunnel exited '+code);publicUrl='';});
}
log('Chat ready on http://127.0.0.1:8787');
