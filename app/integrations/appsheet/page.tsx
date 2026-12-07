'use client';

import {useCallback,useEffect,useState} from 'react';
import {AlertTriangle,CheckCircle2,Clock3,Database,Link2,Loader2,RefreshCw,ShieldCheck,WifiOff} from 'lucide-react';
import AppShell,{useShellPermissions,useShellSessionUser} from '@/components/phase15/AppShell';
import {apiClient} from '@/lib/phase15/apiClient';

type Counts=Record<'PENDING'|'RUNNING'|'RETRY'|'REVIEW'|'DONE'|'DEAD_LETTER',number>;
type Status={ok:boolean;mode:'READ_ONLY';preflightEnabled:boolean;workerImplemented:boolean;syncActive:boolean;checkedAt:string;queueState:'DISABLED'|'UNAVAILABLE'|'AVAILABLE';queue:null|{counts:Counts;unknown:number;linkedClients:number;expiredLeases:number;oldestPendingAt:string|null;lastCompletedUpdateAt:string|null}};
const labels:{key:keyof Counts;label:string;tone:string}[]=[
 {key:'PENDING',label:'Pendientes',tone:'text-slate-700'},
 {key:'RUNNING',label:'Procesando',tone:'text-blue-700'},
 {key:'RETRY',label:'Reintentos',tone:'text-amber-700'},
 {key:'REVIEW',label:'En revisión',tone:'text-amber-800'},
 {key:'DONE',label:'Completadas',tone:'text-emerald-700'},
 {key:'DEAD_LETTER',label:'Error definitivo',tone:'text-red-700'}
];
const formatDate=(v:string|null)=>v?new Date(v).toLocaleString('es-MX',{dateStyle:'short',timeStyle:'short'}):'Sin registros';

function IntegrationContent(){
 const user=useShellSessionUser(),permissions=useShellPermissions();
 const allowed=user?.role==='ADMIN'&&permissions?.has('audit.view')===true;
 const [data,setData]=useState<Status|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{
  if(!allowed)return;
  setLoading(true);setError('');setData(null);
  try{
   const result=await apiClient<Status>('/api/admin/integrations/appsheet/status',{timeoutMs:12000});
   if(result?.ok!==true||result.mode!=='READ_ONLY'||!['AVAILABLE','DISABLED','UNAVAILABLE'].includes(result.queueState))throw Error('Respuesta de estado no válida.');
   setData(result);
  }catch{setError('No pudimos consultar el estado. Comprueba la conexión y los permisos.');}
  finally{setLoading(false);}
 },[allowed]);
 useEffect(()=>{if(allowed)void load();else setData(null);},[allowed,load]);
 if(!allowed)return <main className="bitalis-page"><div className="bitalis-empty-state"><ShieldCheck className="h-8 w-8"/><p className="mt-2 text-sm">{!user||!permissions?'Verificando acceso…':'Acceso exclusivo de administración.'}</p></div></main>;
 return <main className="mx-auto max-w-6xl space-y-3 px-3 py-4 sm:px-6 sm:py-6">
  <header className="rounded-[26px] bg-[var(--bitalis-primary)] p-4 text-white sm:p-6">
   <div className="flex items-start justify-between gap-3"><div>
    <p className="flex items-center gap-2 text-xs font-bold text-[var(--bitalis-mint)]"><Link2 className="h-4 w-4"/> INTEGRACIONES</p>
    <h1 className="mt-2 text-2xl font-black sm:text-3xl">AppSheet + Bitalis</h1>
    <p className="mt-1 text-sm text-slate-200">Supervisión de vínculos, operaciones y estado técnico.</p>
   </div><button type="button" aria-label="Actualizar estado" disabled={loading} onClick={()=>void load()} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 disabled:opacity-50"><RefreshCw className={`h-5 w-5 ${loading?'animate-spin':''}`}/></button></div>
  </header>
  <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950"><ShieldCheck className="h-6 w-6 shrink-0"/><div><h2 className="text-sm font-black">Modo de supervisión · Solo lectura</h2><p className="mt-1 text-xs leading-relaxed">No importa clientes, no ejecuta cobros y no inicia trabajadores automáticos desde esta pantalla.</p></div></section>
  {loading&&<p role="status" className="flex items-center gap-2 rounded-xl bg-white p-4 text-sm"><Loader2 className="h-5 w-5 animate-spin"/>Consultando servidor…</p>}
  {error&&<p role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><WifiOff className="h-5 w-5 shrink-0"/>{error}</p>}
  {data&&<>
   <section className="grid grid-cols-1 gap-2 sm:grid-cols-3">
    <Metric label="API de prueba" value={data.preflightEnabled?'Configurada':'Desactivada'} detail="No confirma comunicación con Apps Script"/>
    <Metric label="Cola persistente" value={data.queueState==='AVAILABLE'?'Disponible':data.queueState==='DISABLED'?'Desactivada':'No disponible'} detail="Estado de consulta en MySQL"/>
    <Metric label="Sincronización" value="Inactiva" detail="Trabajador no implementado"/>
   </section>
   {data.queue?<><section className="rounded-2xl border bg-white p-4"><h2 className="flex items-center gap-2 font-black text-[var(--bitalis-primary)]"><Database className="h-5 w-5"/>Estado real de operaciones</h2><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{labels.map(x=><div key={x.key} className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-600">{x.label}</p><b className={`mt-1 block text-2xl ${x.tone}`}>{data.queue!.counts[x.key].toLocaleString('es-MX')}</b></div>)}</div></section>
   <section className="grid gap-2 sm:grid-cols-2"><Metric label="Clientes vinculados" value={data.queue.linkedClients.toLocaleString('es-MX')}/><Metric label="Operaciones con concesión vencida" value={data.queue.expiredLeases.toLocaleString('es-MX')} detail="Requieren conciliación antes de reintentar"/><Metric label="Pendiente más antiguo" value={formatDate(data.queue.oldestPendingAt)}/><Metric label="Última actualización completada" value={formatDate(data.queue.lastCompletedUpdateAt)}/></section>
   {data.queue.unknown>0&&<p role="alert" className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="h-5 w-5"/>Estados no reconocidos: {data.queue.unknown}</p>}
   </>:<p className="rounded-xl border bg-white p-4 text-sm text-slate-600">No hay métricas verificadas de la cola. {data.queueState==='DISABLED'?'La consulta se encuentra desactivada.':'Comprueba el esquema y el acceso a la base de datos.'}</p>}
   <p className="flex items-center gap-2 text-xs text-slate-500"><Clock3 className="h-4 w-4"/>Consulta: {formatDate(data.checkedAt)}</p>
  </>}
  <section className="rounded-2xl border bg-white p-4"><h2 className="flex items-center gap-2 font-black text-[var(--bitalis-primary)]"><CheckCircle2 className="h-5 w-5"/>Antes de activar la integración</h2><p className="mt-2 text-sm text-slate-600">Validar respaldo y restauración, migración en pruebas, conexión HTTPS, conciliación de clientes y permisos de fotografías. Esta pantalla no acredita que esos requisitos estén cumplidos.</p></section>
 </main>;
}
function Metric({label,value,detail}:{label:string;value:string;detail?:string}){return <article className="min-w-0 rounded-2xl border bg-white p-4"><p className="text-xs font-bold text-slate-600">{label}</p><p className="mt-1 break-words text-lg font-black text-[var(--bitalis-primary)]">{value}</p>{detail&&<p className="mt-1 text-xs text-slate-500">{detail}</p>}</article>}
export default function AppSheetIntegrationPage(){return <AppShell title="Centro de integración"><IntegrationContent/></AppShell>}
