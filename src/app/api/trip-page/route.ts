import {z} from 'zod';
import {withUser,checkOrigin} from '@/lib/auth';
import {parse} from '@/lib/validation';
import {failure,jsonBody} from '@/lib/http';
import {tripPageSettings,changeTripPage} from '@/lib/trip-pages';
import {publicSignupEnabled} from '@/lib/email';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
export async function GET(request:Request){try{return await withUser(request.headers,async user=>Response.json({...await tripPageSettings(user,new URL(request.url).searchParams.get('trip')||''),signupEnabled:publicSignupEnabled()},{headers}));}catch(e){return failure(e);}}
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{const p=parse(z.object({tripId:z.string().min(1).max(80),version:z.number().int().nonnegative(),action:z.enum(['save','disable','replace']),options:z.unknown().optional()}),await jsonBody(request));return Response.json({...await changeTripPage(user,p.tripId,p.version,p.action,p.options),signupEnabled:publicSignupEnabled()},{headers});});}catch(e){return failure(e);}}
