import { Prisma } from '@prisma/client';
import { PrismaService } from '@/src/database/prisma.service';
import { queueOperation } from './sync-queue.mjs';

type QueueState = {
 operationKey:string;payloadHash:string;kind:string;status:string;attempts:number;revision:number;
 nextAttemptAt:number|null;leaseToken:string|null;leaseUntil:number|null;lastErrorCode:string|null;
};
type Stored = Omit<QueueState,'nextAttemptAt'|'leaseUntil'> & {nextAttemptAt:Date|null;leaseUntil:Date|null};
type QueueEvent =
 | {type:'ENQUEUE';kind:'CLIENT_CREATE'|'CLIENT_UPDATE'|'PHOTO_IMPORT';operationKey:string;payloadHash:string}
 | {type:'CLAIM';expectedRevision:number;leaseToken:string}
 | {type:'COMPLETE';expectedRevision:number;leaseToken:string}
 | {type:'FAIL';expectedRevision:number;leaseToken:string;errorCode:string;confirmedNoWrite?:boolean}
 | {type:'EXPIRE';expectedRevision:number};

function fromStored(row:Stored):QueueState{
 const {operationKey,payloadHash,kind,status,attempts,revision,nextAttemptAt,leaseToken,leaseUntil,lastErrorCode}=row;
 return {operationKey,payloadHash,kind,status,attempts,revision,nextAttemptAt:nextAttemptAt?.getTime()??null,leaseToken,leaseUntil:leaseUntil?.getTime()??null,lastErrorCode};
}
function toStored(state:QueueState):Stored{
 return {...state,nextAttemptAt:state.nextAttemptAt===null?null:new Date(state.nextAttemptAt),leaseUntil:state.leaseUntil===null?null:new Date(state.leaseUntil)};
}
function transition(state:QueueState|null,event:QueueEvent):QueueState{
 // The pure state machine validates revisions, leases, types and allowed transitions.
 return queueOperation(state,event,Date.now()) as QueueState;
}
/**
 * Internal queue metadata adapter; no business payload or external operation is executed.
 * Disabled by default and forbidden in production even if the test flag is set.
 * Never expose these methods directly through an unauthenticated API.
 */
export async function persistQueueTransition(operationKey:string,event:QueueEvent):Promise<QueueState>{
 if(process.env.NODE_ENV==='production'||process.env.BITALIS_APPSHEET_QUEUE_TEST_WRITES!=='true')throw Error('QUEUE_TEST_WRITES_DISABLED');
 if(!/^[a-f0-9]{64}$/.test(operationKey))throw Error('INVALID_OPERATION_KEY');
 if(event.type==='ENQUEUE'&&event.operationKey!==operationKey)throw Error('OPERATION_KEY_MISMATCH');
 const prisma=PrismaService.getInstance();
 try{
  return await prisma.$transaction(async tx=>{
   const row=await tx.appSheetSyncJob.findUnique({where:{operationKey}});
   const state=row?fromStored(row):null;
   const next=transition(state,event);
   if(!row){
    await tx.appSheetSyncJob.create({data:toStored(next)});
    return next;
   }
   if(next.revision===row.revision)return next;
   const {operationKey:ignored,...data}=toStored(next);
   const updated=await tx.appSheetSyncJob.updateMany({where:{operationKey,revision:row.revision},data});
   if(updated.count!==1)throw Error('REVISION_CONFLICT');
   return next;
  });
 }catch(error){
  // Concurrent identical enqueue: read after the failed transaction and validate replay.
  if(event.type==='ENQUEUE'&&error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'){
   const current=await prisma.appSheetSyncJob.findUnique({where:{operationKey}});
   if(current)return transition(fromStored(current),event);
  }
  throw error;
 }
}
