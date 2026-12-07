// BITALIS / ROOTS V1 — paquete de instalacion manual.
// Alternativa a instalar los seis .gs individuales. No instalar ambos.
// Solo lectura; no triggers, importaciones ni cambios en hojas.

// ===== audit.gs =====
/**
 * BITALIS + AppSheet, phase 1. Read-only preflight, no HTTP, no database writes,
 * no triggers, no personal records in logs. In Apps Script set a script
 * property BITALIS_SOURCE_SPREADSHEET_ID to the source workbook ID.
 * Run auditAppSheetSource manually and review aggregate execution logs.
 * Requires read access to the workbook. No credentials belong in Git.
 */
function auditAppSheetSource() {
  const id = PropertiesService.getScriptProperties().getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
  if (!id) throw new Error('Configure BITALIS_SOURCE_SPREADSHEET_ID in Script Properties.');
  const ss = SpreadsheetApp.openById(id);
  const names = ['CLIENTES','VENTAS','COBROS','VENTA DET PROD','PLAN_PAGOS','CLIENTE_FOTOS','SEGUIMIENTO_CLIENTES','OPORTUNIDADES'];
  const tables = {};
  for (const name of names) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) throw new Error('Missing sheet: ' + name);
    tables[name] = sheet.getDataRange().getValues();
  }
  const report = auditTables_(tables);
  console.log(JSON.stringify(report));
  return report;
}

function auditTables_(tables) {
  const clean=v=>String(v??'').trim();
  const spec={
    CLIENTES:{key:['ID_CLIENTE','IDCLIENTE']},
    VENTAS:{key:['ID_V'],ref:'ID_CLIENTE',target:'CLIENTES'},
    COBROS:{key:['ID_CC'],ref:'ID_V',target:'VENTAS'},
    'VENTA DET PROD':{key:['ID_P'],ref:'ID_V',target:'VENTAS'},
    PLAN_PAGOS:{key:['ID_CUOTA'],ref:'ID_V',target:'VENTAS'},
    CLIENTE_FOTOS:{key:['ID_FOTO'],ref:'ID_CLIENTE',target:'CLIENTES'},
    SEGUIMIENTO_CLIENTES:{key:['ID_SEGUIMIENTO'],ref:'ID_CLIENTE',target:'CLIENTES'},
    OPORTUNIDADES:{key:['ID_OPORTUNIDAD'],ref:'ID_CLIENTE',target:'CLIENTES'}
  };
  const indexes={}, prepared={}, result={};
  for(const [name,rule] of Object.entries(spec)){
    const table=tables[name]; if(!Array.isArray(table)||!table.length) throw new Error('Falta tabla o encabezado: '+name);
    const headers=table[0].map(clean);
    const required=[...rule.key,...(rule.ref?[rule.ref]:[]),...(name==='CLIENTE_FOTOS'?['FOTO']:[])];
    for(const h of required)if(headers.filter(x=>x===h).length!==1)throw new Error('Encabezado requerido ausente o ambiguo: '+name+' / '+h);
    const keyIdx=rule.key.map(h=>headers.indexOf(h));
    const set=new Set(), accepted=[];
    const metrics={keyedRows:0,distinctKeys:0,duplicates:0,unkeyedNonemptyRows:0,conflictingKeys:0};
    if(name==='CLIENTES')metrics.fallbackOnly=0;
    for(const row of table.slice(1)){
      const keys=keyIdx.map(i=>clean(row[i])).filter(Boolean);
      if(!keys.length){if(row.some(v=>clean(v)!==''))metrics.unkeyedNonemptyRows++;continue}
      metrics.keyedRows++;
      if(new Set(keys).size>1){metrics.conflictingKeys++;continue}
      if(name==='CLIENTES'&&keyIdx.some(i=>!clean(row[i])))metrics.fallbackOnly++;
      const k=keys[0]; if(set.has(k))metrics.duplicates++;else set.add(k);
      accepted.push(row);
    }
    metrics.distinctKeys=set.size; indexes[name]=set;
    prepared[name]={headers,accepted};result[name]=metrics;
  }
  for(const [name,rule] of Object.entries(spec)){
    if(!rule.ref)continue;
    const {headers,accepted}=prepared[name], idx=headers.indexOf(rule.ref), m=result[name];
    Object.assign(m,{linked:0,missingReference:0,unmatchedReference:0});
    for(const row of accepted){
      const ref=clean(row[idx]);if(!ref)m.missingReference++;else if(indexes[rule.target].has(ref))m.linked++;else m.unmatchedReference++;
    }
    if(name==='CLIENTE_FOTOS')m.withPath=accepted.filter(r=>clean(r[headers.indexOf('FOTO')])).length;
  }
  return {mode:'READ_ONLY',counts:result,requiresReconciliation:Object.values(result).some(m=>m.duplicates||m.unkeyedNonemptyRows||m.conflictingKeys||m.missingReference||m.unmatchedReference)};
}

