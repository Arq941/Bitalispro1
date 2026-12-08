import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePreflight } from '../../src/integrations/appsheet/preflight.mjs';
const record={externalKey:'test-1',hasName:true,hasPhone:true,hasLocation:true};
const base={protocolVersion:1,mode:'SYNTHETIC_DRY_RUN',records:[record]};
test('complete and review counts; never writes',()=>{
 const result=validatePreflight({...base,records:[record,{...record,externalKey:'test-2',hasPhone:false}]});
 assert.deepEqual(result,{ok:true,mode:'SYNTHETIC_DRY_RUN',protocolVersion:1,received:2,complete:1,needsReview:1,writes:0});
});
for(const [label,input,code] of [
 ['duplicate keys',{...base,records:[record,record]},'DUPLICATE_EXTERNAL_KEY'],
 ['non synthetic id',{...base,records:[{...record,externalKey:'real-1'}]},'INVALID_RECORD'],
 ['unexpected personal-data field',{...base,records:[{...record,name:'sample'}]},'INVALID_RECORD'],
 ['empty batch',{...base,records:[]},'INVALID_BATCH_SIZE'],
 ['oversized batch',{...base,records:Array.from({length:26},(_,i)=>({...record,externalKey:'test-'+i}))},'INVALID_BATCH_SIZE'],
 ['import mode',{...base,mode:'IMPORT'},'INVALID_CONTRACT'],
 ['invalid body',null,'INVALID_BODY'],
 ['incorrect field type',{...base,records:[{...record,hasPhone:'true'}]},'INVALID_RECORD']
])test(label,()=>assert.deepEqual(validatePreflight(input),{ok:false,code}));
