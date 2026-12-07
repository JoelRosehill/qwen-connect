import { randomBytes, createHash, timingSafeEqual,createPublicKey } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {keyPair,privateRead,privateWrite,verifyRequest,signJob} from '../qwen-connect-client/security.mjs';
import {webSearch,fetchUrl,githubSearch} from './web-tools.mjs';
import {createSkills} from './skills.mjs';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const hash=s=>createHash('sha256').update(s).digest('hex');
const now=()=>Date.now();
const uid=prefix=>prefix+randomBytes(12).toString('hex');
// Tools marked server:true run on the inference server (internet access). The rest run on the selected computer.
const tools=[
 {type:'function',function:{name:'run',description:'Execute a command on the selected computer using its reported shell: PowerShell on Windows, Bash on macOS/Linux. On Unix use sudo -n only if root access is enabled. Commands run automatically; output is bounded.',parameters:{type:'object',properties:{command:{type:'string'},cwd:{type:'string'},timeout_ms:{type:'integer',minimum:1000,maximum:600000}},required:['command']}}},
 {type:'function',function:{name:'read_file',description:'Read a UTF-8 file from the selected computer.',parameters:{type:'object',properties:{path:{type:'string'},max_chars:{type:'integer',maximum:16000}},required:['path']}}},
 {type:'function',function:{name:'write_file',description:'Write a UTF-8 file on the selected computer, creating its parent folders.',parameters:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}}},
 {type:'function',function:{name:'system_info',description:'Get the selected computer identity, user, working directory and sudo status.',parameters:{type:'object',properties:{}}}},
 {type:'function',server:true,function:{name:'web_search',description:'Search the public internet and get a ranked list of result titles, URLs and snippets. Use this to find current information, documentation, downloads or answers you do not already know. Runs on the server, not the selected computer.',parameters:{type:'object',properties:{query:{type:'string'},limit:{type:'integer',minimum:1,maximum:15}},required:['query']}}},
 {type:'function',server:true,function:{name:'fetch_url',description:'Fetch a public web page or text/JSON resource and return its readable text (HTML is stripped to text). Use after web_search to read a result, or to read a known URL. Runs on the server.',parameters:{type:'object',properties:{url:{type:'string'},max_chars:{type:'integer',minimum:500,maximum:16000}},required:['url']}}},
 {type:'function',server:true,function:{name:'github_search',description:'Find tools and code on GitHub. Give a topic (e.g. "subdomain enumeration") or an exact owner/repo (e.g. "sqlmapproject/sqlmap"). Returns top repositories with stars, description, and DIRECT latest-release download URLs. Best way to locate a pentest tool and get a URL for download_file. Runs on the server.',parameters:{type:'object',properties:{query:{type:'string'},limit:{type:'integer',minimum:1,maximum:8}},required:['query']}}},
 {type:'function',function:{name:'download_file',description:'Download a file from a public URL onto the SELECTED COMPUTER and save it to a path there. Use for installers, archives or any binary the user wants on their computer. The download happens on the selected computer.',parameters:{type:'object',properties:{url:{type:'string'},path:{type:'string',description:'Absolute destination path on the selected computer.'}},required:['url','path']}}}
];
const serverTools=new Set(tools.filter(t=>t.function.server||t.server).map(t=>t.function.name));
// download_file is executed as a shell command on the selected computer, chosen by its platform.
function downloadArgs(identity,args){
 const url=String(args.url||''),path=String(args.path||'');
 if(!/^https?:\/\//i.test(url))throw Object.assign(new Error('download_file needs an http or https URL.'),{status:400});
 if(!path)throw Object.assign(new Error('download_file needs a destination path.'),{status:400});
 const windows=/^win/i.test(identity.platform||'')||/windows/i.test(identity.os||'');
 if(windows){const u=url.replace(/`/g,'``').replace(/"/g,'`"'),p=path.replace(/`/g,'``').replace(/"/g,'`"');
  return {command:`$ErrorActionPreference='Stop';New-Item -ItemType Directory -Force -Path (Split-Path -Parent "${p}")|Out-Null;curl.exe -fL --retry 3 -o "${p}" "${u}";if($LASTEXITCODE -ne 0){Invoke-WebRequest -Uri "${u}" -OutFile "${p}"};"Saved "+((Get-Item "${p}").Length)+" bytes to ${p}"`,timeout_ms:600000};}
 const u=url.replace(/'/g,`'\\''`),p=path.replace(/'/g,`'\\''`);
 return {command:`mkdir -p "$(dirname '${p}')" && curl -fL --retry 3 -o '${p}' '${u}' && echo "Saved $(wc -c <'${p}') bytes to ${p}"`,timeout_ms:600000};
}
// One compact line per tool call for the durable progress log.
function logArgs(name,a){
 if(name==='run')return String(a.command||'').replace(/\s+/g,' ').slice(0,90);
 if(name==='web_search'||name==='github_search')return JSON.stringify(a.query||'');
 if(name==='skill_search')return JSON.stringify(a.query||'');
 if(name==='skill_save'||name==='skill_get'||name==='skill_delete')return JSON.stringify(a.name||'');
 if(name==='download_file')return `${a.url} -> ${a.path}`;
 if(a.url)return String(a.url).slice(0,90);
 if(a.path)return String(a.path).slice(0,90);
 return '';
}

// --- Message queue, autonomous goal mode, and working-memory rails ---
const AUTO_CAP_MAX=500, QUEUE_MAX=20;
export function autopilotState(s){
 if(!Array.isArray(s.queue))s.queue=[];
 if(!s.auto||typeof s.auto!=='object')s.auto={on:false,met:false,status:null,summary:'',steps:0,cap:50,goal:''};
 if(typeof s.paused!=='boolean')s.paused=false;
 if(s.scratch&&typeof s.scratch!=='object')s.scratch=null;
 return s;
}
export function goalPrompt(s){
 return `[Autonomous goal mode - step ${s.auto.steps+1} of at most ${s.auto.cap}] Goal: ${s.auto.goal}\nReview your working memory and what is already done, then take the next concrete step toward the goal with your tools. Do not ask the user anything; decide and proceed. Avoid irreversible or destructive actions unless the goal explicitly authorizes them. When the goal is fully achieved and verified, call goal_complete with status "done". If you truly cannot continue without the user, call goal_complete with status "blocked". Keep your plan current with the plan tool.`;
}
export function nextInput(s){
 autopilotState(s);
 if(s.paused)return null;
 if(s.queue.length)return {kind:'queue',text:s.queue[0]};
 if(s.auto.on&&!s.auto.met&&s.auto.steps<s.auto.cap)return {kind:'goal',text:goalPrompt(s)};
 return null;
}
export function renderScratch(sc){
 if(!sc)return '';
 const steps=(sc.steps||[]).map(x=>`  [${x.done?'x':' '}] ${x.step}`).join('\n');
 const facts=(sc.facts||[]).map(f=>`  - ${f}`).join('\n');
 return `${sc.goal?'Task: '+sc.goal+'\n':''}${steps?'Steps:\n'+steps+'\n':''}${facts?'Facts:\n'+facts:''}`.slice(0,1800);
}
// plan and goal_complete mutate session state directly; split out so the logic is unit-testable.
export function sessionTool(s,name,args){
 autopilotState(s);const a=args||{};
 if(name==='goal_complete'){s.auto.met=true;s.auto.status=a.status==='blocked'?'blocked':'done';s.auto.summary=String(a.summary||'').slice(0,2000);return 'Goal marked '+s.auto.status+(s.auto.summary?': '+s.auto.summary:'')+'. Autonomous mode will stop.';}
 if(name==='plan'){s.scratch={goal:String(a.goal||(s.scratch&&s.scratch.goal)||'').slice(0,400),steps:Array.isArray(a.steps)?a.steps.slice(0,30).map(x=>({step:String((x&&(x.step||x.text))||'').slice(0,200),done:!!(x&&x.done)})):((s.scratch&&s.scratch.steps)||[]),facts:Array.isArray(a.facts)?a.facts.slice(0,30).map(f=>String(f).slice(0,300)):((s.scratch&&s.scratch.facts)||[]),updated:now()};const d=s.scratch.steps.filter(x=>x.done).length;return 'Plan saved: '+d+'/'+s.scratch.steps.length+' steps done.';}
 return null;
}
const PLAN_TOOL={type:'function',server:true,function:{name:'plan',description:'Record or update your working plan for the CURRENT task so you never lose track across steps, even in a long task. Give the goal, the ordered steps (mark which are done), and key facts you learned (paths, values, decisions, errors). Call it when you start a multi-step task and whenever a step completes or a fact changes. This is your memory; keep it current.',parameters:{type:'object',properties:{goal:{type:'string'},steps:{type:'array',items:{type:'object',properties:{step:{type:'string'},done:{type:'boolean'}}}},facts:{type:'array',items:{type:'string'}}}}}};
const GOAL_TOOL={type:'function',server:true,function:{name:'goal_complete',description:'Call ONLY in autonomous goal mode: when the session goal is fully achieved and verified (status "done"), or when you cannot proceed without the user (status "blocked"). Give a short summary. After calling it, stop.',parameters:{type:'object',properties:{status:{type:'string',enum:['done','blocked']},summary:{type:'string'}},required:['summary']}}};

export function createRemoteComputers({runtime,model,ollama,numCtx=12288,ensureBackend,json,body,startModel,modelStatus,hostBusy}){
 const hubKeyFile=join(runtime,'hub-signing-key.json');const hubKeys=existsSync(hubKeyFile)?privateRead(hubKeyFile):keyPair();if(!existsSync(hubKeyFile))privateWrite(hubKeyFile,hubKeys);
 const devicesFile=join(runtime,'devices.json'), chatDir=join(runtime,'remote-chats');mkdirSync(chatDir,{recursive:true});
 // Persistent, cross-session skill store (reusable playbooks the model writes for itself).
 const skills=createSkills({runtime});
 const devices=new Map((existsSync(devicesFile)?JSON.parse(readFileSync(devicesFile,'utf8')):[]).map(d=>[d.id,d]));
 const pairings=new Map(),polls=new Map(),queues=new Map(),jobs=new Map(),chats=new Map(),controllers=new Map(),runs=new Map(),pairAttempts=new Map(),nonces=new Map();
 let active=null,lastSaved=0;
 for(const name of readdirSync(chatDir)){if(/^ses_[a-f0-9]+\.json$/.test(name)){try{const s=JSON.parse(readFileSync(join(chatDir,name),'utf8'));s.busy=false;chats.set(s.id,s);}catch{}}}
 const saveDevices=()=>{writeFileSync(devicesFile,JSON.stringify([...devices.values()],null,2));lastSaved=now();};
 const saveChat=s=>{s.time.updated=now();writeFileSync(join(chatDir,s.id+'.json'),JSON.stringify(s));};
 const online=d=>!d.revokedAt&&now()-(d.lastSeen||0)<45000;
 const publicDevice=d=>({id:d.id,name:d.name,online:online(d),lastSeen:d.lastSeen,createdAt:d.createdAt,revokedAt:d.revokedAt,protocol:d.publicKey?2:1,egress:d.egress||{mode:'off'},info:d.info||{}});
 const deviceFor=id=>{const d=devices.get(id);if(!d||d.revokedAt)throw fail(404,'Computer not found or access revoked.');return d;};
 function authenticate(req){
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');const m=token.match(/^qwc_(dev_[a-f0-9]{24})\.([A-Za-z0-9_-]{48,})$/);
  if(!m)throw fail(401,'Device credential required.');const d=devices.get(m[1]);
  if(!d||d.revokedAt||!timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(d.tokenHash,'hex')))throw fail(401,'Device credential invalid or revoked.');
  return d;
 }
 function verifyDevice(req,d,path,data){if(!d.publicKey)return;let seen=nonces.get(d.id);if(!seen){seen=new Map();nonces.set(d.id,seen);}if(!verifyRequest(path,data,req.headers,d.publicKey,seen))throw fail(401,'Device signature invalid, expired, or replayed. Check the computer clock.');}
 function publicKey(value){try{if(typeof value!=='string'||value.length>1024||createPublicKey(value).asymmetricKeyType!=='ed25519')throw 0;return value;}catch{throw fail(400,'An Ed25519 device key is required.');}}
 function flush(id){const p=polls.get(id),q=queues.get(id)||[];if(!p||!q.length)return;polls.delete(id);clearTimeout(p.timer);const device=devices.get(id);json(p.res,200,{jobs:q.splice(0,4).map(job=>device?.publicKey?signJob(job,id,hubKeys.privateKey):job)});}
 function enqueue(id,item){const q=queues.get(id)||[];q.push(item);queues.set(id,q);flush(id);}
 function rpc(device,sessionId,name,args,signal){
  if(!online(device))return Promise.reject(fail(503,'The selected computer is offline.'));
  if(signal.aborted)return Promise.reject(fail(409,'Task canceled.'));
  const id=uid('job_'),timeout=name==='run'?Math.min(Math.max(Number(args.timeout_ms)||120000,1000),600000)+20000:30000;
  return new Promise((resolve,reject)=>{
   const cancel=()=>{const job=jobs.get(id);if(!job)return;jobs.delete(id);clearTimeout(job.timer);signal.removeEventListener('abort',cancel);queues.set(device.id,(queues.get(device.id)||[]).filter(j=>j.id!==id));enqueue(device.id,{id:uid('cancel_'),kind:'cancel',target:id});reject(fail(409,'Task canceled or command timed out.'));};
   const timer=setTimeout(()=>{cancel();},timeout);timer.unref();
   jobs.set(id,{id,deviceId:device.id,sessionId,resolve,reject,timer,cancel,signal});signal.addEventListener('abort',cancel,{once:true});
   enqueue(device.id,{id,kind:'execute',name,args});
  });
 }
 async function abortSession(id){controllers.get(id)?.abort();await runs.get(id);}
 async function runSession(s,text,{synthetic=false}={}){
  autopilotState(s);
  const device=deviceFor(s.deviceId),controller=new AbortController();controllers.set(s.id,controller);
  // A real user turn starts a new task: clear the working-memory rails. Autonomous goal steps keep it.
  if(!synthetic)s.scratch=null;
  const user={info:{id:uid('msg_'),role:'user'},parts:[{type:'text',text,...(synthetic?{synthetic:true}:{})}]};s.messages.push(user);s.transcript.push({role:'user',content:text});saveChat(s);
  const identity=device.info||{};
  const system=`You are a computer assistant controlling the selected remote computer. The run, read_file, write_file, download_file and system_info tools execute ONLY on that computer. The web_search and fetch_url tools run on the inference server and reach the public internet. Computer: ${device.name}. OS: ${identity.os||'Linux'}. User: ${identity.username||'unknown'}. Home: ${identity.home||'unknown'}. Working directory: ${identity.cwd||identity.home||'/tmp'}. Shell: ${identity.shell||'Bash'}. Privilege mode: ${identity.mode||'legacy'}; elevated process: ${identity.elevated?'yes':'no'}; passwordless sudo on Unix: ${identity.sudoReady?'enabled':'not enabled'}. Use PowerShell syntax on Windows and Bash on Unix. Use sudo -n on Unix only when enabled. Standard mode has only the user's existing rights: do not bypass UAC, sudo prompts, macOS privacy controls, or other permission boundaries. Never ask for or store an admin password. Never disclose credentials.

How to work: Break the request into steps and finish all of them before you stop. After each tool result, decide the next step from the PROGRESS SO FAR list and the original request; do not repeat a step already shown there as done. When you need facts you are unsure of (current versions, commands, URLs, errors), call web_search then fetch_url instead of guessing. To find a tool or program and get its download URL, use github_search (give a topic or an exact owner/repo); it returns direct release download links. To put a file on the computer, use download_file with one of those URLs, or git clone the repo on the computer. Verify your work with a tool (list the file, check the version) before reporting success. Do not invent tool results. When every step is done, reply with a short plain summary and no tool call. Require an explicit user request before destructive changes.

Security and pentest work: This computer is the user's own authorized lab (${identity.os||'Linux'}${/kali/i.test(identity.os||'')?' / Kali':''}). For reconnaissance, scanning, enumeration, web testing, exploitation or reporting, use the installed tooling: nmap and its NSE scripts, masscan, nikto, gobuster or ffuf, whatweb, searchsploit, sqlmap, hydra, and msfconsole -q for Metasploit. Install a missing tool with the package manager (apt-get install -y on Kali) before giving up. Work methodically and record as you go: (1) confirm scope and the exact target the user named, (2) recon and port/service discovery, (3) enumerate each service, (4) identify likely vulnerabilities (use web_search + searchsploit for current CVEs and exploits), (5) validate findings with a non-destructive check, (6) write results and raw tool output to a file and summarize them. Only operate against the host the user named; never scan, exploit or pivot to any other host or network. Prefer non-destructive checks; get explicit user confirmation before running an exploit, brute force, or anything that could disrupt a live system. Run long scans with a bounded timeout and report partial results rather than hanging.`;
  const railsOn=process.env.QWEN_RAILS!=='off';
  const extraTools=[];if(railsOn)extraTools.push(PLAN_TOOL);if(s.auto.on&&!s.auto.met)extraTools.push(GOAL_TOOL);
  const apiTools=[...tools,...skills.toolDefs,...extraTools].map(({server,function:fn})=>({type:'function',function:fn}));
  const think=process.env.QWEN_THINK!=='off';
  const MAX_STEPS=Number(process.env.QWEN_MAX_STEPS)||40, HISTORY_BUDGET=22000;
  // A compact, durable log of every action taken for the current request, so the model never loses track even when old turns are trimmed.
  const actionLog=[];
  try{
   await startModel();
   for(let step=0;step<MAX_STEPS;step++){
    if(controller.signal.aborted)throw fail(409,'Task canceled.');
    const assistant={info:{id:uid('msg_'),role:'assistant'},parts:[]};s.messages.push(assistant);saveChat(s);
    // Always anchor on the latest user request; keep the most recent turns that fit the byte budget.
    const request=s.transcript.findLast(m=>m.role==='user');
    const since=request?s.transcript.slice(s.transcript.lastIndexOf(request)+1):s.transcript.slice(-1);
    // Build the prompt. On a transient inference failure we rebuild it smaller so a low-memory GPU can recover.
    const buildMessages=(toolSlice,budget)=>{
     let tail=since.map(m=>m.role==='tool'?{...m,content:String(m.content).slice(0,toolSlice)}:m);
     while(tail.length&&JSON.stringify(tail).length>budget){tail.shift();while(tail.length&&tail[0].role==='tool')tail.shift();}
     const history=request?[request,...tail]:tail;
     const messages=[{role:'system',content:system},{role:'system',content:skills.promptBlock()}];
     if(railsOn)messages.push({role:'system',content:s.scratch&&(s.scratch.goal||(s.scratch.steps&&s.scratch.steps.length))?'WORKING MEMORY - your own running plan for this task. Keep it current with the plan tool as steps finish or facts change.\n'+renderScratch(s.scratch):'For any multi-step task, call the plan tool now to record your goal, steps and key facts, then keep it updated so you never lose the thread.'});
     if(s.auto.on&&!s.auto.met)messages.push({role:'system',content:`AUTONOMOUS GOAL MODE is on. Overall goal: ${s.auto.goal}. Work toward it with your tools; do not ask the user questions. Call goal_complete only when it is fully done and verified, or when blocked. This is step ${s.auto.steps} of at most ${s.auto.cap}.`});
     if(actionLog.length&&tail.length<since.length)messages.push({role:'system',content:'PROGRESS SO FAR (already done this task, do not redo):\n'+actionLog.slice(-40).join('\n')});
     messages.push(...history);
     return messages;
    };
    // Retry inference on a transient failure (the model runner can drop or reload under memory pressure), shrinking context each attempt.
    let data;const plans=[[3000,HISTORY_BUDGET],[1500,14000],[800,9000]];
    for(let attempt=0;;attempt++){
     const [toolSlice,budget]=plans[Math.min(attempt,plans.length-1)];
     try{
      const r=await fetch(ollama+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages:buildMessages(toolSlice,budget),tools:step===MAX_STEPS-1?undefined:apiTools,stream:false,think,keep_alive:-1,options:{num_ctx:numCtx,num_predict:2048,temperature:0.3,top_p:0.9}}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(1200000)])});
      data=await r.json();if(!r.ok||data.error)throw fail(502,data.error||'Qwen inference failed.');
      break;
     }catch(e){
      if(controller.signal.aborted)throw e;
      if(attempt>=4)throw fail(502,'Qwen inference failed after '+(attempt+1)+' attempts: '+(e.message||e));
      console.log(new Date().toISOString(),'inference attempt '+(attempt+1)+' failed ('+(e.message||e)+'); reviving backend and retrying smaller');
      try{await ensureBackend?.();}catch{}
      await new Promise(r=>setTimeout(r,1500));
     }
    }
    const msg=data.message;if(!msg)throw fail(502,'Qwen returned no message.');
    delete msg.thinking; // keep reasoning out of the saved transcript and the next prompt
    if(msg.content)assistant.parts.push({type:'text',text:msg.content});s.transcript.push(msg);saveChat(s);
    const calls=msg.tool_calls||[];if(!calls.length)break;
    for(const call of calls){
     const name=call.function?.name,args=call.function?.arguments||{};
     const part={id:uid('part_'),type:'tool',tool:name,state:{status:'running',input:args,title:name}};assistant.parts.push(part);saveChat(s);
     let output,exit=0;
     try{
      const isSkill=typeof name==='string'&&name.startsWith('skill_');
      const isLocal=name==='plan'||name==='goal_complete';
      if(!isSkill&&!isLocal&&!tools.some(t=>t.function.name===name))throw fail(400,'Unknown tool.');
      if(isLocal){output=sessionTool(s,name,args);}
      else if(serverTools.has(name)||isSkill){output=name==='web_search'?await webSearch(args.query,args.limit):name==='github_search'?await githubSearch(args.query,args.limit):name==='fetch_url'?await fetchUrl(args.url,args.max_chars):await skills.dispatch(name,args);}
      else{const result=await rpc(device,s.id,name==='download_file'?'run':name,name==='download_file'?downloadArgs(identity,args):args,controller.signal);output=typeof result.output==='string'?result.output:JSON.stringify(result);exit=result.exit||0;if(result.error)exit=exit||1;}
      part.state.status=exit?'error':'completed';
     }
     catch(e){if(controller.signal.aborted)throw e;output=e.message;exit=1;part.state.status='error';}
     part.state.output=String(output).slice(0,16000);part.state.metadata={exit};s.transcript.push({role:'tool',tool_name:name,content:`[exit=${exit}]\n`+part.state.output});saveChat(s);
     actionLog.push(`${exit?'FAILED':'done'}: ${name}(${logArgs(name,args)})`);
    }
   }
  }catch(e){
   const last=s.messages.at(-1);const message=controller.signal.aborted?'Task canceled.':e.message;
   if(last?.info.role==='assistant')last.info.error={name:controller.signal.aborted?'MessageAbortedError':'AgentError',data:{message}};
   else s.messages.push({info:{id:uid('msg_'),role:'assistant',error:{data:{message}}},parts:[]});
  }finally{s.busy=false;controllers.delete(s.id);if(active===s.id)active=null;saveChat(s);}
 }
 async function handleDevice(req,res,path){
  if(!path.startsWith('/device/'))return false;
  if(path==='/device/pair'&&req.method==='POST'){
   const ip=req.headers['cf-connecting-ip']||req.socket.remoteAddress;let a=pairAttempts.get(ip)||{n:0,t:now()};if(now()-a.t>600000)a={n:0,t:now()};a.n++;if(pairAttempts.size>10000)pairAttempts.clear();pairAttempts.set(ip,a);if(a.n>8)throw fail(429,'Too many pairing attempts. Wait ten minutes.');
   const data=await body(req,8192),key=hash(String(data.code||'').trim().toUpperCase()),p=pairings.get(key);
   if(!p||p.expires<now())throw fail(401,'Pairing code is invalid, expired, or already used.');
   const deviceKey=data.protocol===2?publicKey(data.publicKey):null;
   const name=String(data.name||'Computer').slice(0,80);pairings.delete(key);pairAttempts.delete(ip);
   const id=uid('dev_'),token='qwc_'+id+'.'+randomBytes(36).toString('base64url');
   const d={id,name,tokenHash:hash(token),...(deviceKey?{publicKey:deviceKey}:{}),createdAt:now(),lastSeen:0,revokedAt:null,info:{}};devices.set(id,d);saveDevices();json(res,200,{id,token,name,serverKey:hubKeys.publicKey,protocol:deviceKey?2:1});return true;
  }
  const d=authenticate(req);
  if(path==='/device/enroll-key'&&req.method==='POST'){
   const data=await body(req,8192),key=publicKey(data.publicKey);if(d.publicKey){verifyDevice(req,d,path,data);if(d.publicKey!==key)throw fail(409,'This device already has a different signing key. Re-pair to replace it.');}else{d.publicKey=key;saveDevices();}json(res,200,{serverKey:hubKeys.publicKey,protocol:2});return true;
  }
  if(path==='/device/poll'&&req.method==='POST'){
   const data=await body(req,8192);verifyDevice(req,d,path,data);d.lastSeen=now();d.info={os:String(data.info?.os||'Linux').slice(0,120),platform:String(data.info?.platform||'linux').slice(0,20),shell:String(data.info?.shell||'Bash').slice(0,30),mode:String(data.info?.mode||'legacy').slice(0,20),network:String(data.info?.network||'https').slice(0,40),elevated:!!data.info?.elevated,username:String(data.info?.username||'').slice(0,100),home:String(data.info?.home||'').slice(0,500),cwd:String(data.info?.cwd||'').slice(0,500),sudoReady:!!data.info?.sudoReady,egress:String(data.info?.egress||'off').slice(0,10),apiPort:Number(data.info?.apiPort)||8790};
   if(now()-lastSaved>30000)saveDevices();
   if(polls.has(d.id)){const old=polls.get(d.id);clearTimeout(old.timer);json(old.res,200,{jobs:[]});polls.delete(d.id);}
   const timer=setTimeout(()=>{polls.delete(d.id);json(res,200,{jobs:[]});},25000);timer.unref();polls.set(d.id,{res,timer});res.on('close',()=>{if(polls.get(d.id)?.res===res){clearTimeout(timer);polls.delete(d.id);}});flush(d.id);return true;
  }
  if(path==='/device/result'&&req.method==='POST'){
   const data=await body(req,196608);verifyDevice(req,d,path,data);const j=jobs.get(data.id);if(!j||j.deviceId!==d.id){json(res,200,{accepted:false});return true;}
   jobs.delete(j.id);clearTimeout(j.timer);j.signal.removeEventListener('abort',j.cancel);j.resolve({output:String(data.output||'').slice(0,16000),exit:Number(data.exit)||0,error:!!data.error});json(res,200,{accepted:true});return true;
  }
  throw fail(404,'Device API endpoint not found.');
 }
 async function handleAdmin(req,res,path){
  if(path==='/api/devices'&&req.method==='GET'){json(res,200,[...devices.values()].filter(d=>!d.revokedAt).map(publicDevice));return true;}
  if(path==='/api/devices/pairing'&&req.method==='POST'){for(const [key,p] of pairings)if(p.expires<now())pairings.delete(key);if(pairings.size>=64)throw fail(429,'Too many unused pairing codes. Wait for one to expire.');const code=randomBytes(12).toString('hex').toUpperCase().match(/.{1,6}/g).join('-'),expires=now()+600000;pairings.set(hash(code),{expires});json(res,200,{code,expires});return true;}
  const egressMatch=path.match(/^\/api\/devices\/(dev_[a-f0-9]{24})\/egress$/);
  if(egressMatch&&req.method==='POST'){
   const d=deviceFor(egressMatch[1]);const data=await body(req);
   const mode=['off','tor','proxy'].includes(data.mode)?data.mode:'off';
   const job={id:uid('egress_'),kind:'egress',mode,wrap:data.wrap!==false};
   if(mode==='proxy'){if(typeof data.proxy!=='string')throw fail(400,'Proxy mode needs a loopback proxy URL.');job.proxy=data.proxy;}
   if(data.port)job.port=Number(data.port);
   d.egress={mode,wrap:job.wrap,...(job.proxy?{proxy:job.proxy}:{}),...(job.port?{port:job.port}:{}),at:now()};saveDevices();
   enqueue(d.id,job);json(res,200,{ok:true,egress:d.egress,online:online(d)});return true;
  }
  const revoke=path.match(/^\/api\/devices\/(dev_[a-f0-9]{24})\/revoke$/);
  if(revoke&&req.method==='POST'){
   const d=deviceFor(revoke[1]);for(const s of chats.values())if(s.deviceId===d.id&&s.busy)await abortSession(s.id);
   flush(d.id);d.revokedAt=now();saveDevices();const p=polls.get(d.id);if(p){clearTimeout(p.timer);json(p.res,401,{error:'Device access revoked.'});polls.delete(d.id);}json(res,200,{ok:true});return true;
  }
  return false;
 }
 async function handleTarget(req,res,path,id){
  if(!id||id==='host')return false;const d=deviceFor(id);
  if(path==='/api/status'&&req.method==='GET'){const shared=await modelStatus();json(res,200,{...shared,backend:online(d),active:active&&chats.get(active)?.deviceId===id?active:null,workspace:d.info?.cwd||'',device:publicDevice(d),target:d.name});return true;}
  if(path==='/api/sessions'&&req.method==='GET'){json(res,200,[...chats.values()].filter(s=>s.deviceId===id).sort((a,b)=>b.time.updated-a.time.updated).map(({id,title,time})=>({id,title,time})));return true;}
  if(path==='/api/sessions'&&req.method==='POST'){const s={id:uid('ses_'),deviceId:id,title:'New chat',time:{created:now(),updated:now()},messages:[],transcript:[],busy:false,queue:[],auto:{on:false,met:false,status:null,summary:'',steps:0,cap:50,goal:''},paused:false,scratch:null};chats.set(s.id,s);saveChat(s);json(res,200,{id:s.id,title:s.title});return true;}
  const m=path.match(/^\/api\/sessions\/(ses_[a-zA-Z0-9]+)(?:\/(prompt|abort|queue|unqueue|clear-queue|goal|resume))?$/);
  if(!m)return false;const s=chats.get(m[1]);if(!s||s.deviceId!==id)throw fail(404,'Conversation not found on this computer.');
  if(req.method==='GET'&&!m[2]){autopilotState(s);json(res,200,{messages:s.messages,state:{type:s.busy?'busy':'idle'},queue:s.queue,paused:s.paused,auto:{on:s.auto.on,met:s.auto.met,status:s.auto.status,summary:s.auto.summary,steps:s.auto.steps,cap:s.auto.cap,goal:s.auto.goal},plan:s.scratch||null});return true;}
  if(req.method==='POST'&&m[2]==='abort'){autopilotState(s);s.paused=true;await abortSession(s.id);saveChat(s);json(res,200,{ok:true,paused:true});return true;}
  if(req.method==='POST'&&m[2]==='queue'){const data=await body(req);if(typeof data.text!=='string'||!data.text.trim()||data.text.length>12000)throw fail(400,'Enter a message under 12,000 characters.');autopilotState(s);if(s.queue.length>=QUEUE_MAX)throw fail(429,'The queue is full ('+QUEUE_MAX+' messages). Let some run first.');s.queue.push(data.text.trim());s.paused=false;saveChat(s);json(res,200,{queue:s.queue});return true;}
  if(req.method==='POST'&&m[2]==='clear-queue'){autopilotState(s);s.queue=[];saveChat(s);json(res,200,{queue:[]});return true;}
  if(req.method==='POST'&&m[2]==='unqueue'){const data=await body(req);autopilotState(s);const i=Number(data.index);if(Number.isInteger(i)&&i>=0&&i<s.queue.length)s.queue.splice(i,1);saveChat(s);json(res,200,{queue:s.queue});return true;}
  if(req.method==='POST'&&m[2]==='goal'){const data=await body(req);const g=String(data.goal||'').trim();if(g.length>4000)throw fail(400,'Keep the goal under 4,000 characters.');autopilotState(s);const cap=Math.min(Math.max(Number(data.cap)||50,1),AUTO_CAP_MAX);s.auto=g?{on:true,met:false,status:null,summary:'',steps:0,cap,goal:g}:{on:false,met:false,status:null,summary:'',steps:0,cap,goal:''};s.paused=false;saveChat(s);json(res,200,{auto:s.auto});return true;}
  if(req.method==='POST'&&m[2]==='resume'){autopilotState(s);s.paused=false;if(s.auto.met)s.auto.on=false;saveChat(s);json(res,200,{ok:true,paused:false});return true;}
  if(req.method==='POST'&&m[2]==='prompt'){
   const data=await body(req);if(typeof data.text!=='string'||!data.text.trim()||data.text.length>12000)throw fail(400,'Enter a message under 12,000 characters.');
   autopilotState(s);s.paused=false;
   if(active||hostBusy())throw fail(409,'Qwen is busy with another task.');if(!online(d))throw fail(503,'The selected computer is offline.');
   active=s.id;s.busy=true;if(s.title==='New chat')s.title=data.text.slice(0,55);saveChat(s);const run=runSession(s,data.text).catch(()=>{});runs.set(s.id,run);run.finally(()=>runs.delete(s.id));json(res,202,{ok:true});return true;
  }
  return false;
 }
 // Autopilot pump: a server-side driver so queued messages and goal steps keep advancing even with no browser open.
 let pumping=false,lastLoadFail=0;
 async function pump(){
  if(pumping)return;pumping=true;
  try{
   if(active||hostBusy())return;
   let pick=null;
   for(const s of chats.values()){autopilotState(s);if(s.busy||s.paused)continue;const d=devices.get(s.deviceId);if(!d||!online(d))continue;const n=nextInput(s);if(n){pick={s,n};break;}}
   if(!pick)return;
   if(Date.now()-lastLoadFail<15000)return; // back off after a failed model load
   try{await startModel();}catch{lastLoadFail=Date.now();return;}
   if(active||hostBusy())return; // re-check after the await
   const {s,n}=pick;autopilotState(s);
   if(s.busy||s.paused||!online(devices.get(s.deviceId)))return;
   let text;
   if(n.kind==='queue')text=s.queue.shift();else{text=goalPrompt(s);s.auto.steps++;}
   active=s.id;s.busy=true;saveChat(s);
   const run=runSession(s,text,{synthetic:n.kind==='goal'}).catch(()=>{});runs.set(s.id,run);run.finally(()=>runs.delete(s.id));
  }finally{pumping=false;}
 }
 const pumpTimer=setInterval(()=>{pump().catch(()=>{});},2500);pumpTimer.unref();

 return {handleDevice,handleAdmin,handleTarget,get busy(){return !!active;},async abortAll(){for(const s of chats.values()){autopilotState(s);if(s.queue.length||s.auto.on){s.paused=true;saveChat(s);}}for(const id of [...controllers.keys()])await abortSession(id);},async shutdown(){clearInterval(pumpTimer);await this.abortAll();for(const p of polls.values()){clearTimeout(p.timer);json(p.res,503,{error:'Server restarting. Reconnect shortly.'});}polls.clear();}};
}
