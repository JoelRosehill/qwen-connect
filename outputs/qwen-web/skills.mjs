// Persistent skill store for the remote-computer agent. Skills are reusable playbooks the model writes
// for itself, saved as JSON files under the private runtime folder so they survive restarts and are
// shared across every chat session and every paired computer. Never distribute this folder.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const now=()=>Date.now();
const LIMITS={name:80,description:400,keyword:40,keywords:24,body:24000,language:40,source:40000,list:200};
const slugify=s=>String(s||'').toLowerCase().normalize('NFKD').replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
const clip=(s,n)=>String(s==null?'':s).slice(0,n);
const tokens=s=>String(s||'').toLowerCase().match(/[a-z0-9]+/g)||[];

export function createSkills({runtime}){
 const dir=join(runtime,'skills');mkdirSync(dir,{recursive:true});
 const cache=new Map();
 const file=slug=>join(dir,slug+'.json');
 function load(){
  cache.clear();
  for(const name of readdirSync(dir)){
   if(!/^[\w-]+\.json$/.test(name))continue;
   try{const s=JSON.parse(readFileSync(join(dir,name),'utf8'));if(s&&s.slug)cache.set(s.slug,s);}catch{}
  }
  return cache;
 }
 load();
 const all=()=>[...cache.values()].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
 const resolve=key=>{const slug=slugify(key);return cache.get(slug)||[...cache.values()].find(s=>s.name.toLowerCase()===String(key||'').toLowerCase())||null;};

 function save(input){
  const name=clip(input.name,LIMITS.name).trim();
  if(!name)throw fail(400,'A skill needs a name.');
  const slug=slugify(name);if(!slug)throw fail(400,'The skill name must contain letters or numbers.');
  const body=clip(input.body,LIMITS.body).trim();
  if(!body)throw fail(400,'A skill needs a body: the steps to follow, written for your own reuse.');
  let keywords=input.keywords;
  if(typeof keywords==='string')keywords=keywords.split(',');
  keywords=Array.isArray(keywords)?[...new Set(keywords.map(k=>clip(k,LIMITS.keyword).trim().toLowerCase()).filter(Boolean))].slice(0,LIMITS.keywords):[];
  const existing=cache.get(slug);
  if(!existing&&cache.size>=LIMITS.list)throw fail(409,`The skill store is full (${LIMITS.list}). Delete an unused skill first.`);
  const skill={
   slug,name,
   description:clip(input.description,LIMITS.description).trim(),
   keywords,
   language:clip(input.language||'english',LIMITS.language).trim(),
   body,
   source:input.source?clip(input.source,LIMITS.source):(existing?.source||''),
   origin:clip(input.origin||existing?.origin||'authored',40),
   uses:existing?.uses||0,
   createdAt:existing?.createdAt||now(),
   updatedAt:now()
  };
  writeFileSync(file(slug),JSON.stringify(skill,null,2));cache.set(slug,skill);
  return {slug,name,updated:!!existing,keywords};
 }
 function remove(key){const s=resolve(key);if(!s)throw fail(404,'No skill named "'+key+'".');rmSync(file(s.slug),{force:true});cache.delete(s.slug);return {removed:s.name};}
 function get(key,{touch=true}={}){
  const s=resolve(key);if(!s)throw fail(404,'No skill named "'+key+'". Use skill_list to see what is stored.');
  if(touch){s.uses=(s.uses||0)+1;s.lastUsedAt=now();try{writeFileSync(file(s.slug),JSON.stringify(s,null,2));}catch{}}
  return s;
 }
 function search(query,limit=8){
  const q=tokens(query);if(!q.length)return all().slice(0,limit);
  const scored=all().map(s=>{
   const hay={name:tokens(s.name),kw:s.keywords.flatMap(tokens),desc:tokens(s.description),body:tokens(s.body)};
   let score=0;
   for(const t of q){
    if(hay.name.includes(t))score+=6;
    if(hay.kw.includes(t))score+=5;
    if(hay.desc.includes(t))score+=3;
    if(hay.body.includes(t))score+=1;
   }
   return {s,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  return scored.slice(0,limit).map(x=>x.s);
 }
 const line=s=>`- ${s.name}: ${s.description||'(no description)'}${s.keywords.length?'  ['+s.keywords.join(', ')+']':''}`;

 // Short, always-fresh block injected into the agent system prompt so the model knows what it can recall.
 function promptBlock(){
  const list=all();
  const head='SKILLS (persistent playbooks stored on this server, shared across all sessions):';
  const howto='Before a non-trivial task, call skill_search to find a matching skill, then skill_get to read its full steps and follow them. After you finish a task that was non-trivial or that you expect to repeat, call skill_save to store a reusable skill: write the body as clear numbered steps in your own words, tuned so you can reuse it later, and add keywords for recall. Use skill_save with the same name to edit or translate an existing skill (keep its name, change its body or language). Skills persist; do not re-derive a procedure a skill already covers.';
  if(!list.length)return head+'\n(none yet — save one when you solve something reusable.)\n'+howto;
  return head+'\n'+list.slice(0,60).map(line).join('\n')+'\n'+howto;
 }

 // Tool dispatch. All skill_* tools run on the inference server (no paired computer needed).
 async function dispatch(name,args={}){
  if(name==='skill_list'){const list=all();return list.length?list.map(line).join('\n'):'No skills stored yet.';}
  if(name==='skill_search'){const r=search(args.query,Math.min(Number(args.limit)||8,20));return r.length?('Matches:\n'+r.map(line).join('\n')+'\n\nUse skill_get with a name to read full steps.'):('No skill matches "'+clip(args.query,80)+'". skill_list shows all; skill_save stores a new one.');}
  if(name==='skill_get'){const s=get(args.name);return `# ${s.name}\nlanguage: ${s.language}\nkeywords: ${s.keywords.join(', ')||'(none)'}\nused: ${s.uses} time(s)\n\n${s.body}`;}
  if(name==='skill_save'){const r=save(args);return `${r.updated?'Updated':'Saved'} skill "${r.name}" (slug ${r.slug}). keywords: ${r.keywords.join(', ')||'(none)'}. It is now available in every session.`;}
  if(name==='skill_delete'){const r=remove(args.name);return `Deleted skill "${r.removed}".`;}
  throw fail(400,'Unknown skill tool.');
 }

 // Tool definitions, merged into the agent tool list (server-side).
 const toolDefs=[
  {name:'skill_list',description:'List every stored skill (reusable playbook) with its description and keywords. Skills persist on the server across all sessions and computers.',parameters:{type:'object',properties:{}}},
  {name:'skill_search',description:'Find stored skills relevant to a task by keywords or topic. Call this before starting a non-trivial task to reuse a known procedure. Returns matching skill names; read one with skill_get.',parameters:{type:'object',properties:{query:{type:'string'},limit:{type:'integer',minimum:1,maximum:20}},required:['query']}},
  {name:'skill_get',description:'Read the full steps of one stored skill by name, then follow them. Use after skill_search.',parameters:{type:'object',properties:{name:{type:'string'}},required:['name']}},
  {name:'skill_save',description:'Create or update a reusable skill so you can recall and reuse it in later sessions. Give it a name, a one-line description, keywords for recall, and a body written as clear numbered steps in your own words (optimized for your own reuse). Saving with an existing name edits or translates that skill. Save a skill after finishing any task worth repeating.',parameters:{type:'object',properties:{name:{type:'string'},description:{type:'string'},keywords:{type:'array',items:{type:'string'}},body:{type:'string'},language:{type:'string',description:'Language the body is written in, e.g. english. Set when translating.'},source:{type:'string',description:'Optional original text this skill was adapted from.'}},required:['name','body']}},
  {name:'skill_delete',description:'Delete a stored skill by name. Use only when a skill is wrong or obsolete.',parameters:{type:'object',properties:{name:{type:'string'}},required:['name']}}
 ].map(fn=>({type:'function',server:true,function:fn}));

 return {dir,all,get,save,remove,search,promptBlock,dispatch,toolDefs,reload:load,get size(){return cache.size;}};
}