// ===== reconcile.gs =====
/**
 * Read-only historical reconciliation. Never applies a suggested association.
 * Set BITALIS_SOURCE_SPREADSHEET_ID in Apps Script project properties.
 * Run reconcileAppSheetSource to log aggregate metrics only.
 * The internal result contains private record IDs; never publish or log it.
 */
function reconcileAppSheetSource(){
 const id=PropertiesService.getScriptProperties().getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
 if(!id)throw Error('Configure BITALIS_SOURCE_SPREADSHEET_ID');
 const ss=SpreadsheetApp.openById(id),tables={};
 for(const name of ['CLIENTES','VENTAS','COBROS','VENTA DET PROD','SEGUIMIENTO_CLIENTES']){
  const sheet=ss.getSheetByName(name);if(!sheet)throw Error('Falta tabla: '+name);
  tables[name]=sheet.getDataRange().getValues();
 }
 const result=reconcileTables_(tables);
 const summary={mode:result.mode,duplicateSaleNumbers:result.duplicateSaleNumbers,summary:result.summary,totalIssues:result.issues.length};
 console.log(JSON.stringify(summary));return summary;
}

function reconcileTables_(tables){
 const clean=v=>String(v??'').trim();
 const normName=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ');
 const normPhone=v=>clean(v).replace(/\D/g,'');
 function read(name,required){
  const t=tables[name];if(!Array.isArray(t)||!t.length)throw Error('Falta tabla: '+name);
  const h=t[0].map(clean);for(const k of required)if(h.filter(x=>x===k).length!==1)throw Error('Encabezado ausente o ambiguo: '+name+' / '+k);
  return t.slice(1).map((r,i)=>({row:i+2,get:k=>h.includes(k)?clean(r[h.indexOf(k)]):''}));
 }
 const clients=read('CLIENTES',['ID_CLIENTE','IDCLIENTE','NOMBRE CLIENTE','CELULAR']);
 const sales=read('VENTAS',['ID_V','ID_CLIENTE','NUM_VENTA','NOMBRE CLIENTE','CELULAR']);
 const payments=read('COBROS',['ID_CC','ID_V','NUM_VENTA','NOMBRE CLIENTE','ID_CLIENTE']);
 const detail=read('VENTA DET PROD',['ID_P','ID_V','NUM_VENTA']);
 const visits=read('SEGUIMIENTO_CLIENTES',['ID_SEGUIMIENTO','ID_CLIENTE','CLIENTE']);
 const ck=r=>r.get('ID_CLIENTE')||r.get('IDCLIENTE'),sk=r=>r.get('ID_V');
 function index(rows,key){const m=new Map();for(const r of rows){const k=key(r);if(k){const a=m.get(k)||[];a.push(r);m.set(k,a)}}return m}
 const ci=index(clients.filter(r=>!(r.get('IDCLIENTE')&&r.get('ID_CLIENTE')&&r.get('IDCLIENTE')!==r.get('ID_CLIENTE'))),ck);
 const validClients=clients.filter(r=>ck(r)&&ci.get(ck(r))?.length===1&&ci.get(ck(r))[0]===r);
 const si=index(sales,sk),cn=index(validClients,r=>normName(r.get('NOMBRE CLIENTE'))),sn=index(sales.filter(r=>sk(r)&&si.get(sk(r))?.length===1),r=>r.get('NUM_VENTA'));
 const issues=[];
 function record(table,r,key,foreign,reason,candidates=[]){issues.push({table,row:r.row,recordId:r.get(key),currentReference:r.get(foreign),reason,candidateIds:[...new Set(candidates.map(table==='VENTAS'||table==='SEGUIMIENTO_CLIENTES'?ck:sk))],decision:'MANUAL_REVIEW'})}
 for(const r of sales){if(!sk(r))continue;if((ci.get(r.get('ID_CLIENTE'))||[]).length===1)continue;const a=cn.get(normName(r.get('NOMBRE CLIENTE')))||[],p=normPhone(r.get('CELULAR')),b=a.filter(x=>p&&normPhone(x.get('CELULAR'))===p);record('VENTAS',r,'ID_V','ID_CLIENTE',b.length===1?'NAME_PHONE':a.length===1?'NAME_ONLY':a.length?'AMBIGUOUS_NAME':'NO_MATCH',b.length===1?b:a)}
 for(const r of payments){if(!r.get('ID_CC'))continue;const current=si.get(sk(r))||[];if(current.length===1){if(r.get('ID_CLIENTE')&&current[0].get('ID_CLIENTE')&&r.get('ID_CLIENTE')!==current[0].get('ID_CLIENTE'))record('COBROS',r,'ID_CC','ID_V','EXISTING_CLIENT_CONFLICT',current);continue}
 const a=sn.get(r.get('NUM_VENTA'))||[],b=a.filter(x=>r.get('ID_CLIENTE')&&x.get('ID_CLIENTE')===r.get('ID_CLIENTE')),c=a.filter(x=>normName(r.get('NOMBRE CLIENTE'))&&normName(x.get('NOMBRE CLIENTE'))===normName(r.get('NOMBRE CLIENTE')));
 const contradictory=c.length===1&&r.get('ID_CLIENTE')&&c[0].get('ID_CLIENTE')&&r.get('ID_CLIENTE')!==c[0].get('ID_CLIENTE');
 record('COBROS',r,'ID_CC','ID_V',b.length===1?'NUMBER_CLIENT':contradictory?'NUMBER_NAME_CLIENT_CONFLICT':c.length===1?'NUMBER_NAME':a.length===1?'NUMBER_ONLY':a.length?'AMBIGUOUS_NUMBER':'NO_MATCH',b.length===1?b:c.length===1?c:a);
 }
 for(const r of detail){if(!r.get('ID_P')||(si.get(sk(r))||[]).length===1)continue;const a=sn.get(r.get('NUM_VENTA'))||[];record('VENTA DET PROD',r,'ID_P','ID_V',a.length===1?'NUMBER_ONLY':a.length?'AMBIGUOUS_NUMBER':'NO_MATCH',a)}
 for(const r of visits){if(!r.get('ID_SEGUIMIENTO')||(ci.get(r.get('ID_CLIENTE'))||[]).length===1)continue;const a=cn.get(normName(r.get('CLIENTE')))||[];record('SEGUIMIENTO_CLIENTES',r,'ID_SEGUIMIENTO','ID_CLIENTE',a.length===1?'NAME_ONLY':a.length?'AMBIGUOUS_NAME':'NO_MATCH',a)}
 const summary={};for(const item of issues){const t=summary[item.table]||(summary[item.table]={});t[item.reason]=(t[item.reason]||0)+1;}
 return {mode:'READ_ONLY',duplicateSaleNumbers:[...sn.values()].filter(a=>a.length>1).length,summary,issues};
}

