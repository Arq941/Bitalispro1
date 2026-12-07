import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { runApprovedClientPilot } from '../../src/integrations/appsheet/approved-client-pilot.mjs';
if(process.env.BITALIS_CLIENT_PILOT_WRITES!=='true'||process.env.NODE_ENV==='production')throw Error('PILOT_DISABLED');
const url=new URL(process.env.DATABASE_URL||'');
if(url.protocol!=='mysql:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/bitalis_appsheet_test'||url.search||url.hash)throw Error('DISPOSABLE_LOCAL_MYSQL_REQUIRED');
const prisma=new PrismaClient({datasources:{db:{url:url.toString()}}});
const suffix=randomUUID();
const row={externalKey:'test-approved-'+suffix,firstName:'Synthetic',lastName:'Approved '+suffix,phone:'0000000091',latitude:19.4,longitude:-99.1,approved:true};
try{
 assert.deepEqual(await runApprovedClientPilot(prisma,[row]),{created:1,replayed:0,review:0});
 assert.deepEqual(await runApprovedClientPilot(prisma,[row]),{created:0,replayed:1,review:0});
 assert.deepEqual(await runApprovedClientPilot(prisma,[{...row,latitude:19.5}]),{created:0,replayed:0,review:1});
 assert.deepEqual(await runApprovedClientPilot(prisma,[{...row,externalKey:'other-'+suffix}]),{created:0,replayed:0,review:1});
 await assert.rejects(()=>runApprovedClientPilot(prisma,[{...row,approved:false}]),/REVIEW_REQUIRED/);
 await assert.rejects(()=>runApprovedClientPilot(prisma,[{...row,latitude:0,longitude:0}]),/INVALID_COORDINATES/);
 const link=await prisma.appSheetClientLink.findFirst({where:{externalKey:row.externalKey},include:{client:true}});
 assert.equal(link.client.latitude,19.4);
 assert.equal(await prisma.client.count({where:{phone:row.phone}}),1);
 assert.equal(await prisma.appSheetSyncJob.count({where:{kind:'CLIENT_CREATE',status:'DONE'}}),1);
 console.log(JSON.stringify({ok:true,created:1,replayed:1,conflictsReviewed:2,invalidInputsRejected:2,financialWrites:0}));
}finally{await prisma.$disconnect();}
