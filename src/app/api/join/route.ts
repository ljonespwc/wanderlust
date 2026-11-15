import {z} from 'zod';
import {auth,checkOrigin} from '@/lib/auth';
import {parse} from '@/lib/validation';
import {failure,jsonBody} from '@/lib/http';
import {invitationInfo,acceptInvitation} from '@/lib/sharing';
export const runtime='nodejs';
export async function POST(request:Request){try{
 checkOrigin(request);const p=parse(z.object({action:z.enum(['info','accept']),token:z.string().max(150),name:z.string().max(80).optional(),password:z.string().max(128).optional()}),await jsonBody(request));
 if(p.action==='info')return Response.json(await invitationInfo(p.token),{headers:{'Cache-Control':'no-store'}});
 const session=await auth().api.getSession({headers:request.headers});
 return Response.json(await acceptInvitation(p.token,session?.user||null,p.name&&p.password?{name:p.name,password:p.password}:undefined),{headers:{'Cache-Control':'no-store'}});
}catch(e){return failure(e);}}
