import {createHash} from 'node:crypto';
import {identityKey,snapshotHash} from './client-sync-plan.mjs';
import {queueOperation} from './sync-queue.mjs';

const digest=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const clean=v=>typeof v==='string'?v.trim():'';
const normalizePhone=v=>{const p=clean(v).replace(/[\s().-]/g,'');return /^(?:\+?52)?\d{10}$/.test(p)?p.slice(-10):null;};
const normalizeName=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ');
function validate(row){
 if(!row||typeof row!=='object'||Array.isArray(row))throw Error('INVALID_RECORD');
 const keys=['externalKey','firstName','lastName','phone','latitude','longitude','approved'];
 if(Object.keys(row).length!==keys.length||!Object.keys(row).every(k=>keys.includes(k))||row.approved!==true)throw Error('REVIEW_REQUIRED');
 const externalKey=clean(row.externalKey),firstName=clean(row.firstName),lastName=clean(row.lastName),phone=normalizePhone(row.phone);
 const latitude=row.latitude,longitude=row.longitude;
 if(!externalKey||externalKey.length>191||!firstName||firstName.length>100||!lastName||lastName.length>100||!phone)throw Error('INVALID_IDENTITY');
 if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180||(latitude===0&&longitude===0))throw Error('INVALID_COORDINATES');
 return {externalKey,firstName,lastName,phone,latitude,longitude};
}
function project(row){return {fullName:row.firstName+' '+row.lastName,phone:row.phone,latitude:row.latitude,longitude:row.longitude};}
function toDb(state){return {...state,nextAttemptAt:state.nextAttemptAt===null?null:new Date(state.nextAttemptAt),leaseUntil:state.leaseUntil===null?null:new Date(state.leaseUntil)};}

/**
 * Explicitly approved creation-only pilot. Never updates existing client details,
 * addresses, media, sales or balances. Requires an isolated local test database.
 * No network endpoint and no automatic trigger.
 */
export async function runApprovedClientPilot(prisma, input){
 if(process.env.NODE_ENV==='production'||process.env.BITALIS_CLIENT_PILOT_WRITES!=='true')throw Error('PILOT_DISABLED');
 const url=new URL(process.env.DATABASE_URL||'');
 if(url.protocol!=='mysql:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/bitalis_appsheet_test'||url.search||url.hash)throw Error('DISPOSABLE_LOCAL_MYSQL_REQUIRED');
 if(!Array.isArray(input)||input.length<1||input.length>10)throw Error('INVALID_BATCH_SIZE');
 const rows=input.map(validate),ids=new Set(),phones=new Set(),names=new Set();
 for(const row of rows){const key=identityKey(row.externalKey),name=normalizeName(row.firstName+' '+row.lastName);
  if(ids.has(key)||phones.has(row.phone)||names.has(name))throw Error('BATCH_IDENTITY_CONFLICT');
  ids.add(key);phones.add(row.phone);names.add(name);
 }
 return prisma.$transaction(async tx=>{
  // Detect pre-existing identities conservatively; do not auto-merge.
  const existing=await tx.client.findMany({select:{id:true,firstName:true,lastName:true,secondLastName:true,phone:true,secondaryPhone:true}});
  const result={created:0,replayed:0,review:0};
  for(const row of rows){
   const key=identityKey(row.externalKey),hash=snapshotHash(project(row));
   const operationKey=digest(['ROOTS_V1','PILOT_CREATE',key]);
   const payloadHash=digest([row.externalKey,row.firstName,row.lastName,row.phone,row.latitude,row.longitude]);
   const link=await tx.appSheetClientLink.findUnique({where:{identityKey:key},include:{client:true}});
   const job=await tx.appSheetSyncJob.findUnique({where:{operationKey}});
   if(link||job){
    if(link&&job&&job.status==='DONE'&&job.payloadHash===payloadHash&&link.sourceHash===hash&&link.targetHash===snapshotHash(project(link.client))&&link.externalKey===row.externalKey)result.replayed++;
    else result.review++;
    continue;
   }
   const name=normalizeName(row.firstName+' '+row.lastName);
   if(existing.some(c=>[c.phone,c.secondaryPhone].some(p=>normalizePhone(p)===row.phone)||normalizeName([c.firstName,c.lastName,c.secondLastName].filter(Boolean).join(' '))===name)){
    result.review++;continue;
   }
   const now=Date.now(),lease=digest(['LOCAL_PILOT',operationKey,now]);
   const pending=queueOperation(null,{type:'ENQUEUE',kind:'CLIENT_CREATE',operationKey,payloadHash},now);
   const running=queueOperation(pending,{type:'CLAIM',expectedRevision:pending.revision,leaseToken:lease},now);
   const client=await tx.client.create({data:{clientNumber:'AS-'+key.slice(0,32),firstName:row.firstName,lastName:row.lastName,phone:row.phone,latitude:row.latitude,longitude:row.longitude,status:'PROSPECT',customerType:'APPSHEET_PILOT'}});
   await tx.appSheetClientLink.create({data:{identityKey:key,externalKey:row.externalKey,clientId:client.id,sourceHash:hash,targetHash:snapshotHash(project(client))}});
   const done=queueOperation(running,{type:'COMPLETE',expectedRevision:running.revision,leaseToken:lease},now);
   await tx.appSheetSyncJob.create({data:toDb(done)});
   existing.push({id:client.id,firstName:client.firstName,lastName:client.lastName,secondLastName:null,phone:client.phone,secondaryPhone:null});
   result.created++;
  }
  return result;
 },{isolationLevel:'Serializable',timeout:20000});
}
