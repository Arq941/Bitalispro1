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
