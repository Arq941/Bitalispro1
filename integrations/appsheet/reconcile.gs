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
