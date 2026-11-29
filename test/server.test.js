import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createWebServer} from '../server.mjs';

async function listen(server){await new Promise(r=>server.listen(0,'127.0.0.1',r));return `http://127.0.0.1:${server.address().port}`;}
async function close(server){server.closeAllConnections?.();await new Promise(r=>server.close(r));}

test('local server serves SPA, rejects missing assets and non-static methods',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'wms-web-'));await writeFile(path.join(dir,'index.html'),'<h1>Warehouse</h1>');
 const server=createWebServer({dist:dir}),url=await listen(server);
 try{
  assert.equal((await fetch(url+'/healthz')).status,200);
  assert.match(await (await fetch(url+'/documents')).text(),/Warehouse/);
  assert.equal((await fetch(url+'/missing.js')).status,404);
  assert.equal((await fetch(url+'/',{method:'POST'})).status,405);
  assert.equal((await fetch(url+'/%2e%2e%2foutside.txt')).status,403);
  const head=await fetch(url+'/',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
 }finally{await close(server);await rm(dir,{recursive:true,force:true});}
});

test('reverse proxy forwards authentication, request body and SSE without buffering',async()=>{
 let received;
 const upstream=http.createServer((req,res)=>{
  if(req.url==='/agent/stream'){
   res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: {"text":"first"}\n\n');
   setTimeout(()=>res.end('data: {"text":"last"}\n\n'),80);return;
  }
  let body='';req.on('data',b=>body+=b);req.on('end',()=>{received={auth:req.headers.authorization,body};res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}');});
 });
 const base=await listen(upstream),proxy=createWebServer({business:base,agent:base}),url=await listen(proxy);
 try{
  assert.equal((await fetch(url+'/api/test',{method:'POST',headers:{Authorization:'Bearer local-test','Content-Type':'application/json'},body:'{"n":7}'})).status,200);
  assert.deepEqual(received,{auth:'Bearer local-test',body:'{"n":7}'});
  const absoluteStatus=await new Promise((resolve,reject)=>{const r=http.request(url,{path:'http://untrusted.invalid/api/test',method:'POST'},reply=>{reply.resume();reply.on('end',()=>resolve(reply.statusCode));});r.on('error',reject);r.end();});
  assert.equal(absoluteStatus,200); // An absolute request target must still use the configured backend.
  const response=await fetch(url+'/agent/stream');assert.match(response.headers.get('content-type'),/text\/event-stream/);
  const reader=response.body.getReader(),first=await reader.read();assert.match(new TextDecoder().decode(first.value),/first/);assert.doesNotMatch(new TextDecoder().decode(first.value),/last/);
  let rest='';while(true){const r=await reader.read();if(r.done)break;rest+=new TextDecoder().decode(r.value);}assert.match(rest,/last/);
 }finally{await close(proxy);await close(upstream);}
});

test('private static files and internal backend routes stay inaccessible',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'wms-private-test-'));await writeFile(path.join(dir,'index.html'),'<h1>Safe</h1>');await writeFile(path.join(dir,'.env.production'),'PRIVATE_FIXTURE');await writeFile(path.join(dir,'backup.sql'),'PRIVATE_FIXTURE');
 let calls=0;const upstream=http.createServer((req,res)=>{calls++;res.end('should not be reached');});const base=await listen(upstream),server=createWebServer({dist:dir,business:base,agent:base}),url=await listen(server);
 try{
  const response=await fetch(url+'/');assert.equal(response.headers.get('x-frame-options'),'DENY');assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  for(const pathname of ['/.env.production','/backup.sql','/api/internal/shutdown','/agent/internal/shutdown','/api/internal;matrix/shutdown'])assert.equal((await fetch(url+pathname)).status,404);
  assert.equal(calls,0);
 }finally{await close(server);await close(upstream);assert.ok(path.resolve(dir).startsWith(path.resolve(tmpdir())+path.sep));await rm(dir,{recursive:true,force:true});}
});

