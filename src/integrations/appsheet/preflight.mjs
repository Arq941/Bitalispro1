/** Strict synthetic-only protocol. No persistence or customer data. */
/** @param {any} input */
export function validatePreflight(input) {
 if(!input||typeof input!=='object'||Array.isArray(input))return {ok:false,code:'INVALID_BODY'};
 const keys=Object.keys(input);
 if(keys.length!==3||!keys.every(k=>['protocolVersion','mode','records'].includes(k))||input.protocolVersion!==1||input.mode!=='SYNTHETIC_DRY_RUN'||!Array.isArray(input.records))return {ok:false,code:'INVALID_CONTRACT'};
 if(input.records.length<1||input.records.length>25)return {ok:false,code:'INVALID_BATCH_SIZE'};
 const seen=new Set();let complete=0,needsReview=0;
 for(const row of input.records){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==4||!Object.keys(row).every(k=>['externalKey','hasName','hasPhone','hasLocation'].includes(k)))return {ok:false,code:'INVALID_RECORD'};
  if(typeof row.externalKey!=='string'||!/^test-[a-zA-Z0-9_-]{1,64}$/.test(row.externalKey)||typeof row.hasName!=='boolean'||typeof row.hasPhone!=='boolean'||typeof row.hasLocation!=='boolean')return {ok:false,code:'INVALID_RECORD'};
  if(seen.has(row.externalKey))return {ok:false,code:'DUPLICATE_EXTERNAL_KEY'};
  seen.add(row.externalKey);
  if(row.hasName&&row.hasPhone&&row.hasLocation)complete++;else needsReview++;
 }
 return {ok:true,mode:'SYNTHETIC_DRY_RUN',protocolVersion:1,received:input.records.length,complete,needsReview,writes:0};
}