// ===== classify-collections.gs =====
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

// ===== photo-audit.gs =====
/**
 * Audit photo availability without copying, exposing, downloading or changing files.
 * Configure BITALIS_SOURCE_SPREADSHEET_ID and BITALIS_PHOTO_ROOTS_JSON in
 * restricted Apps Script properties. Roots JSON maps exact relative directory
 * strings to confirmed Drive folder IDs. Never guess folders or search globally.
 */
function auditAppSheetPhotoFiles() {
 const props=PropertiesService.getScriptProperties();
 const source=props.getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
 const roots=JSON.parse(props.getProperty('BITALIS_PHOTO_ROOTS_JSON')||'{}');
 if(!source||!roots||typeof roots!=='object'||Array.isArray(roots))throw Error('Configure source and folder mappings');
 const sheet=SpreadsheetApp.openById(source).getSheetByName('CLIENTE_FOTOS');
 if(!sheet)throw Error('Missing CLIENTE_FOTOS');
 const rows=sheet.getDataRange().getDisplayValues(),headers=rows.shift().map(x=>x.trim());
 const required=['ID_FOTO','ID_CLIENTE','TIPO_FOTO','FOTO'];
 for(const h of required)if(headers.filter(x=>x===h).length!==1)throw Error('Missing or ambiguous photo column');
 const ix=Object.fromEntries(required.map(h=>[h,headers.indexOf(h)]));
 const indexes=new Map(),summary={total:0,found:0,missing:0,ambiguous:0,unmappedFolder:0,unavailableFolder:0,invalidPath:0,notImage:0};
 for(const row of rows){
  if(!row[ix.ID_FOTO].trim())continue;
  summary.total++;
  const path=row[ix.FOTO].trim(),parts=path.split('/'),filename=parts.pop(),dir=parts.join('/');
  if(!filename||!dir||parts.some(p=>!p||p==='.'||p==='..')||filename==='.'||filename==='..'||/[\\:\x00-\x1f]/.test(path)){summary.invalidPath++;continue;}
  if(!Object.prototype.hasOwnProperty.call(roots,dir)||typeof roots[dir]!=='string'||!roots[dir]){summary.unmappedFolder++;continue;}
  if(!indexes.has(dir)){
   try{
    const files=DriveApp.getFolderById(roots[dir]).getFiles(),index=new Map();
    while(files.hasNext()){
     const f=files.next(),name=f.getName();
     const prior=index.get(name)||{count:0,mime:''};
     prior.count++;prior.mime=f.getMimeType();index.set(name,prior);
    }
    indexes.set(dir,index);
   }catch(e){indexes.set(dir,null);}
  }
  const index=indexes.get(dir);
  if(!index){summary.unavailableFolder++;continue;}
  const item=index.get(filename);
  if(!item)summary.missing++;
  else if(item.count!==1)summary.ambiguous++;
  else if(!item.mime.startsWith('image/'))summary.notImage++;
  else summary.found++;
 }
 console.log(JSON.stringify(summary));return summary;
}

