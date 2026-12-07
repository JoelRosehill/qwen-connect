import http from 'node:http';import https from 'node:https';import net from 'node:net';import tls from 'node:tls';
import {once} from 'node:events';

function take(socket,count){return new Promise((resolve,reject)=>{let chunks=[],length=0;const failed=e=>{cleanup();reject(e);},closed=()=>failed(new Error('Proxy closed the connection.'));function cleanup(){socket.off('data',data);socket.off('error',failed);socket.off('end',closed);}function data(b){chunks.push(b);length+=b.length;if(length>=count){socket.pause();cleanup();const all=Buffer.concat(chunks);if(all.length>count)socket.unshift(all.subarray(count));resolve(all.subarray(0,count));}}socket.on('data',data);socket.once('error',failed);socket.once('end',closed);socket.resume();});}
async function socks(proxy,host,port){
 const p=new URL(proxy);if(!['socks5:','socks5h:'].includes(p.protocol)||!['127.0.0.1','localhost','[::1]'].includes(p.hostname)||p.username||p.password)throw new Error('Use a loopback SOCKS5 proxy without URL credentials.');
 const socket=net.connect({host:p.hostname.replace(/^\[|\]$/g,''),port:Number(p.port)||1080});socket.setTimeout(15000,()=>socket.destroy(new Error('Proxy handshake timed out.')));await once(socket,'connect');
 try{
  socket.write(Buffer.from([5,1,0]));const greeting=await take(socket,2);if(greeting[0]!==5||greeting[1]!==0)throw new Error('Proxy rejected SOCKS5 authentication.');
  const name=Buffer.from(host);if(name.length>255)throw new Error('Destination hostname is too long.');const tail=Buffer.alloc(2);tail.writeUInt16BE(port);socket.write(Buffer.concat([Buffer.from([5,1,0,3,name.length]),name,tail]));
  const response=await take(socket,4);if(response[0]!==5||response[1]!==0)throw new Error('SOCKS5 connection failed ('+response[1]+').');const size=response[3]===1?4:response[3]===4?16:response[3]===3?(await take(socket,1))[0]:0;if(!size)throw new Error('Invalid SOCKS5 reply.');await take(socket,size+2);socket.setTimeout(0);return socket;
 }catch(e){socket.destroy();throw e;}
}
class SocksHttpsAgent extends https.Agent{constructor(proxy){super({keepAlive:false});this.proxy=proxy;}createConnection(options,callback){socks(this.proxy,options.hostname||options.host,Number(options.port)||443).then(socket=>{const secure=tls.connect({socket,servername:net.isIP(options.hostname||options.host)?undefined:(options.hostname||options.host),rejectUnauthorized:true,minVersion:'TLSv1.2',...(options.ca?{ca:options.ca}:{})});secure.once('secureConnect',()=>callback(null,secure));secure.once('error',callback);secure.resume();}).catch(callback);}}
class SocksHttpAgent extends http.Agent{constructor(proxy){super({keepAlive:false});this.proxy=proxy;}createConnection(options,callback){socks(this.proxy,options.hostname||options.host,Number(options.port)||80).then(socket=>{callback(null,socket);socket.resume();}).catch(callback);}}

export function normalizeServer(value,{privateNetwork=false}={}){
 const u=new URL(value);const host=u.hostname.replace(/^\[|\]$/g,'');const loopback=['localhost','127.0.0.1','::1'].includes(host);const overlay=/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)||host.startsWith('fd7a:115c:a1e0:')||host.endsWith('.ts.net')||host.endsWith('.onion');
 if(u.protocol!=='https:'&&!(u.protocol==='http:'&&(loopback||(privateNetwork&&overlay))))throw new Error('HTTPS is required. Plain HTTP is allowed only on loopback or explicitly selected Tailscale/Tor private endpoints.');
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/')throw new Error('Use a server origin without path, query or credentials.');return u.origin;
}
export function makeTransport({proxy='',privateNetwork=false}={}){
 const agents=proxy?{https:new SocksHttpsAgent(proxy),http:new SocksHttpAgent(proxy)}:{};
 return async function request(base,path,data,{headers={},signal,timeout=45000}={}){
  const url=new URL(path,normalizeServer(base,{privateNetwork}));const payload=JSON.stringify(data);const secure=url.protocol==='https:';
  return new Promise((resolve,reject)=>{
   const req=(secure?https:http).request(url,{method:'POST',agent:agents[secure?'https':'http'],headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),...headers},signal},res=>{
    let body='',bytes=0;res.setEncoding('utf8');res.on('data',chunk=>{bytes+=Buffer.byteLength(chunk);if(bytes>1048576)req.destroy(new Error('Server response exceeds 1 MiB.'));else body+=chunk;});res.on('end',()=>{try{const result=JSON.parse(body);if(res.statusCode<200||res.statusCode>=300){const e=new Error(result.error||'Server request failed.');e.status=res.statusCode;reject(e);}else resolve(result);}catch(e){reject(new Error('Invalid server JSON response.'));}});res.on('error',reject);
   });const timer=setTimeout(()=>req.destroy(new Error('Server request timed out.')),timeout);timer.unref();req.once('close',()=>clearTimeout(timer));req.once('error',reject);req.end(payload);
  });
 };
}
