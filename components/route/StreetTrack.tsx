'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from 'react-leaflet';
import { Crosshair, Flag, Play, Square, Route } from 'lucide-react';
import 'leaflet/dist/leaflet.css';

type Point = { lat:number; lng:number; accuracy:number; time:number; gap:boolean };
type Trip = { id:string; start:number; end:number|null; points:Point[] };
const rad = (n:number) => n*Math.PI/180;
function meters(a:Point,b:Point) {
  const x = Math.sin(rad(b.lat-a.lat)/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lng-a.lng)/2)**2;
  return 6371000*2*Math.asin(Math.sqrt(Math.min(1,x)));
}
function segments(points:Point[]):Point[][] {
  const result:Point[][]=[];
  for (const point of points) {
    if (!result.length || point.gap) result.push([]);
    result[result.length-1].push(point);
  }
  return result;
}
const length = (trip:Trip) => trip.points.reduce((sum,p,i)=>sum+(i&&!p.gap?meters(trip.points[i-1],p):0),0);
const day = (time:number) => new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',dateStyle:'medium'}).format(time);
const clock = (time:number) => new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',timeStyle:'short'}).format(time);

function Viewport({points, follow, selected}:{points:Point[];follow:boolean;selected:string}) {
  const map=useMap();
  const last=points[points.length-1];
  const pointsRef=useRef(points);
  pointsRef.current=points;
  useEffect(()=>{
    if(follow && last) map.setView([last.lat,last.lng],Math.max(16,map.getZoom()),{animate:false});
  },[map,follow,last?.lat,last?.lng]);
  useEffect(()=>{
    if(follow) return;
    const pts=pointsRef.current.map(p=>[p.lat,p.lng] as [number,number]);
    if(pts.length===1) map.setView(pts[0],16);
    else if(pts.length>1) map.fitBounds(pts,{padding:[24,24],maxZoom:17});
  },[map,follow,selected,points.length]);
  return null;
}