// ===== client-pilot-audit.gs =====
/** Private read-only client pilot assessment. No business records are exported. */
function assessAppSheetClientPilot(){
 const id=PropertiesService.getScriptProperties().getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
 if(!id)throw Error('Configure source spreadsheet');
 const sheet=SpreadsheetApp.openById(id).getSheetByName('CLIENTES');
 if(!sheet)throw Error('Missing CLIENTES');
 const result=assessPilotClients(sheet.getDataRange().getDisplayValues());
 // Only aggregate counts are logged. Decisions contain private IDs.
 console.log(JSON.stringify(result.counts));return result.counts;
}

function assessPilotClients(table){
 const clean=v=>String(v??'').trim();
 if(!Array.isArray(table)||!table.length)throw Error('MISSING_CLIENT_TABLE');
 const h=table[0].map(clean),required=['ID_CLIENTE','IDCLIENTE','NOMBRE CLIENTE','CELULAR','TELEFONO','COORDENADAS','DIRECCION'];
 for(const k of required)if(h.filter(v=>v===k).length!==1)throw Error('MISSING_OR_AMBIGUOUS_HEADER: '+k);
 const ix=Object.fromEntries(required.map(k=>[k,h.indexOf(k)]));
 const get=(r,k)=>clean(r[ix[k]]);
 const normalizePhone=v=>{
  const x=clean(v).replace(/[\s().-]/g,'');
  if(!/^(?:\+?52)?\d{10}$/.test(x))return null;
  return x.slice(-10);
 };
 const parseGps=v=>{
  const m=clean(v).match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if(!m)return null;
  const latitude=Number(m[1]),longitude=Number(m[2]);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180||(latitude===0&&longitude===0))return null;
  return {latitude,longitude};
 };
 const seen=new Map(),decisions=[],counts={total:0,eligible:0,review:0,unkeyedNonemptyRows:0,issues:{}};
 for(const row of table.slice(1)){
  const keys=new Set([get(row,'ID_CLIENTE'),get(row,'IDCLIENTE')].filter(Boolean));
  for(const k of keys)seen.set(k,(seen.get(k)||0)+1);
 }
 for(let i=1;i<table.length;i++){
  const row=table[i],p=get(row,'ID_CLIENTE'),q=get(row,'IDCLIENTE'),key=p||q;
  if(!key){if(row.some(v=>clean(v)))counts.unkeyedNonemptyRows++;continue;}
  counts.total++;
  const issues=[];
  if(p&&q&&p!==q)issues.push('CONFLICTING_ID');
  if([p,q].filter(Boolean).some(k=>seen.get(k)>1))issues.push('DUPLICATE_ID');
  if(key.length>191)issues.push('INVALID_ID_LENGTH');
  if(!get(row,'NOMBRE CLIENTE'))issues.push('MISSING_NAME');
  const cell=get(row,'CELULAR'),tel=get(row,'TELEFONO'),phone=normalizePhone(cell)||normalizePhone(tel);
  if(!phone)issues.push(cell||tel?'INVALID_PHONE':'MISSING_PHONE');
  const rawGps=get(row,'COORDENADAS'),gps=parseGps(rawGps);
  if(!gps)issues.push(rawGps?'INVALID_GPS':'MISSING_GPS');
  if(!get(row,'DIRECCION'))issues.push('MISSING_ADDRESS');
  for(const code of issues)counts.issues[code]=(counts.issues[code]||0)+1;
  const status=issues.length?'REVIEW':'CANDIDATE';
  counts[status==='REVIEW'?'review':'eligible']++;
  decisions.push({row:i+1,externalKey:key,status,issues});
 }
 return {mode:'DRY_RUN',counts,decisions,writes:0};
}

