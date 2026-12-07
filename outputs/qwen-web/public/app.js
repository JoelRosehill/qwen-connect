const $=id=>document.getElementById(id);
let target=localStorage.getItem('qwen.target')||'host';
const sessionKey=()=>target==='host'?'qwen.session':'qwen.session.'+target;
let csrf='',current=localStorage.getItem(sessionKey())||'',busy=false,modelState={},lastRender='',polling=false,computers=[],lastDevices=0;
async function api(path,{method='GET',body}={}){const selected=target,global=/^\/(me|login|logout|devices)(\/|$)/.test(path);const r=await fetch('/api'+path,{method,headers:{...(!global?{'X-Qwen-Device':selected}:{}),...(body?{'Content-Type':'application/json'}:{}),...(method!=='GET'?{'X-CSRF-Token':csrf}:{})},body:body?JSON.stringify(body):undefined});const data=await r.json();if(!r.ok){if(r.status===401&&path!=='/login')showLogin();throw new Error(data.error||'Request failed.');}if(!global&&selected!==target)throw new Error('Computer changed.');return data;}
function notice(message){$('notice').textContent=message;$('notice').hidden=!message;}
function showLogin(){$('login-view').hidden=false;$('app-view').hidden=true;csrf='';}
async function showApp(me){csrf=me.csrf;if(me.username){$('account-name').textContent=me.username;$('account-avatar').textContent=me.username[0].toUpperCase();}$('login-view').hidden=true;$('app-view').hidden=false;$('client-platform').value=/Mac/i.test(navigator.platform)?'macos':/Linux/i.test(navigator.platform)?'linux':'windows';updateDownload();await refreshDevices();await refreshList();await refreshStatus();if(current){try{await refreshMessages();}catch{current='';}}}
function updateDownload(){const server=modelState.publicUrl||location.origin,platform=$('client-platform').value,mode=$('client-mode').value,role=mode==='admin'?'Admin':'Standard',osName={windows:'Windows',macos:'macOS',linux:'Linux'}[platform];$('client-download').href='/downloads/qwen-connect-'+platform+'-'+mode+'.zip';$('client-download').textContent='Download '+osName+' · '+role;$('install-command').textContent=platform==='windows'?'.\\Start-'+role+'.cmd -Server '+server:'bash Connect-'+role+(platform==='macos'?'.command':'.sh')+' --server '+server;}
$('client-platform').onchange=updateDownload;$('client-mode').onchange=updateDownload;
$('login-form').addEventListener('submit',async e=>{e.preventDefault();$('login-button').disabled=true;$('login-error').textContent='';try{const me=await api('/login',{method:'POST',body:{username:$('username').value,password:$('password').value}});$('password').value='';await showApp(me);}catch(e){$('login-error').textContent=e.message;}finally{$('login-button').disabled=false;}});
$('logout').onclick=async()=>{try{await api('/logout',{method:'POST'});}finally{showLogin();}};
async function refreshStatus(){modelState=await api('/status');updateDownload();const p=modelState.phase,offline=target!=='host'&&!modelState.backend;const text=offline?'Computer offline':p==='loading'?'Loading Qwen — this can take a few minutes':p==='stopping'?'Stopping Qwen':p==='running'?(modelState.active?'Working on your task':modelState.globalBusy?'Qwen is busy on another computer':'Ready · '+(modelState.target||'This server')):'Model stopped';$('status-text').replaceChildren();const dot=document.createElement('span');dot.className='dot';$('status-text').append(dot,document.createTextNode(text));$('status-text').className=p;$('empty-state').querySelector('.start-hint').hidden=p==='running';$('start-model').disabled=p==='loading'||p==='running'||p==='stopping'||modelState.globalBusy;$('start-model').textContent=p==='loading'?'Loading…':'Start Qwen';$('stop-model').disabled=p==='stopped'||p==='loading'||p==='stopping';$('working-directory').textContent=target==='host'?'OpenCode · This server':'Computer API · '+modelState.target;$('working-directory').title=modelState.workspace||'';$('computer-state').textContent=target==='host'?'Server tools through OpenCode':`${modelState.device?.online?'Online':'Offline'} · ${modelState.device?.info?.username||'Computer'} · ${modelState.device?.info?.elevated?'elevated':modelState.device?.info?.sudoReady?'sudo ready':'standard user'} · ${modelState.device?.protocol===2?'signed':'legacy'}`;$('revoke-computer').hidden=target==='host';renderEgress();if(target==='host'&&!modelState.backend)notice('OpenCode is starting. Please wait a moment.');else if($('notice').textContent==='OpenCode is starting. Please wait a moment.')notice('');updateComposer();if(Date.now()-lastDevices>5000)await refreshDevices();}
function updateComposer(){const ready=modelState.phase==='running'&&modelState.backend;const running=busy||Boolean(modelState.active),anyBusy=running||modelState.globalBusy;const hasText=!!$('prompt').value.trim();$('send').disabled=!hasText;$('queue-btn').disabled=!hasText;const remoteTarget=target!=='host';$('goal-btn').hidden=!remoteTarget;$('queue-btn').hidden=!remoteTarget;if(!remoteTarget)$('goal-form').hidden=true;$('abort').hidden=!running;$('send').hidden=running;$('new-chat').disabled=anyBusy;$('prompt').placeholder=target!=='host'&&modelState.backend===false?'Connect the computer to send a message…':ready?'Message Qwen…':'Start Qwen to send a message…';}
$('start-model').onclick=async()=>{notice('');$('start-model').disabled=true;try{await api('/model/start',{method:'POST'});await refreshStatus();}catch(e){notice(e.message);}};
$('stop-model').onclick=async()=>{notice('');$('stop-model').disabled=true;try{await api('/model/stop',{method:'POST'});busy=false;await refreshStatus();await refreshMessages();}catch(e){notice(e.message);$('stop-model').disabled=false;}};
async function refreshList(){const list=await api('/sessions');const nav=$('chat-list');nav.replaceChildren();for(const s of list){const b=document.createElement('button');b.className='chat-item'+(s.id===current?' active':'');b.textContent=s.title||'New chat';b.title=b.textContent;b.onclick=async()=>{current=s.id;localStorage.setItem(sessionKey(),current);lastRender='';$('sidebar').classList.remove('open');$('menu').setAttribute('aria-expanded','false');try{await refreshMessages();await refreshList();}catch(e){notice(e.message);}};nav.append(b);}}
$('new-chat').onclick=()=>{current='';localStorage.removeItem(sessionKey());lastRender='';$('messages').replaceChildren();$('empty-state').hidden=false;busy=false;clearAutopilotUI();updateComposer();refreshList().catch(e=>notice(e.message));$('prompt').focus();};
async function refreshDevices(){computers=await api('/devices');lastDevices=Date.now();const select=$('computer');const signature=JSON.stringify(computers.map(d=>[d.id,d.name,d.online]));if(select.dataset.signature!==signature){select.dataset.signature=signature;select.replaceChildren(new Option('This server · Windows','host'));for(const d of computers)select.add(new Option(d.name+(d.online?' · online':' · offline'),d.id));}if(target!=='host'&&!computers.some(d=>d.id===target)){target='host';localStorage.setItem('qwen.target',target);current=localStorage.getItem(sessionKey())||'';lastRender='';modelState={};$('prompt').value='';$('messages').replaceChildren();$('empty-state').hidden=false;busy=false;updateComposer();notice('The selected computer was removed. Switched to This server and cleared the draft.');}select.value=target;}
$('computer').onchange=async()=>{target=$('computer').value;localStorage.setItem('qwen.target',target);current=localStorage.getItem(sessionKey())||'';lastRender='';busy=false;modelState={};$('messages').replaceChildren();$('empty-state').hidden=false;$('prompt').value='';notice('');updateComposer();try{await refreshStatus();await refreshList();await refreshMessages();}catch(e){if(e.message!=='Computer changed.')notice(e.message);}};
$('create-pairing').onclick=async()=>{$('create-pairing').disabled=true;try{const d=await api('/devices/pairing',{method:'POST'});$('pairing-code').textContent=d.code;$('pairing-expiry').textContent='One use · expires '+new Date(d.expires).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});$('pairing-result').hidden=false;}catch(e){notice(e.message);}finally{$('create-pairing').disabled=false;}};
$('copy-install').onclick=async()=>{try{await navigator.clipboard.writeText($('install-command').textContent);$('copy-install').textContent='Copied';setTimeout(()=>{$('copy-install').textContent='Copy command';},2000);}catch{notice('Select and copy the install command above.');}};
$('revoke-computer').onclick=async()=>{if(target==='host')return;$('revoke-computer').disabled=true;try{await api('/devices/'+target+'/revoke',{method:'POST'});await refreshDevices();await refreshStatus();await refreshList();await refreshMessages();notice('Computer access revoked. Use its local uninstaller to remove automatic sudo.');}catch(e){notice(e.message);}finally{$('revoke-computer').disabled=false;}};
const txt=s=>document.createTextNode(s);
function el(tag,cls,kids){const n=document.createElement(tag);if(cls)n.className=cls;if(kids)for(const k of kids)n.append(k);return n;}
function mdLink(label,href){const a=el('a','md-link',mdInline(label));a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;}
// Inline markdown to DOM nodes. Built as nodes, never innerHTML, because model output is untrusted. ** is matched before *.
function mdInline(str){
 const pats=[
  [/`([^`]+)`/,m=>el('code','md-code',[txt(m[1])])],
  [/\*\*([^]+?)\*\*/,m=>el('strong',null,mdInline(m[1]))],
  [/__([^]+?)__/,m=>el('strong',null,mdInline(m[1]))],
  [/(?<![\w*])\*(?!\s)([^*]+?)\*(?!\w)/,m=>el('em',null,mdInline(m[1]))],
  [/(?<![\w_])_(?!\s)([^_]+?)_(?!\w)/,m=>el('em',null,mdInline(m[1]))],
  [/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/,m=>mdLink(m[1],m[2])]
 ];
 const out=[];let s=String(str);
 while(s){
  let best=null;
  for(const [re,make] of pats){const m=re.exec(s);if(m&&(best===null||m.index<best.m.index))best={m,make};}
  if(!best){out.push(txt(s));break;}
  if(best.m.index)out.push(txt(s.slice(0,best.m.index)));
  out.push(best.make(best.m));s=s.slice(best.m.index+best.m[0].length);
 }
 return out;
}
// Block-level markdown to DOM: fenced code, headings, bullet/number lists, quotes, rules, paragraphs.
function mdBlocks(text){
 const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n'),out=[];let i=0;
 const para=buf=>{const p=el('p','md-p');buf.forEach((ln,k)=>{if(k)p.append(el('br'));mdInline(ln).forEach(n=>p.append(n));});return p;};
 const notBlock=l=>!/^\s*$/.test(l)&&!/^\s*```/.test(l)&&!/^#{1,6}\s+/.test(l)&&!/^\s*[-*+]\s+/.test(l)&&!/^\s*\d+[.)]\s+/.test(l)&&!/^\s*>\s?/.test(l)&&!/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l);
 while(i<lines.length){
  const line=lines[i];
  if(/^\s*$/.test(line)){i++;continue;}
  if(/^\s*```/.test(line)){const code=[];i++;while(i<lines.length&&!/^\s*```\s*$/.test(lines[i]))code.push(lines[i++]);i++;out.push(el('pre',null,[el('code',null,[txt(code.join('\n'))])]));continue;}
  if(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)){out.push(el('hr','md-hr'));i++;continue;}
  const h=line.match(/^(#{1,6})\s+(.*)$/);
  if(h){out.push(el('h'+(Math.min(h[1].length,3)+2),'md-h',mdInline(h[2].replace(/\s+#+\s*$/,''))));i++;continue;}
  if(/^\s*>\s?/.test(line)){const q=[];while(i<lines.length&&/^\s*>\s?/.test(lines[i]))q.push(lines[i++].replace(/^\s*>\s?/,''));out.push(el('blockquote','md-quote',mdInline(q.join(' '))));continue;}
  if(/^\s*[-*+]\s+/.test(line)){const ul=el('ul','md-list');while(i<lines.length&&/^\s*[-*+]\s+/.test(lines[i])){let it=lines[i++].replace(/^\s*[-*+]\s+/,'');while(i<lines.length&&/^\s{2,}\S/.test(lines[i])&&notBlock(lines[i]))it+=' '+lines[i++].trim();ul.append(el('li',null,mdInline(it)));}out.push(ul);continue;}
  if(/^\s*\d+[.)]\s+/.test(line)){const ol=el('ol','md-list');while(i<lines.length&&/^\s*\d+[.)]\s+/.test(lines[i])){let it=lines[i++].replace(/^\s*\d+[.)]\s+/,'');while(i<lines.length&&/^\s{2,}\S/.test(lines[i])&&notBlock(lines[i]))it+=' '+lines[i++].trim();ol.append(el('li',null,mdInline(it)));}out.push(ol);continue;}
  const buf=[];while(i<lines.length&&notBlock(lines[i]))buf.push(lines[i++]);out.push(para(buf));
 }
 return out;
}
// Assistant text renders markdown; user text stays verbatim with fenced code only.
function contentNode(text,markdown){
 const div=el('div','content');
 if(markdown){div.classList.add('md');mdBlocks(text).forEach(n=>div.append(n));return div;}
 String(text||'').split(/```[^\n]*\n([\s\S]*?)```/g).forEach((chunk,i)=>{if(i%2)div.append(el('pre',null,[txt(chunk)]));else div.append(txt(chunk));});
 return div;
}
function render(data){
 const key=JSON.stringify(data);if(key===lastRender)return;lastRender=key;
 const view=$('conversation'),container=$('messages');const nearBottom=view.scrollHeight-view.scrollTop-view.clientHeight<160;
 const existing=new Map([...container.querySelectorAll('article[data-message]')].map(n=>[n.dataset.message,n]));
 const wanted=new Set();let count=0;
 for(const m of data.messages||[]){
  if(!['user','assistant'].includes(m.info.role))continue;
  const parts=m.parts||[],texts=parts.filter(p=>p.type==='text'&&!p.synthetic).map(p=>p.text).join('\n'),tools=parts.filter(p=>p.type==='tool');
  const err=m.info.error?.data?.message||m.info.error?.message;if(!texts&&!tools.length&&!err)continue;
  count++;const id=m.info.id||m.info.role+count;wanted.add(id);let article=existing.get(id);const fingerprint=JSON.stringify(m);
  if(article?.dataset.fingerprint===fingerprint)continue;
  const opened=new Set(article?[...article.querySelectorAll('details[open]')].map(d=>d.dataset.tool):[]);
  const focusId=article?.contains(document.activeElement)?document.activeElement.closest('details')?.dataset.tool:null;
  if(!article){article=document.createElement('article');article.dataset.message=id;container.append(article);}
  article.dataset.fingerprint=fingerprint;article.className='message '+m.info.role;article.replaceChildren();
  const speaker=document.createElement('div');speaker.className='speaker';speaker.textContent=m.info.role==='user'?'You':'Qwen';article.append(speaker);
  if(texts)article.append(contentNode(texts,m.info.role==='assistant'));
  for(const tool of tools){
   const d=document.createElement('details');d.className='tool';d.dataset.tool=tool.id||tool.callID||tool.tool;d.open=opened.has(d.dataset.tool);
   const s=document.createElement('summary');const failed=tool.state?.status==='error'||(Number.isInteger(tool.state?.metadata?.exit)&&tool.state.metadata.exit!==0);
   const label={bash:'Terminal command',run:'Remote command',read_file:'Read remote file',write_file:'Write remote file',system_info:'Remote system info',skill_save:'Save skill',skill_get:'Read skill',skill_search:'Search skills',skill_list:'List skills',skill_delete:'Delete skill',read:'Read file',write:'Write file',edit:'Edit file',glob:'Find files',grep:'Search files'}[tool.tool]||tool.tool;
   s.textContent=(failed?'Failed':tool.state?.status==='completed'?'Completed':'Running')+' · '+label;d.append(s);
   const pre=document.createElement('pre');const input=tool.state?.input?JSON.stringify(tool.state.input,null,2):'',output=tool.state?.output||tool.state?.error||'';
   pre.textContent=(input+'\n\n'+output).slice(0,16000);d.append(pre);article.append(d);
   if(focusId===d.dataset.tool)s.focus({preventScroll:true});
  }
  if(err){const p=document.createElement('p');p.className='error';p.textContent=err;article.append(p);}
 }
 for(const [id,node] of existing)if(!wanted.has(id))node.remove();
 container.querySelector('.working')?.remove();busy=data.state?.type!=='idle';
 if(busy){const w=document.createElement('p');w.className='working';const dot=document.createElement('span');dot.className='dot';w.append(dot,document.createTextNode('Qwen is working…'));container.append(w);}
 $('empty-state').hidden=count>0||busy;updateComposer();if(nearBottom||count<3)view.scrollTop=view.scrollHeight;
}
async function refreshMessages(){if(!current){clearAutopilotUI();return;}const d=await api('/sessions/'+current);render(d);renderAutopilot(d);}
$('composer').addEventListener('submit',async e=>{e.preventDefault();const text=$('prompt').value.trim();if(!text)return;notice('');
 const canSendNow=modelState.backend&&modelState.phase==='running'&&!busy&&!modelState.active&&!modelState.globalBusy;
 if(target!=='host'&&!canSendNow){await queueMessage(text);return;}
 if(!canSendNow)return;
 busy=true;updateComposer();try{if(!current){const s=await api('/sessions',{method:'POST'});current=s.id;localStorage.setItem(sessionKey(),current);}await api('/sessions/'+current+'/prompt',{method:'POST',body:{text}});$('prompt').value='';$('prompt').style.height='';await refreshMessages();await refreshList();}catch(e){busy=false;updateComposer();if(e.message!=='Computer changed.')notice(e.message);}});
$('prompt').addEventListener('input',()=>{$('prompt').style.height='auto';$('prompt').style.height=Math.min(180,$('prompt').scrollHeight)+'px';updateComposer();});
$('prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('composer').requestSubmit();}});
$('abort').onclick=async()=>{const target=modelState.active||current;if(target)try{await api('/sessions/'+target+'/abort',{method:'POST'});busy=false;await refreshMessages();await refreshStatus();}catch(e){notice(e.message);}};
$('menu').onclick=()=>{const opened=$('sidebar').classList.toggle('open');$('menu').setAttribute('aria-expanded',String(opened));};
document.querySelectorAll('[data-prompt]').forEach(b=>b.onclick=()=>{$('prompt').value=b.dataset.prompt;updateComposer();$('prompt').focus();});
setInterval(async()=>{if(!csrf||polling||document.hidden)return;polling=true;try{await refreshStatus();await refreshMessages();}catch(e){if(csrf&&e.message!=='Computer changed.')notice(e.message);}finally{polling=false;}},1800);
// ---- Message queue + goal mode (autopilot) ----
async function queueMessage(text){try{if(!current){const s=await api('/sessions',{method:'POST'});current=s.id;localStorage.setItem(sessionKey(),current);}await api('/sessions/'+current+'/queue',{method:'POST',body:{text}});$('prompt').value='';$('prompt').style.height='';updateComposer();await refreshMessages();await refreshList();}catch(e){notice(e.message);}}
function clearAutopilotUI(){for(const id of ['autopilot','goal-banner','plan-card','queue-box','goal-form'])$(id).hidden=true;}
function renderAutopilot(d){
 const queue=d.queue||[],auto=d.auto||{},plan=d.plan,paused=!!d.paused;
 $('autopilot').hidden=!(auto.on||auto.met||queue.length||plan||paused);
 const gb=$('goal-banner');
 if(auto.on||auto.met){gb.hidden=false;gb.classList.toggle('done',!!auto.met);
  $('goal-text').textContent=auto.goal||'';
  $('goal-step').textContent=auto.met?(auto.status==='blocked'?'Blocked — needs you':'Goal completed'):`Step ${auto.steps} of ${auto.cap}`+(paused?' · paused':'');
  const sum=$('goal-summary');if(auto.summary){sum.hidden=false;sum.textContent=auto.summary;}else sum.hidden=true;
  $('goal-resume').hidden=!(paused&&!auto.met);
  $('goal-end').textContent=auto.met?'Dismiss':'End goal';
 }else gb.hidden=true;
 const pc=$('plan-card');
 if(plan&&(plan.goal||(plan.steps||[]).length||(plan.facts||[]).length)){pc.hidden=false;
  const steps=plan.steps||[],done=steps.filter(x=>x.done).length;$('plan-progress').textContent=steps.length?done+'/'+steps.length:'';
  const body=$('plan-body');body.replaceChildren();
  if(plan.goal){const g=document.createElement('p');g.className='plan-goal';g.textContent=plan.goal;body.append(g);}
  if(steps.length){const ul=document.createElement('ul');ul.className='plan-steps';for(const st of steps){const li=document.createElement('li');if(st.done)li.className='done';li.textContent=st.step;ul.append(li);}body.append(ul);}
  if((plan.facts||[]).length){const fl=document.createElement('ul');fl.className='plan-facts';for(const f of plan.facts){const li=document.createElement('li');li.textContent=f;fl.append(li);}body.append(fl);}
 }else pc.hidden=true;
 const qb=$('queue-box');
 if(queue.length){qb.hidden=false;$('queue-count').textContent='Queued · '+queue.length;
  const list=$('queue-list');list.replaceChildren();
  queue.forEach((t,i)=>{const li=document.createElement('li');const span=document.createElement('span');span.className='q-text';span.textContent=t;const x=document.createElement('button');x.type='button';x.className='q-remove';x.setAttribute('aria-label','Remove from queue');x.textContent='×';x.onclick=async()=>{try{await api('/sessions/'+current+'/unqueue',{method:'POST',body:{index:i}});await refreshMessages();}catch(e){notice(e.message);}};li.append(span,x);list.append(li);});
 }else qb.hidden=true;
}
$('queue-btn').onclick=()=>{const t=$('prompt').value.trim();if(t)queueMessage(t);};
$('queue-clear').onclick=async()=>{try{await api('/sessions/'+current+'/clear-queue',{method:'POST'});await refreshMessages();}catch(e){notice(e.message);}};
$('goal-btn').onclick=()=>{const f=$('goal-form');f.hidden=!f.hidden;if(!f.hidden)$('goal-input').focus();};
$('goal-cancel').onclick=()=>{$('goal-form').hidden=true;};
$('goal-form').addEventListener('submit',async e=>{e.preventDefault();const goal=$('goal-input').value.trim();if(!goal)return;const cap=Math.min(Math.max(parseInt($('goal-cap').value,10)||50,1),500);try{if(!current){const s=await api('/sessions',{method:'POST'});current=s.id;localStorage.setItem(sessionKey(),current);}await api('/sessions/'+current+'/goal',{method:'POST',body:{goal,cap}});$('goal-input').value='';$('goal-form').hidden=true;await refreshMessages();await refreshList();}catch(e){notice(e.message);}});
$('goal-end').onclick=async()=>{try{await api('/sessions/'+current+'/goal',{method:'POST',body:{goal:''}});await refreshMessages();}catch(e){notice(e.message);}};
$('goal-resume').onclick=async()=>{try{await api('/sessions/'+current+'/resume',{method:'POST'});await refreshMessages();await refreshStatus();}catch(e){notice(e.message);}};
// ---- Secure egress toggle ----
function renderEgress(){
 const c=$('egress-control');if(!c)return;
 if(!modelState||(target!=='host'&&!modelState.device)){c.hidden=true;return;}
 c.hidden=false;
 let live,requested,online=true;
 if(target==='host'){live=modelState.hostEgress||'off';requested=live;}
 else{const d=modelState.device;online=!!(d&&d.online);live=(d&&d.info&&d.info.egress)||'off';requested=(d&&d.egress&&d.egress.mode)||live;}
 const on=live!=='off',pending=requested!==live;
 const sw=$('egress-toggle');sw.setAttribute('aria-checked',String(on));sw.disabled=(target!=='host'&&!online);
 const st=$('egress-state');st.classList.toggle('pending',pending);
 st.textContent=pending?('Applying '+requested+' \u2014 takes a few seconds'):on?('On \u00b7 command traffic routes through '+(live==='tor'?'Tor':live)):'Off \u00b7 command traffic uses the normal network';
}
$('egress-toggle').onclick=async()=>{
 const on=$('egress-toggle').getAttribute('aria-checked')==='true',mode=on?'off':'tor';
 $('egress-toggle').disabled=true;
 try{
  if(target==='host')await api('/host/egress',{method:'POST',body:{mode}});
  else await api('/devices/'+target+'/egress',{method:'POST',body:{mode}});
  notice(mode==='off'?'Secure egress turned off.':'Secure egress (Tor) requested \u2014 applying on the computer.');
  await refreshStatus();
 }catch(e){notice(e.message);}finally{renderEgress();}
};
api('/me').then(showApp).catch(()=>showLogin());
