// Real HTTP checks against a local Next.js test server. No production or private data.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
if(process.env.NODE_ENV==='production')throw Error('PRODUCTION_FORBIDDEN');
const port=3947, origin='http://127.0.0.1:'+port;
const key=randomBytes(32).toString('hex');
const path='/api/integrations/appsheet/preflight';
async function run(enabled){
 const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{env:{...process.env,NODE_ENV:'development',BITALIS_APPSHEET_PREFLIGHT_ENABLED:String(enabled),BITALIS_APPSHEET_PREFLIGHT_KEY:key,JWT_SECRET:randomBytes(32).toString('hex'),NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','inherit','inherit']});
 const auth={authorization:'Bearer '+key};
 const json={...auth,'content-type':'application/json'};
 const payload={protocolVersion:1,mode:'SYNTHETIC_DRY_RUN',records:[{externalKey:'test-http-1',hasName:true,hasPhone:true,hasLocation:true}]};
 const post=(body,headers=json)=>({method:'POST',headers,body});
 async function expect(status,options={},code){
  const response=await fetch(origin+path,{...options,redirect:'manual',signal:AbortSignal.timeout(60000)});
  assert.equal(response.status,status);
  const result=await response.json();
  if(code)assert.equal(result.code,code);
  if(status===200){assert.equal(result.ok,true);assert.equal(result.writes,0);}
  assert.match(response.headers.get('cache-control')||'',/no-store/);
  return result;
 }
 try{
  let ready=false;
  for(let i=0;i<60;i++){
   if(child.exitCode!==null)throw Error('TEST_SERVER_EXITED');
   try{await fetch(origin+path,{headers:auth,signal:AbortSignal.timeout(30000)});ready=true;break;}catch{await sleep(1000);}
  }
  assert.equal(ready,true);
  if(!enabled){await expect(503,{headers:auth},'INTEGRATION_DISABLED');return 1;}
  await expect(401,{},'UNAUTHORIZED');
  await expect(401,{headers:{authorization:'Bearer '+'0'.repeat(64)}},'UNAUTHORIZED');
  await expect(200,{headers:auth});
  const result=await expect(200,post(JSON.stringify(payload)));
  assert.equal(result.received,1);assert.equal(result.complete,1);
  await expect(400,post(JSON.stringify({...payload,records:[{...payload.records[0],externalKey:'real-client'}]})),'INVALID_RECORD');
  await expect(400,post('{broken'),'INVALID_BODY');
  await expect(415,post('invalid',{...auth,'content-type':'text/plain'}),'UNSUPPORTED_MEDIA_TYPE');
  await expect(413,post(JSON.stringify({padding:'x'.repeat(9000)})),'PAYLOAD_TOO_LARGE');
  const outside=await fetch(origin+'/api/admin/integrations/appsheet/status',{headers:auth,redirect:'manual',signal:AbortSignal.timeout(60000)});
  assert.equal(outside.status,401);
  return 9;
 }finally{
  child.kill('SIGTERM');
  if(child.exitCode===null)await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(5000)]);
  if(child.exitCode===null)child.kill('SIGKILL');
 }
}
const checks=await run(false)+await run(true);
console.log(JSON.stringify({ok:true,httpChecks:checks,realDataWrites:0}));
