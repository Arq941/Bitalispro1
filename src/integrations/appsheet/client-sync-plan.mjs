import { createHash } from 'node:crypto';
const clean=v=>String(v??'').trim();
const hash=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const validHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const identityKey=externalKey=>hash(['ROOTS_V1','CLIENT',clean(externalKey)]);
// Source and target snapshots must be projected to the same approved field set.
// null means missing/unknown; never infer deletes or use names as identities.
export function snapshotHash(row){
 const keys=['fullName','phone','secondaryPhone','latitude','longitude','address','neighborhood'];
 const values=keys.map(k=>row[k]===undefined?null:row[k]);
 for(const v of values){if(v!==null&&typeof v!=='string'&&!(typeof v==='number'&&Number.isFinite(v)))throw Error('INVALID_SNAPSHOT');}
 return hash(values);
}
function index(rows,key){const m=new Map();for(const row of rows){const k=key(row);const a=m.get(k)||[];a.push(row);m.set(k,a)}return m;}
/** Plan only. Inputs must be from a restricted environment. No writes or network. */
export function planClientSync({source,links,targets,possibleMatches={}}){
 if(!Array.isArray(source)||!Array.isArray(links)||!Array.isArray(targets))throw Error('INVALID_INPUT');
 const sourceKeys=index(source,r=>clean(r.externalKey));
 const linked=index(links,r=>clean(r.externalKey));
 const linkedTargets=index(links,r=>clean(r.targetId));
 const targetRows=index(targets,r=>clean(r.id));
 const decisions=[];
 for(const row of source){
  const key=clean(row.externalKey), mappings=linked.get(key)||[];
  let action,reason;
  if(!key||key.length>191){action='REVIEW';reason='INVALID_EXTERNAL_KEY';}
  else if(sourceKeys.get(key).length!==1){action='REVIEW';reason='DUPLICATE_SOURCE_KEY';}
  else if(mappings.length>1){action='REVIEW';reason='DUPLICATE_LINK';}
  else if(!validHash(row.hash)){action='REVIEW';reason='INVALID_SOURCE_HASH';}
  else if(mappings.length===0){
   const candidates=Object.hasOwn(possibleMatches,key)?possibleMatches[key]:null;
   // An explicit empty candidate list is required; unknown is not proof of absence.
   if(!Array.isArray(candidates)){action='REVIEW';reason='MATCH_CHECK_MISSING';}
   else if(candidates.length){action='REVIEW';reason='POSSIBLE_EXISTING_CLIENT';}
   else {action='PROPOSE_CREATE';reason='UNLINKED_NO_CANDIDATES';}
  }else{
   const link=mappings[0],tid=clean(link.targetId),t=targetRows.get(tid)||[];
   if(!tid||linkedTargets.get(tid)?.length!==1){action='REVIEW';reason='SHARED_TARGET';}
   else if(t.length!==1){action='REVIEW';reason='TARGET_MISSING_OR_DUPLICATE';}
   else if(!validHash(t[0].hash)||!validHash(link.sourceHash)||!validHash(link.targetHash)){action='REVIEW';reason='BASELINE_MISSING';}
   else{
    const src=row.hash!==link.sourceHash,dst=t[0].hash!==link.targetHash;
    if(src&&dst){action='REVIEW';reason='BOTH_CHANGED';}
    else if(dst){action='REVIEW';reason='TARGET_CHANGED';}
    else if(src){action='PROPOSE_UPDATE';reason='SOURCE_CHANGED';}
    else {action='NO_CHANGE';reason='UNCHANGED';}
   }
  }
  decisions.push({externalKey:key,action,reason});
 }
 for(const link of links){if(!sourceKeys.has(clean(link.externalKey)))decisions.push({externalKey:clean(link.externalKey),action:'REVIEW',reason:'SOURCE_MISSING_NO_DELETE'});}
 const counts={};for(const d of decisions)counts[d.action]=(counts[d.action]||0)+1;
 return {mode:'DRY_RUN',counts,decisions,writes:0};
}