export default function StreetTrack() {
  const router=useRouter();
  const [key,setKey]=useState('');
  const [trips,setTrips]=useState<Trip[]>([]);
  const data=useRef<Trip[]>([]);
  const [recording,setRecording]=useState(false);
  const [visible,setVisible]=useState(true);
  const [follow,setFollow]=useState(false);
  const [selected,setSelected]=useState('all');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [online,setOnline]=useState(true);
  const [ready,setReady]=useState(false);
  const watchGeneration=useRef(0);
  const active=trips.find(t=>t.end===null);
  const shown=trips.filter(t=>selected==='all'||t.id===selected);
  const currentPoints=follow&&active?active.points:shown.flatMap(t=>t.points);
  const last=active?.points[active.points.length-1];

  useEffect(()=>{
    try {
      const user=JSON.parse(localStorage.getItem('bitalis_auth_user')||'null');
      if(!user?.id){router.replace('/');return;}
      const k='bitalis_street_tracks_v1_'+user.id;
      const raw=localStorage.getItem(k);
      const stored:Trip[]=raw?JSON.parse(raw):[];
      if(!Array.isArray(stored)) throw new Error('Historial inválido');
      data.current=stored;setTrips(stored);setKey(k);setReady(true);
    } catch {setError('No se pudo leer el historial local. No se sobrescribirán tus recorridos.');}
    const refresh=()=>{setVisible(document.visibilityState==='visible');setOnline(navigator.onLine);};
    refresh();
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('online',refresh);window.addEventListener('offline',refresh);
    return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);window.removeEventListener('offline',refresh);};
  },[router]);

  useEffect(()=>{
    if(!key) return;
    const onStorage=(event:StorageEvent)=>{
      if(event.key===key || event.key===null || event.key==='bitalis_auth_user'){
        watchGeneration.current++;setRecording(false);setReady(false);
        if(event.key==='bitalis_auth_user'||event.key===null){data.current=[];setTrips([]);}
        setError('La sesión o el historial cambió en otra pestaña. Recarga antes de continuar.');
      }
    };
    window.addEventListener('storage',onStorage);
    return()=>window.removeEventListener('storage',onStorage);
  },[key]);

  function persist(next:Trip[]) {
    if(!key||!ready) return false;
    try {
      localStorage.setItem(key,JSON.stringify(next));
      data.current=next;setTrips(next);return true;
    } catch {
      watchGeneration.current++;setRecording(false);
      setError('No hay espacio para guardar más puntos. El último recorrido guardado sigue disponible.');
      return false;
    }
  }

  function start() {
    if(!ready || recording) return;
    if(!navigator.geolocation || !window.isSecureContext){setError('Se requiere GPS y una conexión HTTPS segura.');return;}
    setError('');
    const existing=data.current.find(t=>t.end===null);
    if(!existing && !persist([...data.current,{id:crypto.randomUUID(),start:Date.now(),end:null,points:[]}]))return;
    setSelected('all');setFollow(true);setStatus('Buscando señal GPS…');setRecording(true);
  }
  function finish() {
    if(!active) return;
    watchGeneration.current++;setRecording(false);setFollow(false);
    if(persist(data.current.map(t=>t.id===active.id?{...t,end:Date.now()}:t))){
      setStatus('Recorrido guardado en este dispositivo.');setError('');setSelected('all');
    }
  }

  useEffect(()=>{
    if(!recording||!visible||!key||!ready||!active?.id)return;
    const id=active.id;
    const gen=++watchGeneration.current;
    let gap=true;
    const watch=navigator.geolocation.watchPosition(p=>{
      if(gen!==watchGeneration.current||document.visibilityState!=='visible')return;
      const accuracy=p.coords.accuracy;
      if(!Number.isFinite(accuracy)||accuracy>35){gap=true;setStatus('GPS impreciso; esperando mejor señal.');return;}
      const trip=data.current.find(t=>t.id===id&&t.end===null);
      if(!trip)return;
      const prev=trip.points[trip.points.length-1];
      const next:Point={lat:p.coords.latitude,lng:p.coords.longitude,accuracy,time:p.timestamp,gap};
      if(!Number.isFinite(next.lat)||!Number.isFinite(next.lng)||Math.abs(next.lat)>90||Math.abs(next.lng)>180)return;
      if(prev){
        const seconds=(next.time-prev.time)/1000;
        if(seconds<=0)return;
        const dist=meters(prev,next);
        if(seconds>90)next.gap=true;
        if(!next.gap && dist<Math.max(8,Math.min(20,accuracy/2))){setStatus('GPS activo · precisión '+Math.round(accuracy)+' m');return;}
        if(!next.gap && dist/seconds>45){gap=true;setStatus('Salto GPS descartado.');return;}
      }
      if(persist(data.current.map(t=>t.id===id?{...t,points:[...t.points,next]}:t))){
        gap=false;setStatus('GPS activo · precisión '+Math.round(accuracy)+' m');
      }
    },e=>{
      if(gen!==watchGeneration.current)return;
      gap=true;
      if(e.code===1){setRecording(false);setError('Permite la ubicación precisa para registrar el recorrido.');}
      else setStatus('Sin señal GPS; no se dibujará una trayectoria inventada.');
    },{enableHighAccuracy:true,maximumAge:0,timeout:20000});
    return()=>{watchGeneration.current++;navigator.geolocation.clearWatch(watch);};
  // The id is stable throughout a recording; persist reads the current data ref.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[recording,visible,key,ready,active?.id]);

  const km=shown.reduce((sum,t)=>sum+length(t),0)/1000;
  const count=shown.reduce((sum,t)=>sum+t.points.length,0);
  const btn='flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black disabled:opacity-40';
  return <main className="mx-auto max-w-5xl space-y-3 px-3 pb-28 pt-4 text-white">
    <header className="rounded-2xl border border-emerald-400/15 bg-[#0B3D33] p-4">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#70E5A6]"><Route className="h-4 w-4"/> Cobertura de calles</p>
      <h1 className="mt-1 text-2xl font-black">Mi recorrido</h1>
      <p className="mt-1 text-xs text-emerald-100/75">Registra tu trayectoria GPS real. Los recorridos terminados se mantienen visibles.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={start} disabled={!ready||recording} className={btn+' bg-[#70E5A6] text-[#062B24]'}><Play className="h-4 w-4"/>{active?'Reanudar':'Iniciar recorrido'}</button>
        <button type="button" onClick={finish} disabled={!ready||!active} className={btn+' bg-red-600 text-white'}><Square className="h-4 w-4"/>Terminar recorrido</button>
      </div>
      <p role="status" className="mt-3 text-xs font-semibold text-emerald-100">{recording?(visible?status||'Buscando GPS…':'Pausado: pantalla no visible'):active?'Recorrido pendiente. Reanuda o termina.':status||'Listo para iniciar.'}</p>
      {error&&<p role="alert" className="mt-2 rounded-xl bg-red-900/60 p-2 text-xs text-red-100">{error}</p>}
      {!online&&<p className="mt-2 text-xs text-amber-200">Sin internet: se guardan puntos GPS; el mapa base puede no cargar.</p>}
    </header>
    <section className="grid grid-cols-3 gap-2">
      {[['Distancia',km.toFixed(2)+' km'],['Puntos GPS',String(count)],['Recorridos',String(shown.length)]].map(([label,value])=><div key={label} className="rounded-xl bg-[#0B3D33] p-3"><p className="text-[10px] text-emerald-100/70">{label}</p><p className="text-lg font-black">{value}</p></div>)}
    </section>
    <section className="relative overflow-hidden rounded-2xl border border-emerald-400/15">
      <MapContainer center={[23.6,-102.5]} zoom={5} className="relative z-0 h-[52vh] min-h-[300px] w-full" scrollWheelZoom>
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
        <Viewport points={currentPoints} follow={follow} selected={selected}/>
        {shown.map(t=>segments(t.points).map((seg,i)=><Polyline key={t.id+'-'+i} positions={seg.map(p=>[p.lat,p.lng] as [number,number])} pathOptions={{color:t.end===null?'#22c55e':'#2563eb',weight:6,opacity:.85}}/>))}
        {shown.map(t=>t.points[0]&&<CircleMarker key={t.id+'-start'} center={[t.points[0].lat,t.points[0].lng]} radius={5} pathOptions={{color:'#16a34a',fillOpacity:1}}/>)}
        {last&&<CircleMarker center={[last.lat,last.lng]} radius={8} pathOptions={{color:'#ffffff',fillColor:'#16a34a',fillOpacity:1,weight:3}}/>}
      </MapContainer>
      <button type="button" onClick={()=>setFollow(v=>!v)} className="absolute right-3 top-3 z-10 flex items-center gap-2 rounded-xl bg-[#062B24] p-3 text-xs font-bold shadow" aria-pressed={follow}><Crosshair className="h-4 w-4"/>{follow?'Vista general':'Seguir GPS'}</button>
    </section>
    <div className="flex flex-wrap gap-4 text-xs text-emerald-100"><span><span className="mr-1 inline-block h-2 w-4 rounded bg-green-500"/>En curso</span><span><span className="mr-1 inline-block h-2 w-4 rounded bg-blue-600"/>Recorridos anteriores</span></div>
    <section className="rounded-2xl bg-[#0B3D33] p-4">
      <h2 className="flex items-center gap-2 text-sm font-black"><Flag className="h-4 w-4"/> Historial</h2>
      <label className="mt-2 block text-xs text-emerald-100">Mostrar en el mapa
        <select value={selected} onChange={e=>{setSelected(e.target.value);setFollow(false);}} className="mt-1 w-full rounded-lg border border-emerald-500/30 bg-[#062B24] p-2 text-sm text-white">
          <option value="all">Todos los recorridos</option>
          {[...trips].reverse().map(t=><option key={t.id} value={t.id}>{day(t.start)} · {clock(t.start)} · {t.end?'Terminado':'Pendiente'} · {(length(t)/1000).toFixed(2)} km</option>)}
        </select>
      </label>
      <p className="mt-3 text-xs text-emerald-100/65">Se guarda solo en este dispositivo y usuario. Mantén esta pantalla abierta mientras recorres; si la cierras, reanuda manualmente. Los tramos sin señal quedan separados. No se ajusta automáticamente la línea al eje de la calle.</p>
    </section>
  </main>;
}
