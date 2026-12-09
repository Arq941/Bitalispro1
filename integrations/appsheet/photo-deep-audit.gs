/**
 * Deep, read-only audit. Add as a separate .gs file, keeping existing Code.gs.
 * Scans only configured folders and descendants, no global Drive search.
 * No file transfers, permissions changes, sheet writes, or automatic links.
 * Exact nested/other-root and normalized-name matches always require review.
 */
function auditAppSheetPhotosDeep() {
 const props=PropertiesService.getScriptProperties();
 const source=props.getProperty('BITALIS_SOURCE_SPREADSHEET_ID');
 const roots=JSON.parse(props.getProperty('BITALIS_PHOTO_ROOTS_JSON')||'{}');
 if(!source||!roots||typeof roots!=='object'||Array.isArray(roots))throw Error('Configure source and folders');
 const sheet=SpreadsheetApp.openById(source).getSheetByName('CLIENTE_FOTOS');
 if(!sheet)throw Error('Missing CLIENTE_FOTOS');
 const rows=sheet.getDataRange().getDisplayValues(),header=rows.shift().map(s=>s.trim());
 for(const h of ['ID_FOTO','FOTO'])if(header.filter(x=>x===h).length!==1)throw Error('Missing or ambiguous header');
 const key=header.indexOf('ID_FOTO'),pathIndex=header.indexOf('FOTO');
 const refs=[],invalid={count:0};
 for(const row of rows){
  if(!row[key].trim())continue;
  const path=row[pathIndex].trim(),parts=path.split('/'),filename=parts.pop(),dir=parts.join('/');
  if(!filename||!dir||parts.some(x=>!x||x==='.'||x==='..')||filename==='.'||filename==='..'||/[\\:\x00-\x1f]/.test(path)){invalid.count++;continue;}
  refs.push({filename,dir});
 }
 const needed=new Set(refs.map(r=>r.dir)), exact=new Map(), normalized=new Map();
 const wanted=new Set(refs.map(r=>r.filename.normalize('NFC').trim().toLowerCase()));
 const started=Date.now(), maxMs=210000,maxFiles=30000,maxFolders=500,maxDepth=12;
 let scannedFiles=0,scannedFolders=0,complete=true;
 const report={};
 const add=(map,k,item)=>{const list=map.get(k)||[];list.push(item);map.set(k,list);};
 const limit=()=>Date.now()-started>=maxMs||scannedFiles>=maxFiles||scannedFolders>=maxFolders;
 for(const dir of needed){
  const id=roots[dir];
  const status={accessible:false,folderNameMatches:null,files:0,folders:0,incomplete:false};
  report[dir]=status;
  if(typeof id!=='string'||!id.trim()){complete=false;continue;}
  try{
   const root=DriveApp.getFolderById(id.trim());
   status.accessible=true;
   status.folderNameMatches=root.getName()===dir.split('/').pop();
   if(!status.folderNameMatches)complete=false;
   const queue=[{folder:root,depth:0}], visited=new Set();
   while(queue.length){
    if(limit()){status.incomplete=true;break;}
    const {folder,depth}=queue.shift();
    if(visited.has(folder.getId()))continue;
    visited.add(folder.getId());scannedFolders++;status.folders++;
    const files=folder.getFiles();
    while(files.hasNext()){
     if(limit()){status.incomplete=true;break;}
     const f=files.next(),name=f.getName();
     scannedFiles++;status.files++;
     const n=name.normalize('NFC').trim().toLowerCase();
     if(!wanted.has(n))continue;
     const item={id:f.getId(),mime:f.getMimeType(),roots:[dir],directRoots:depth===0?[dir]:[]};
     add(exact,name,item);add(normalized,n,item);
    }
    if(status.incomplete)break;
    const children=folder.getFolders();
    while(children.hasNext()){
     if(limit()||queue.length+scannedFolders>=maxFolders||depth>=maxDepth){status.incomplete=true;break;}
     queue.push({folder:children.next(),depth:depth+1});
    }
    if(status.incomplete)break;
   }
  }catch(e){status.incomplete=true;}
  if(status.incomplete)complete=false;
 }
 // Merge multiple observations of the same file (overlapping roots).
 const merge=map=>{for(const [name,list] of map){const byId=new Map();for(const item of list){const old=byId.get(item.id);if(old){old.roots=Array.from(new Set(old.roots.concat(item.roots)));old.directRoots=Array.from(new Set(old.directRoots.concat(item.directRoots)));}else byId.set(item.id,{...item});}map.set(name,Array.from(byId.values()));}};
 merge(exact);merge(normalized);
 const counts={total:refs.length+invalid.count,invalidPath:invalid.count,exactDirect:0,exactNestedReview:0,exactOtherRootReview:0,normalizedNameReview:0,ambiguousExact:0,ambiguousNormalized:0,notImage:0,missingAfterScan:0,searchIncomplete:0};
 for(const ref of refs)counts[classifyDeepPhoto_(ref,exact,normalized,complete)]++;
 // No identifiers, customer names, filenames, or private links are logged.
 // Incomplete scans also expose provisional candidates, never certified matches.
 const provisionalCandidates={exactDirect:0,exactNestedReview:0,exactOtherRootReview:0,normalizedNameReview:0,ambiguousExact:0,ambiguousNormalized:0};
 if(!complete)for(const ref of refs){const observed=classifyDeepPhoto_(ref,exact,normalized,true);if(Object.prototype.hasOwnProperty.call(provisionalCandidates,observed))provisionalCandidates[observed]++;}
 const result={mode:'READ_ONLY',complete,scannedFiles,scannedFolders,counts,provisionalCandidates,folders:report,writes:0};
 console.log(JSON.stringify({mode:result.mode,complete,scannedFiles,scannedFolders,counts,provisionalCandidates,writes:0}));
 for(const dir of needed)console.log(JSON.stringify({folderAlias:dir,...report[dir]}));
 return result;
}

function classifyDeepPhoto_(ref, exact, normalized, complete) {
 const norm=s=>s.normalize('NFC').trim().toLowerCase();
 const unique=rows=>Array.from(new Map(rows.map(x=>[x.id,x])).values());
 const matches=unique(exact.get(ref.filename)||[]);
 if(matches.length>1)return 'ambiguousExact';
 if(!complete)return 'searchIncomplete';
 if(matches.length===1){
  const item=matches[0];
  if(!item.mime.startsWith('image/'))return 'notImage';
  if(item.directRoots.includes(ref.dir))return 'exactDirect';
  if(item.roots.includes(ref.dir))return 'exactNestedReview';
  return 'exactOtherRootReview';
 }
 const variants=unique(normalized.get(norm(ref.filename))||[]);
 if(variants.length>1)return 'ambiguousNormalized';
 if(variants.length===1)return variants[0].mime.startsWith('image/')?'normalizedNameReview':'notImage';
 return 'missingAfterScan';
}
