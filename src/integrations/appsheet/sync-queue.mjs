/** Pure queue transition planner. Persist transitions atomically with revision CAS; no I/O. */
export function queueOperation(state,event,now){
 const integer=v=>Number.isSafeInteger(v)&&v>=0;
 if(!integer(now)||!event||typeof event!=='object')throw Error('INVALID_EVENT');
 const actions=['CLIENT_CREATE','CLIENT_UPDATE','PHOTO_IMPORT'];
 if(event.type==='ENQUEUE'){
  if(!actions.includes(event.kind)||typeof event.operationKey!=='string'||!/^[a-f0-9]{64}$/.test(event.operationKey)||typeof event.payloadHash!=='string'||!/^[a-f0-9]{64}$/.test(event.payloadHash))throw Error('INVALID_OPERATION');
  if(state){
   if(state.operationKey!==event.operationKey||state.payloadHash!==event.payloadHash||state.kind!==event.kind)throw Error('IDEMPOTENCY_CONFLICT');
   return {...state};
  }
  return {operationKey:event.operationKey,payloadHash:event.payloadHash,kind:event.kind,status:'PENDING',attempts:0,revision:1,nextAttemptAt:now,leaseToken:null,leaseUntil:null,lastErrorCode:null};
 }
 if(!state)throw Error('MISSING_OPERATION');
 if(!integer(event.expectedRevision)||event.expectedRevision!==state.revision)throw Error('REVISION_CONFLICT');
 const MAX_ATTEMPTS=5, LEASE_MS=120000;
 const next=(patch)=>({...state,...patch,revision:state.revision+1});
 const retry=(error)=>next({status:state.attempts>=MAX_ATTEMPTS?'DEAD_LETTER':'RETRY',nextAttemptAt:state.attempts>=MAX_ATTEMPTS?null:now+Math.min(3600000,30000*2**Math.max(0,state.attempts-1)),leaseToken:null,leaseUntil:null,lastErrorCode:error});
 if(event.type==='EXPIRE'){
  if(state.status!=='RUNNING'||now<state.leaseUntil)throw Error('LEASE_NOT_EXPIRED');
  // Unknown external outcome must be reconciled, not blindly retried.
  return next({status:'REVIEW',nextAttemptAt:null,leaseToken:null,leaseUntil:null,lastErrorCode:'LEASE_EXPIRED_UNKNOWN_OUTCOME'});
 }
 if(event.type==='CLAIM'){
  if(!['PENDING','RETRY'].includes(state.status)||now<state.nextAttemptAt||state.attempts>=MAX_ATTEMPTS)throw Error('NOT_READY');
  if(typeof event.leaseToken!=='string'||!/^[a-f0-9]{64}$/.test(event.leaseToken))throw Error('INVALID_LEASE');
  return next({status:'RUNNING',attempts:state.attempts+1,leaseToken:event.leaseToken,leaseUntil:now+LEASE_MS,nextAttemptAt:null});
 }
 if(state.status!=='RUNNING'||event.leaseToken!==state.leaseToken||now>=state.leaseUntil)throw Error('STALE_LEASE');
 if(event.type==='COMPLETE')return next({status:'DONE',nextAttemptAt:null,leaseToken:null,leaseUntil:null,lastErrorCode:null});
 if(event.type==='FAIL'){
  const codes=['TEMPORARY_UNAVAILABLE','RATE_LIMITED','VALIDATION_FAILED','CONFLICT','UNKNOWN_OUTCOME'];
  if(!codes.includes(event.errorCode))throw Error('INVALID_ERROR_CODE');
  if(['TEMPORARY_UNAVAILABLE','RATE_LIMITED'].includes(event.errorCode)&&event.confirmedNoWrite===true)return retry(event.errorCode);
  return next({status:'REVIEW',nextAttemptAt:null,leaseToken:null,leaseUntil:null,lastErrorCode:event.errorCode});
 }
 throw Error('INVALID_EVENT');
}
