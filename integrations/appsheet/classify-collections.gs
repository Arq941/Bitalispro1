/** Read-only classification. No payment posting, no network, no spreadsheet writes. */
function classifyAppSheetCollections(){
 const id=PropertiesService.getScriptProperties().getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
 if(!id)throw Error('Configure BITALIS_SOURCE_SPREADSHEET_ID');
 const sheet=SpreadsheetApp.openById(id).getSheetByName('COBROS');
 if(!sheet)throw Error('Falta COBROS');
 const result=classifyCollections_(sheet.getDataRange().getValues());
 console.log(JSON.stringify(result.summary));return result.summary;
}
function classifyCollections_(table){
 const clean=v=>String(v??'').trim();
 if(!Array.isArray(table)||!table.length)throw Error('Falta COBROS');
 const headers=table[0].map(clean),required=['ID_CC','IMPORTE ABONADO','ANULADO','ARCHIVADO','RESULTADO_COBRO'];
 for(const h of required)if(headers.filter(x=>x===h).length!==1)throw Error('Encabezado ausente o ambiguo: '+h);
 const ix=Object.fromEntries(required.map(h=>[h,headers.indexOf(h)]));
 const flag=v=>v===true||['TRUE','SI','SÍ','1','VERDADERO'].includes(clean(v).toUpperCase())?'TRUE':v===false||['FALSE','NO','0','FALSO'].includes(clean(v).toUpperCase())?'FALSE':clean(v)===''?'UNKNOWN':'INVALID';
 const summary={total:0,byAmount:{},byArchive:{},byVoid:{},byClassification:{},duplicateKeys:0};
 const seen=new Set(),issues=[];
 const add=(o,k)=>o[k]=(o[k]||0)+1;
 for(let i=1;i<table.length;i++){
  const r=table[i],id=clean(r[ix.ID_CC]);if(!id)continue;
  summary.total++;
  const raw=r[ix['IMPORTE ABONADO']],amount=typeof raw==='number'&&Number.isFinite(raw)?raw:null;
  const amountKind=amount===null?(clean(raw)===''?'EMPTY':'INVALID'):amount>0?'POSITIVE':amount===0?'ZERO':'NEGATIVE';
  const archived=flag(r[ix.ARCHIVADO]),voided=flag(r[ix.ANULADO]),outcome=clean(r[ix.RESULTADO_COBRO]).toUpperCase();
  add(summary.byAmount,amountKind);add(summary.byArchive,archived);add(summary.byVoid,voided);
  let category;
  if(seen.has(id)){summary.duplicateKeys++;category='DUPLICATE_REVIEW'}
  else if(voided==='TRUE')category='VOID_HISTORY_ONLY';
  else if(voided==='INVALID'||archived==='INVALID'||amountKind==='EMPTY'||amountKind==='INVALID'||amountKind==='NEGATIVE')category='INVALID_REVIEW';
  else if(amountKind==='POSITIVE'&&['NO PAGO','REAGENDO'].includes(outcome))category='CONTRADICTORY_REVIEW';
  else if(amountKind==='ZERO'&&outcome==='PAGO')category='CONTRADICTORY_REVIEW';
  else if(amountKind==='ZERO')category='NON_PAYMENT_EVENT_REVIEW';
  else if(archived==='TRUE')category='ARCHIVED_PAYMENT_CANDIDATE';
  else category='PAYMENT_CANDIDATE_REVIEW';
  seen.add(id);add(summary.byClassification,category);
  issues.push({row:i+1,category,archived,voided,eligibleForFinancialWrite:false});
 }
 return {mode:'READ_ONLY',summary,issues};
}
