import {readFileSync,existsSync} from 'node:fs';import {join,resolve,dirname} from 'node:path';import os from 'node:os';import net from 'node:net';
import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath} from 'node:url';
import {privateRead,privateWrite} from './security.mjs';
const exec=promisify(execFile),root=dirname(fileURLToPath(import.meta.url));
const names=['direct','tailscale','tailscale-userspace','wireguard','ssh','tor','proton','warp'];
export function networkProfile(state){const file=join(state,'network.json');return existsSync(file)?privateRead(file):{name:'direct'};}
function validate(p){if(!names.includes(p.name))throw new Error('Unknown routing profile.');if(p.port!==undefined&&(!Number.isInteger(Number(p.port))||Number(p.port)<1024||Number(p.port)>65535))throw new Error('Proxy port must be 1024–65535.');return p;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function interfaceGuard(p){const matches=()=>{const interfaces=os.networkInterfaces();const names=p.interface?[p.interface]:Object.keys(interfaces).filter(n=>/(proton|pvpn|wireguard|^wg\d)/i.test(n));return names.some(n=>interfaces[n]?.some(a=>!a.internal));};if(!matches())throw new Error('No active VPN interface. Configure --interface with the interface from your connected native VPN.');return ()=>{if(!matches())throw new Error('Selected VPN interface is down; Qwen traffic is paused.');};}
async function ready(port,child){for(let n=0;n<100;n++){if(child?.exitCode!==null&&child?.exitCode!==undefined)throw new Error('The network helper exited. Check its installation and authentication.');if(await new Promise(r=>{const s=net.connect({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));s.setTimeout(200,()=>{s.destroy();r(false);});}))return;await sleep(100);}throw new Error('Local proxy did not start on port '+port+'.');}
function child(file,args,extraEnv={}){const p=spawn(file,args,{windowsHide:true,env:{...globalThis.process.env,...extraEnv},stdio:['ignore','ignore','pipe']});p.on('error',()=>{});p.stderr.on('data',()=>{});return p;}
export async function startNetwork(state){
 const p=validate(networkProfile(state));const result={...p,close:async()=>{},privateNetwork:['tailscale','tailscale-userspace','tor'].includes(p.name)};let process;
 try{
  if(p.name==='ssh'){
   if(!p.host||!p.user||!p.identityFile)throw new Error('Configure SSH host, user and identityFile using network.mjs configure ssh.');if(!/^[a-zA-Z0-9_.:-]+$/.test(p.host)||! /^[a-zA-Z0-9_.-]+$/.test(p.user))throw new Error('Invalid SSH host or account.');
   const port=Number(p.port)||1080;process=child(p.executable||'ssh',['-N','-D','127.0.0.1:'+port,'-p',String(Number(p.sshPort)||22),'-i',resolve(p.identityFile),'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-o','UserKnownHostsFile='+resolve(p.knownHostsFile||join(os.homedir(),'.ssh/known_hosts')),p.user+'@'+p.host]);await ready(port,process);result.proxy='socks5h://127.0.0.1:'+port;
  }else if(p.name==='tor'){
   const port=Number(p.port)||9050;const bundled=join(root,'tor',globalThis.process.arch,'tor',processPlatform()==='win32'?'tor.exe':'tor');
   if(p.managed!==false){const executable=p.executable||(existsSync(bundled)?bundled:'tor'),args=['--ClientOnly','1','--SocksPort','127.0.0.1:'+port,'--DataDirectory',join(state,'tor'),'--AvoidDiskWrites','1','--Log','err stderr'],env={};
    if(executable===bundled){const libs=dirname(bundled),data=join(libs,'..','data');if(processPlatform()==='linux')env.LD_LIBRARY_PATH=libs+(globalThis.process.env.LD_LIBRARY_PATH?':'+globalThis.process.env.LD_LIBRARY_PATH:'');if(processPlatform()==='darwin')env.DYLD_LIBRARY_PATH=libs+(globalThis.process.env.DYLD_LIBRARY_PATH?':'+globalThis.process.env.DYLD_LIBRARY_PATH:'');for(const [option,file] of [['--GeoIPFile','geoip'],['--GeoIPv6File','geoip6']])if(existsSync(join(data,file)))args.push(option,join(data,file));}
    process=child(executable,args,env);}await ready(port,process);result.proxy='socks5h://127.0.0.1:'+port;
  }else if(p.name==='tailscale-userspace'){
   if(processPlatform()==='win32')throw new Error('Use installed Tailscale on Windows, or the SSH/Tor standard-user profiles.');
   const port=Number(p.port)||1055,socket=join(state,'tailscaled.sock');process=child(p.daemon||'tailscaled',['--tun=userspace-networking','--state='+join(state,'tailscaled.state'),'--socket='+socket,'--socks5-server=127.0.0.1:'+port]);await ready(port,process);
   const args=['--socket='+socket,'up'];if(p.exitNode)args.push('--exit-node='+p.exitNode);await exec(p.executable||'tailscale',args,{timeout:15000,windowsHide:true});result.proxy='socks5h://127.0.0.1:'+port;
  }else if(p.name==='warp'){
   await ready(Number(p.port)||40000);result.proxy='socks5h://127.0.0.1:'+(Number(p.port)||40000);
  }else if(p.name==='tailscale'){
   const r=await exec(p.executable||'tailscale',['status','--json'],{timeout:7000,windowsHide:true});if(JSON.parse(r.stdout).BackendState!=='Running')throw new Error('Sign in to Tailscale first.');
  }else if(p.name==='wireguard'){
   result.guard=interfaceGuard(p);
  }else if(p.name==='proton'){
   if(p.proxy){result.proxy=p.proxy;await ready(Number(new URL(p.proxy).port));}
   else result.guard=interfaceGuard(p);
  }
  result.close=async()=>{if(process&&!process.killed)process.kill();};return result;
 }catch(e){if(process&&!process.killed)process.kill();throw new Error('Routing '+p.name+': '+e.message);}
}
const processPlatform=()=>globalThis.process.platform;

// --- Secure egress: route the traffic that commands generate through a loopback proxy (bundled Tor by default). ---
// Independent of the control-connection routing profile. Loopback only; no URL credentials.
export function egressConfig(state){const f=join(state,'egress.json');try{return existsSync(f)?privateRead(f):{mode:'off'};}catch{return {mode:'off'};}}
// Proxy env vars understood by curl, wget, git, apt, pip, npm and most CLI tools. no_proxy keeps loopback direct.
export function egressEnv(url){if(!url)return {};const v={http_proxy:url,https_proxy:url,all_proxy:url,HTTP_PROXY:url,HTTPS_PROXY:url,ALL_PROXY:url,no_proxy:'localhost,127.0.0.1,::1',NO_PROXY:'localhost,127.0.0.1,::1'};return v;}
function loopbackSocks(url){const u=new URL(url);const host=u.hostname.replace(/^\[|\]$/g,'');if(!['socks5:','socks5h:','http:'].includes(u.protocol)||!['127.0.0.1','localhost','::1'].includes(host)||u.username||u.password)throw new Error('Egress proxy must be a loopback socks5h/http URL without credentials.');return {host,port:Number(u.port)||(u.protocol==='http:'?8080:9050)};}
export async function startEgress(state){
 const cfg=egressConfig(state);
 if(!cfg||!cfg.mode||cfg.mode==='off')return {mode:'off',proxy:null,wrap:false,close:async()=>{}};
 if(cfg.mode==='proxy'){
  const {port}=loopbackSocks(cfg.proxy);await ready(port);return {mode:'proxy',proxy:cfg.proxy,wrap:!!cfg.wrap,close:async()=>{}};
 }
 if(cfg.mode==='tor'){
  const port=Number(cfg.port)||9062;const bundled=join(root,'tor',globalThis.process.arch,'tor',processPlatform()==='win32'?'tor.exe':'tor');
  const executable=cfg.executable||(existsSync(bundled)?bundled:'tor'),args=['--ClientOnly','1','--SocksPort','127.0.0.1:'+port,'--DataDirectory',join(state,'tor-egress'),'--AvoidDiskWrites','1','--Log','err stderr'],env={};
  if(executable===bundled){const libs=dirname(bundled),data=join(libs,'..','data');if(processPlatform()==='linux')env.LD_LIBRARY_PATH=libs+(globalThis.process.env.LD_LIBRARY_PATH?':'+globalThis.process.env.LD_LIBRARY_PATH:'');if(processPlatform()==='darwin')env.DYLD_LIBRARY_PATH=libs+(globalThis.process.env.DYLD_LIBRARY_PATH?':'+globalThis.process.env.DYLD_LIBRARY_PATH:'');for(const [o,f] of [['--GeoIPFile','geoip'],['--GeoIPv6File','geoip6']])if(existsSync(join(data,f)))args.push(o,join(data,f));}
  const proc=child(executable,args,env);await ready(port,proc);return {mode:'tor',proxy:'socks5h://127.0.0.1:'+port,wrap:cfg.wrap!==false,close:async()=>{if(proc&&!proc.killed)proc.kill();}};
 }
 throw new Error('Unknown egress mode "'+cfg.mode+'".');
}
async function main(){
 const state=process.env.QWEN_CONNECT_STATE||(process.platform==='win32'?join(process.env.LOCALAPPDATA||os.homedir(),'QwenConnect'):join(os.homedir(),'.config/qwen-connect'));
 const [command='status',name,...rest]=process.argv.slice(2),file=join(state,'network.json');
 if(command==='profiles'){console.log(names.join('\n'));return;}
 if(command==='configure'||command==='use'){
  const p={name};for(let i=0;i<rest.length;i+=2){if(!rest[i].startsWith('--')||rest[i+1]===undefined)throw new Error('Options use --name VALUE.');const key=rest[i].slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());p[key]=rest[i+1];}
  if(p.port)p.port=Number(p.port);if(p.managed==='false')p.managed=false;
  validate(p);privateWrite(file,p);console.log('Selected '+name+'. Restart the computer API to use it.');return;
 }
 const p=validate(networkProfile(state));
 if(command==='status'){console.log(JSON.stringify({profile:p.name,free:true,needsExternalSetup:['tailscale','tailscale-userspace','wireguard','ssh','proton','warp'].includes(p.name),setupGuide:join(root,'SECURITY.md')},null,2));return;}
 if(command==='check'){const n=await startNetwork(state);console.log('Profile '+n.name+' is ready. '+(n.proxy?'Only configured applications use its SOCKS5 proxy.':'Native VPN routing follows the operating system configuration.'));await n.close();return;}
 if(command==='enable'){
  if(p.name==='tailscale'){if(!p.exitNode)throw new Error('Configure --exit-node with your own authorized exit node first.');await exec(p.executable||'tailscale',['set','--exit-node='+p.exitNode],{timeout:15000,windowsHide:true});}
  else if(p.name==='warp'){await exec(p.executable||'warp-cli',['mode','proxy'],{timeout:10000,windowsHide:true});await exec(p.executable||'warp-cli',['proxy','port',String(p.port||40000)],{timeout:10000,windowsHide:true});await exec(p.executable||'warp-cli',['connect'],{timeout:15000,windowsHide:true});}
  else if(p.name==='wireguard'){if(!p.config)throw new Error('Configure --config /path/to/your/owned.conf first.');if(process.platform==='win32')await exec(p.executable||'wireguard.exe',['/installtunnelservice',resolve(p.config)],{timeout:30000,windowsHide:true});else await exec('sudo',['-n','wg-quick','up',resolve(p.config)],{timeout:30000});}
  else if(p.name==='proton'){if(process.platform==='linux')await exec(p.executable||'protonvpn',['connect'],{timeout:60000});else throw new Error('Connect the official Proton VPN desktop app using its free plan, then run network.mjs check.');}
  else throw new Error('This profile starts automatically with the API.');console.log('Native connection requested. Run network.mjs check before starting the API.');return;
 }
 if(command==='egress'){
  const file=join(state,'egress.json'),arg=n=>{const i=process.argv.indexOf(n);return i<0?null:process.argv[i+1];};
  if(!name||name==='status'){console.log(JSON.stringify(egressConfig(state),null,2));return;}
  if(name==='off'){privateWrite(file,{mode:'off'});console.log('Secure egress off. Command traffic uses the normal network. Restart the API (or toggle from the controller) to apply.');return;}
  if(name==='tor'){const cfg={mode:'tor',wrap:arg('--wrap')!=='false'};const port=arg('--port');if(port)cfg.port=Number(port);privateWrite(file,cfg);console.log('Secure egress: Tor'+(cfg.wrap?' (wrapped)':'')+'. Restart the API to apply.');return;}
  if(name==='proxy'){const url=arg('--proxy');if(!url)throw new Error('egress proxy needs --proxy socks5h://127.0.0.1:PORT');loopbackSocks(url);const cfg={mode:'proxy',proxy:url,wrap:arg('--wrap')==='true'};privateWrite(file,cfg);console.log('Secure egress: proxy '+url+'. Restart the API to apply.');return;}
  throw new Error('egress sub-commands: status, off, tor [--wrap false] [--port N], proxy --proxy URL [--wrap true]');
 }
 throw new Error('Commands: profiles, configure NAME [--option VALUE], use NAME, status, check, enable');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1;});
