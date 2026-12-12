import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { requestBodyLimit } from './upload-limits';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import app from './index';
import { openDatabase } from './sqlite';
import {createServices,deliverNotifications,dailyBackup} from './jobs';
import {sweepVisits,deliverQueued} from './notices';
const port=Number(process.env.PORT||3000);
const origin=new URL(process.env.PUBLIC_ORIGIN||'http://localhost:3000').origin;
const proxySecret=process.env.PROXY_SHARED_SECRET||'';
// Without the secret every client shares the proxy's single rate-limit bucket: correct given an untrusted header, but too generous with false 429s to pass silently in production.
if(process.env.NODE_ENV==='production'&&!proxySecret)console.warn('PROXY_SHARED_SECRET is not set: client IP rate limits will be shared by all users behind the proxy');
const client=resolve(process.env.CLIENT_DIR||'dist/client');
const databasePath=process.env.DATABASE_PATH||'data/ryadom.sqlite';
const database=openDatabase(databasePath);
const services=createServices(databasePath,origin);
let stopping=false;
let jobsRun:Promise<void>|null=null,fastRun:Promise<void>|null=null;
// Notifications and the internal backup fail independently: a broken reminder run must not skip that day's copy.
async function jobs(){if(stopping||jobsRun)return jobsRun??Promise.resolve();jobsRun=(async()=>{try{await deliverNotifications(database.binding,services);}catch(e){console.error('Background job failed',e instanceof Error?e.name:'Unknown');}try{await dailyBackup(databasePath);}catch(e){console.error('Backup job failed',e instanceof Error?e.name:'Unknown');}})();try{await jobsRun;}finally{jobsRun=null;}}
const jobsTimer=setInterval(jobs,60000);jobsTimer.unref();
void jobs();
// Visit reminders and queued notices are checked every 15 seconds, so a reminder goes out at its time, not up to a minute late.
async function fastJobs(){if(stopping||fastRun)return fastRun??Promise.resolve();fastRun=(async()=>{try{await sweepVisits(database.binding);}catch(e){console.error('Visit sweep failed',e instanceof Error?e.name:'Unknown');}try{await deliverQueued(database.binding,services);}catch(e){console.error('Notice delivery failed',e instanceof Error?e.name:'Unknown');}})();try{await fastRun;}finally{fastRun=null;}}
const fastTimer=setInterval(fastJobs,15000);fastTimer.unref();
const types:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};
const assets={fetch:async(request:Request)=>{
 let pathname:string;try{pathname=decodeURIComponent(new URL(request.url).pathname);}catch{return new Response('Некорректный путь',{status:400});}
 let path=resolve(client,'.'+pathname);
 if(path!==client&&!path.startsWith(client+sep))return new Response('Не найдено',{status:404});
  // Avoid stat+read TOCTOU: read the file, SPA-fallback only for extensionless routes.
  let body:Buffer;
  try{body=await readFile(path);}
  catch{if(extname(pathname))return new Response('Не найдено',{status:404});path=resolve(client,'index.html');body=await readFile(path);}
  return new Response(new Uint8Array(body),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Strict-Transport-Security':'max-age=31536000; includeSubDomains','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()','Referrer-Policy':'same-origin'}});
}} as unknown as Fetcher;
const server=createServer(async(incoming,outgoing)=>{
 try{
  const chunks:Buffer[]=[];let length=0;
  const limit=requestBodyLimit(incoming.method||'',(incoming.url||'').split('?')[0],String(incoming.headers['content-type']||''));
  for await(const chunk of incoming){const bytes=Buffer.from(chunk);length+=bytes.length;if(length>limit){outgoing.writeHead(413,{'Content-Type':'application/json','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Cache-Control':'no-store','Strict-Transport-Security':'max-age=31536000; includeSubDomains'});outgoing.end(JSON.stringify({error:'Слишком большой запрос'}));return;}chunks.push(bytes);}
  const headers=new Headers();for(const [name,value] of Object.entries(incoming.headers)){if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);}
  // The service has no host port, but other containers share the edge network. X-Real-IP counts only from the proxy that proves it with the shared secret; anything else is rate-limited by the socket it arrived on, so a forged header cannot rotate a fresh identity per request.
  const presentedSecret=headers.get('X-Ryadom-Proxy-Secret')||'';
  const proxyTrusted=proxySecret.length>0&&presentedSecret.length===proxySecret.length&&timingSafeEqual(Buffer.from(presentedSecret),Buffer.from(proxySecret));
  const clientIp=((proxyTrusted?headers.get('X-Real-IP'):null)||incoming.socket.remoteAddress||'local').trim();
  headers.set('CF-Connecting-IP',/^[0-9a-fA-F:.]+$/.test(clientIp)?clientIp:'local');
  const method=incoming.method||'GET';const pathname=new URL(incoming.url||'/',origin).pathname;
  const request=new Request(origin+pathname+new URL(incoming.url||'/',origin).search,{method,headers,body:['GET','HEAD'].includes(method)?undefined:Buffer.concat(chunks)});
  const response=await app.fetch(request,{DB:database.binding,ASSETS:assets,MAIL:services.mail,PUSH_PUBLIC_KEY:services.publicKey,PUSH_SEND:services.push});
  outgoing.statusCode=response.status;response.headers.forEach((value,name)=>{if(name!=='set-cookie')outgoing.setHeader(name,value);});
  const cookies=response.headers.getSetCookie();if(cookies.length)outgoing.setHeader('Set-Cookie',cookies);
  outgoing.end(method==='HEAD'?undefined:Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error('Request failed',error instanceof Error?error.name:'Unknown');if(!outgoing.headersSent)outgoing.writeHead(503,{'Content-Type':'application/json','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Cache-Control':'no-store','Strict-Transport-Security':'max-age=31536000; includeSubDomains'});outgoing.end(JSON.stringify({error:'Не удалось выполнить запрос. Попробуйте ещё раз.'}));}
});
// The whole-request deadline must fit a 50 MB upload on a slow connection; the header deadline and the per-route byte caps still bound abuse.
server.requestTimeout=300000;server.headersTimeout=15000;
server.listen(port,'0.0.0.0',()=>console.log(`Ryadom listening on ${port}`));
// Shutdown waits for running background work (a backup mid-VACUUM included) up to the same ten seconds, then forces the exit it can no longer avoid.
for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{stopping=true;clearInterval(jobsTimer);clearInterval(fastTimer);const closed=new Promise<void>(resolve=>server.close(()=>resolve()));server.closeIdleConnections();void Promise.allSettled([closed,...[jobsRun,fastRun].filter(Boolean)]).then(()=>{database.close();process.exit(0);});setTimeout(()=>{database.close();process.exit(1);},10000).unref();});
