// Synthetic MySQL pilot. All writes are rolled back, even on success.
// Run only after generating the MySQL client and preparing a disposable schema.
import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { identityKey, snapshotHash, planClientSync } from '../../src/integrations/appsheet/client-sync-plan.mjs';

if(process.env.BITALIS_SYNTHETIC_PILOT!=='true')throw Error('PILOT_DISABLED');
if(process.env.NODE_ENV==='production')throw Error('PRODUCTION_FORBIDDEN');
const url=new URL(process.env.DATABASE_URL||'');
if(url.protocol!=='mysql:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/bitalis_appsheet_test'||url.search||url.hash)throw Error('DISPOSABLE_LOCAL_MYSQL_REQUIRED');

const prisma=new PrismaClient({datasources:{db:{url:url.toString()}}});
const rollback=new Error('EXPECTED_SYNTHETIC_ROLLBACK');
const suffix=randomUUID();
const rows=Array.from({length:3},(_,i)=>({
 externalKey:'test-pilot-'+suffix+'-'+i,
 clientId:'test-'+suffix+'-'+i,
 clientNumber:'test-'+suffix+'-'+i,
 fullName:'Synthetic Pilot '+i,
 phone:'000000000'+i,
 latitude:19.4,longitude:-99.1
}));
try{
 try{
  await prisma.$transaction(async tx=>{
   for(const row of rows){
    const hash=snapshotHash({fullName:row.fullName,phone:row.phone,latitude:row.latitude,longitude:row.longitude});
    await tx.client.create({data:{id:row.clientId,clientNumber:row.clientNumber,firstName:'Synthetic',lastName:'Pilot '+rows.indexOf(row),phone:row.phone,latitude:row.latitude,longitude:row.longitude,status:'PROSPECT'}});
    await tx.appSheetClientLink.create({data:{identityKey:identityKey(row.externalKey),externalKey:row.externalKey,clientId:row.clientId,sourceHash:hash,targetHash:hash}});
   }
   const links=await tx.appSheetClientLink.findMany({where:{clientId:{in:rows.map(r=>r.clientId)}},include:{client:true}});
   assert.equal(links.length,3);
   const source=rows.map(row=>({externalKey:row.externalKey,hash:snapshotHash({fullName:row.fullName,phone:row.phone,latitude:row.latitude,longitude:row.longitude})}));
   const targets=links.map(l=>({id:l.clientId,hash:snapshotHash({fullName:l.client.firstName+' '+l.client.lastName,phone:l.client.phone,latitude:l.client.latitude,longitude:l.client.longitude})}));
   const mapped=links.map(l=>({externalKey:l.externalKey,targetId:l.clientId,sourceHash:l.sourceHash,targetHash:l.targetHash}));
   const repeat=planClientSync({source,links:mapped,targets});
   assert.equal(repeat.counts.NO_CHANGE,3);
   assert.equal(repeat.writes,0);
   const modified=source.map((r,i)=>i===0?{...r,hash:snapshotHash({fullName:'Synthetic Edited'})}:r);
   const delta=planClientSync({source:modified,links:mapped,targets});
   assert.equal(delta.counts.PROPOSE_UPDATE,1);
   assert.equal(delta.counts.NO_CHANGE,2);
   throw rollback;
  },{timeout:15000});
  throw Error('ROLLBACK_NOT_TRIGGERED');
 }catch(error){if(error!==rollback)throw error;}
 const [clients,links]=await Promise.all([
  prisma.client.count({where:{id:{in:rows.map(r=>r.clientId)}}}),
  prisma.appSheetClientLink.count({where:{clientId:{in:rows.map(r=>r.clientId)}}})
 ]);
 assert.equal(clients,0);assert.equal(links,0);
 console.log(JSON.stringify({ok:true,syntheticClients:3,replayNoChange:3,proposedUpdates:1,persistedClients:0,persistedLinks:0}));
}finally{await prisma.$disconnect();}
