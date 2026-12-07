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
