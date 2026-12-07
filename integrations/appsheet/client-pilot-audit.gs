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