// ===== connection-test.gs =====
/**
 * Run manually from Apps Script after the staging endpoint is deployed.
 * Script Properties (never hardcode or log secrets):
 * BITALIS_PREFLIGHT_ORIGIN: exact approved HTTPS origin, no path
 * BITALIS_PREFLIGHT_KEY: dedicated 64 lowercase hex characters
 * This test sends synthetic records only; no sheet is read or written.
 */
function testBitalisConnection() {
  const props = PropertiesService.getScriptProperties();
  const origin = String(props.getProperty('BITALIS_PREFLIGHT_ORIGIN') || '').trim();
  const key = String(props.getProperty('BITALIS_PREFLIGHT_KEY') || '').trim();
  if (!/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(origin)) {
    throw Error('Configure el origen HTTPS de staging, sin ruta.');
  }
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Configure la clave de prueba.');
  const url = origin + '/api/integrations/appsheet/preflight';
  const options = {headers:{Authorization:'Bearer '+key},followRedirects:false,muteHttpExceptions:true,validateHttpsCertificates:true};
  function verify(response) {
    const status=response.getResponseCode();
    if(status!==200) throw Error('Bitalis preflight HTTP '+status);
    const value=JSON.parse(response.getContentText());
    if(!value || value.ok!==true || value.protocolVersion!==1 || value.mode!=='SYNTHETIC_DRY_RUN' || value.writes!==0) {
      throw Error('Respuesta de protocolo no válida.');
    }
    return value;
  }
  verify(UrlFetchApp.fetch(url,{...options,method:'get'}));
  const payload={protocolVersion:1,mode:'SYNTHETIC_DRY_RUN',records:[
    {externalKey:'test-complete',hasName:true,hasPhone:true,hasLocation:true},
    {externalKey:'test-review',hasName:true,hasPhone:false,hasLocation:false}
  ]};
  const result=verify(UrlFetchApp.fetch(url,{...options,method:'post',contentType:'application/json',payload:JSON.stringify(payload)}));
  if(result.received!==2||result.complete!==1||result.needsReview!==1)throw Error('Resultado de prueba inesperado.');
  const report={ok:true,received:2,complete:1,needsReview:1,writes:0};
  console.log(JSON.stringify(report));
  return report;
}
