import { NextRequest, NextResponse } from 'next/server';
import { extractUserContext } from '@/src/sales/sales-auth.helper';
import { PermissionService } from '@/src/server/auth/permission.service';
import { PrismaService } from '@/src/database/prisma.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const statuses = ['PENDING','RUNNING','RETRY','REVIEW','DONE','DEAD_LETTER'] as const;
function reply(body: object, status = 200) {
 return NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
export async function GET(req: NextRequest) {
 try {
  const context=await extractUserContext(req);
  if(context.role!=='ADMIN') return reply({ok:false,error:'Acceso exclusivo de administración.'},403);
  await PermissionService.requirePermission(context.userId,'audit.view');
 } catch(error: unknown) {
  const message=error instanceof Error?error.message:'';
  const status=message.includes('UNAUTHORIZED')?401:message.includes('FORBIDDEN')?403:503;
  return reply({ok:false,error:'No se pudo verificar el acceso.'},status);
 }
 const key=process.env.BITALIS_APPSHEET_PREFLIGHT_KEY;
 const preflightEnabled=process.env.BITALIS_APPSHEET_PREFLIGHT_ENABLED==='true'&&typeof key==='string'&&/^[a-f0-9]{64}$/.test(key);
 const base={ok:true,mode:'READ_ONLY',preflightEnabled,workerImplemented:false,syncActive:false,checkedAt:new Date().toISOString()};
 if(process.env.BITALIS_APPSHEET_QUEUE_STATUS_ENABLED!=='true'){
  return reply({...base,queueState:'DISABLED',queue:null});
 }
 try{
  const prisma=PrismaService.getInstance();
  const [linkedClients,oldest,lastDone,expiredLeases,total,...statusCounts]=await prisma.$transaction([

   prisma.appSheetClientLink.count(),
   prisma.appSheetSyncJob.findFirst({where:{status:{in:['PENDING','RETRY','RUNNING']}},orderBy:{createdAt:'asc'},select:{createdAt:true}}),
   prisma.appSheetSyncJob.findFirst({where:{status:'DONE'},orderBy:{updatedAt:'desc'},select:{updatedAt:true}}),
   prisma.appSheetSyncJob.count({where:{status:'RUNNING',leaseUntil:{lte:new Date()}}}),
   prisma.appSheetSyncJob.count(),
   prisma.appSheetSyncJob.count({where:{status:'PENDING'}}),
   prisma.appSheetSyncJob.count({where:{status:'RUNNING'}}),
   prisma.appSheetSyncJob.count({where:{status:'RETRY'}}),
   prisma.appSheetSyncJob.count({where:{status:'REVIEW'}}),
   prisma.appSheetSyncJob.count({where:{status:'DONE'}}),
   prisma.appSheetSyncJob.count({where:{status:'DEAD_LETTER'}})
  ]);
  const counts=Object.fromEntries(statuses.map((status,index)=>[status,statusCounts[index]??0])) as Record<typeof statuses[number],number>;
  const unknown=Math.max(0,total-statusCounts.reduce((sum,count)=>sum+count,0));
  return reply({...base,queueState:'AVAILABLE',queue:{counts,unknown,linkedClients,expiredLeases,oldestPendingAt:oldest?.createdAt.toISOString()??null,lastCompletedUpdateAt:lastDone?.updatedAt.toISOString()??null}});
 }catch{
  return reply({...base,queueState:'UNAVAILABLE',queue:null});
 }
}
