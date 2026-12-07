// Internet tools that run on the inference server. Only public internet hosts are reachable:
// loopback, private and link-local addresses are refused so a prompt cannot reach local services.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const fail=(status,message)=>Object.assign(new Error(message),{status});

function privateAddress(ip){
 if(isIP(ip)===4){const [a,b]=ip.split('.').map(Number);return a===0||a===10||a===127||(a===100&&b>=64&&b<128)||(a===169&&b===254)||(a===172&&b>=16&&b<32)||(a===192&&b===168)||a>=224;}
 const v=ip.toLowerCase();if(v.startsWith('::ffff:'))return privateAddress(v.slice(7));
 return v==='::'||v==='::1'||v.startsWith('fc')||v.startsWith('fd')||v.startsWith('fe8')||v.startsWith('fe9')||v.startsWith('fea')||v.startsWith('feb')||v.startsWith('ff');
}
export async function publicUrl(value){
 let url;try{url=new URL(String(value));}catch{throw fail(400,'Invalid URL.');}
 if(!['http:','https:'].includes(url.protocol))throw fail(400,'Only http and https URLs are allowed.');
 const host=url.hostname.replace(/^\[|\]$/g,'');
 const addresses=isIP(host)?[{address:host}]:await lookup(host,{all:true}).catch(()=>{throw fail(400,'Host not found: '+host);});
 if(!addresses.length||addresses.some(a=>privateAddress(a.address)))throw fail(403,'Local and private network addresses are not allowed.');
 return url;
}
// Redirects are followed by hand so every hop is checked.
async function get(target,{method='GET',body,headers={},timeout=20000}={}){
 let url=await publicUrl(target);
 for(let hop=0;hop<5;hop++){
  const r=await fetch(url,{method,body,headers:{'User-Agent':UA,...headers},redirect:'manual',signal:AbortSignal.timeout(timeout)});
  if(r.status>=300&&r.status<400&&r.headers.get('location')){url=await publicUrl(new URL(r.headers.get('location'),url));method='GET';body=undefined;continue;}
  return {r,url};
 }
 throw fail(508,'Too many redirects.');
}
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',mdash:'—',ndash:'–',hellip:'…',copy:'©'};
const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1))):entities[e.toLowerCase()]??m);
export function htmlToText(html){
 const title=decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'').trim());
 const text=decode(html.replace(/<(script|style|noscript|svg|head|nav|footer|form)[\s\S]*?<\/\1>/gi,' ').replace(/<!--[\s\S]*?-->/g,' ')
  .replace(/<a\s[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,'$2 ($1)').replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|li|h[1-6])[^>]*>/gi,'\n').replace(/<[^>]+>/g,' '))
  .replace(/[ \t\f\v]+/g,' ').replace(/\n\s*\n+/g,'\n\n').trim();
 return {title,text};
}
export async function webSearch(query,limit=8){
 query=String(query||'').trim().slice(0,300);if(!query)throw fail(400,'Search query is empty.');
 // DuckDuckGo Lite needs no key. It sometimes answers with a bot check (HTTP 202); retry once after a pause.
 let html='';
 for(let attempt=0;attempt<2;attempt++){
  const {r}=await get('https://lite.duckduckgo.com/lite/',{method:'POST',body:new URLSearchParams({q:query}),headers:{'Content-Type':'application/x-www-form-urlencoded'}});
  html=await r.text();if(r.status===200&&html.includes('result-link'))break;
  await new Promise(done=>setTimeout(done,2000));
 }
 const cap=Math.min(Number(limit)||8,15),results=[];
 const re=/<a[^>]*href="([^"]+)"[^>]*class='result-link'[^>]*>([\s\S]*?)<\/a>[\s\S]*?<td class='result-snippet'>([\s\S]*?)<\/td>/g;
 for(let m;(m=re.exec(html))&&results.length<cap;){
  let href=decode(m[1]);const redirect=href.match(/[?&]uddg=([^&]+)/);if(redirect)href=decodeURIComponent(redirect[1]);
  if(/duckduckgo\.com\/y\.js/.test(href))continue; // sponsored result
  results.push({title:decode(m[2].replace(/<[^>]+>/g,'')).trim(),url:href,snippet:decode(m[3].replace(/<[^>]+>/g,'')).replace(/\s+/g,' ').trim()});
 }
 if(!results.length)return bingSearch(query,cap); // fall back to a second engine
 return results.map((x,i)=>`${i+1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join('\n');
}
// Fallback engine. Bing HTML needs no key; organic results carry a real cite URL we prefer over the click-tracking href.
async function bingSearch(query,cap){
 const {r}=await get('https://www.bing.com/search?setlang=en&q='+encodeURIComponent(query),{headers:{'Accept-Language':'en-US,en;q=0.8'}});
 const html=await r.text(),results=[];
 for(const block of html.split('<li class="b_algo"').slice(1)){
  if(results.length>=cap)break;
  const a=block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);if(!a)continue;
  const cite=block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/);
  let url=decode(a[1]);if(cite){const c=decode(cite[1].replace(/<[^>]+>/g,'')).trim();if(/^https?:\/\//.test(c))url=c.split(' ')[0];}
  if(/bing\.com\/(ck\/a|aclk)/.test(url)&&!(cite&&/^https?:/.test(decode(cite[1].replace(/<[^>]+>/g,'')))))continue; // skip ad with no real cite
  const p=block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
  results.push({title:decode(a[2].replace(/<[^>]+>/g,'')).trim(),url,snippet:p?decode(p[1].replace(/<[^>]+>/g,'')).replace(/\s+/g,' ').trim():''});
 }
 if(!results.length)return `No results for "${query}". Try different words.`;
 return results.map((x,i)=>`${i+1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join('\n');
}
// GitHub repo search + latest-release download URLs, keyless (60 requests/hour shared). Best way to find and fetch pentest tools.
export async function githubSearch(query,limit=5){
 query=String(query||'').trim().slice(0,200);if(!query)throw fail(400,'GitHub query is empty.');
 const headers={'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const repo=query.match(/^([\w.-]+\/[\w.-]+)$/); // allow an exact owner/repo
 let items;
 if(repo){const {r}=await get(`https://api.github.com/repos/${repo[1]}`,{headers});if(!r.ok)throw fail(r.status,`GitHub repo ${repo[1]} not found.`);items=[await r.json()];}
 else{const {r}=await get('https://api.github.com/search/repositories?sort=stars&order=desc&per_page='+Math.min(Number(limit)||5,8)+'&q='+encodeURIComponent(query),{headers});
  const d=await r.json();if(!r.ok)throw fail(r.status,d.message||'GitHub search failed.');items=d.items||[];}
 if(!items.length)return `No GitHub repositories for "${query}".`;
 const out=[];
 for(const repo of items.slice(0,Math.min(Number(limit)||5,8))){
  let release='';
  try{const {r}=await get(`https://api.github.com/repos/${repo.full_name}/releases/latest`,{headers});
   if(r.ok){const rel=await r.json();const assets=(rel.assets||[]).map(a=>`      ${a.name}  ${a.browser_download_url}`).slice(0,12);
    release=`\n   latest release: ${rel.tag_name}\n${assets.length?assets.join('\n'):'      (source only) '+(rel.zipball_url||'')}`;}
   else release='\n   no published release — clone: '+repo.clone_url;
  }catch{release='';}
  out.push(`${repo.full_name}  ⭐${repo.stargazers_count}  ${repo.language||''}\n   ${repo.description||''}\n   ${repo.html_url}${release}`);
 }
 return out.join('\n\n')+'\n\nTo install a tool, use download_file with one of the release URLs above, or run a git clone of the repo on the computer.';
}
export async function fetchUrl(target,maxChars=8000){
 const {r,url}=await get(target,{headers:{'Accept-Language':'en-US,en;q=0.8'}});
 const type=r.headers.get('content-type')||'',limit=Math.min(Math.max(Number(maxChars)||8000,500),16000);
 if(!r.ok)return `HTTP ${r.status} for ${url}`;
 if(!/text|json|xml|javascript/.test(type))return `${url} is ${type||'binary'} (${r.headers.get('content-length')||'unknown'} bytes). Use download_file to save it on the computer.`;
 const raw=(await r.text()).slice(0,2000000);
 if(!/html/.test(type))return `${url}\n\n${raw.slice(0,limit)}`;
 const {title,text}=htmlToText(raw);
 return `${title?title+'\n':''}${url}\n\n${text.slice(0,limit)}${text.length>limit?`\n\n[truncated: ${text.length} characters total]`:''}`;
}
