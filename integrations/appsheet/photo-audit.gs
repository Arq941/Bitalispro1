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