test('login rate limit uses the real peer and covers matrix path parameters',async()=>{
 let calls=0;const upstream=http.createServer((req,res)=>{calls++;req.resume();res.writeHead(200,{'Content-Type':'application/json'}).end('{}');});
 const base=await listen(upstream),server=createWebServer({business:base,loginBurst:2,loginPerMinute:1}),url=await listen(server);
 try{
  for(let n=0;n<2;n++)assert.equal((await fetch(url+'/api/auth/login',{method:'POST',body:'{}'})).status,200);
  const blocked=await fetch(url+'/api/auth/login;matrix',{method:'POST',headers:{'X-Forwarded-For':'different-peer'},body:'{}'});
  assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'60');assert.equal(calls,2);
 }finally{await close(server);await close(upstream);}
});

test('proxy rejects oversized declared and streamed request bodies',async()=>{
 const upstream=http.createServer((req,res)=>{req.resume();if(req.url==='/api/early'){res.end('{}');return;}req.on('end',()=>res.end('{}'));});
 const base=await listen(upstream),server=createWebServer({business:base,maxBodyBytes:32}),url=await listen(server);
 try{
  assert.equal((await fetch(url+'/api/test',{method:'POST',body:'x'.repeat(33)})).status,413);
  const status=await new Promise((resolve,reject)=>{const req=http.request(url+'/api/test',{method:'POST'},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.write('x'.repeat(16));req.write('x'.repeat(32));req.end();});assert.equal(status,413);
  await new Promise(resolve=>{const req=http.request(url+'/api/early',{method:'POST'},res=>{res.resume();res.on('end',()=>{req.end('x'.repeat(64));setTimeout(resolve,25);});});req.on('error',resolve);req.write('x');});
  const ok=await fetch(url+'/api/test',{method:'POST',body:'{}'});assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'no-store');
 }finally{await close(server);await close(upstream);}
});

test('upstream mid-stream TCP reset does not crash the proxy process',async()=>{
 const upstream=http.createServer((req,res)=>{
  if(req.url==='/agent/reset'){
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   res.write('data: {"text":"partial"}\n\n');
   setTimeout(()=>res.socket.destroy(),20);
   return;
  }
  res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}');
 });
 const base=await listen(upstream),proxy=createWebServer({business:base,agent:base}),url=await listen(proxy);
 try{
  const res=await fetch(url+'/agent/reset');
  assert.equal(res.status,200);
  await assert.rejects(async()=>{await res.text();});
  assert.equal((await fetch(url+'/healthz')).status,200);
  assert.equal((await fetch(url+'/api/ok')).status,200);
 }finally{await close(proxy);await close(upstream);}
});

test('proxy blocks middle-segment matrix bypass, encoded slashes, dot-segments and hop-by-hop headers',async()=>{
 let seenHeaders=null;
 const upstream=http.createServer((req,res)=>{
  seenHeaders=req.headers;
  req.resume();
  res.writeHead(200,{'Content-Type':'application/json','Connection':'x-upstream-hop','x-upstream-hop':'drop-me'}).end('{}');
 });
 const base=await listen(upstream),server=createWebServer({business:base,agent:base,loginBurst:1,loginPerMinute:1}),url=await listen(server);
 try{
  assert.equal((await fetch(url+'/api/auth/login',{method:'POST',body:'{}'})).status,200);
  assert.equal((await fetch(url+'/api/auth;x/login',{method:'POST',body:'{}'})).status,429);
  assert.equal((await fetch(url+'/api/x/../auth/login',{method:'POST',body:'{}'})).status,429);
  assert.equal((await fetch(url+'/api/x/%2e%2e/internal/shutdown')).status,404);
  assert.equal((await fetch(url+'/api/auth%2flogin',{method:'POST',body:'{}'})).status,400);
  assert.equal((await fetch(url+'/api/test%5cfoo')).status,400);
  const res=await new Promise((resolve,reject)=>{
   const req=http.request(url+'/api/headers',{method:'GET',headers:{Connection:'x-client-hop','x-client-hop':'secret','x-keep':'yes'}},reply=>{
    reply.resume();
    reply.on('end',()=>resolve({status:reply.statusCode,headers:reply.headers}));
   });
   req.on('error',reject);
   req.end();
  });
  assert.equal(res.status,200);
  assert.equal(seenHeaders['x-client-hop'],undefined);
  assert.equal(seenHeaders['x-keep'],'yes');
  assert.equal(res.headers['x-upstream-hop'],undefined);
 }finally{await close(server);await close(upstream);}
});
