import {z} from 'zod';
import {checkOrigin,withUser} from '@/lib/auth';
import {jsonBody,failure} from '@/lib/http';
import {parse} from '@/lib/validation';
import {readTrip} from '@/lib/sql-access';
import {previewLink} from '@/lib/link-preview';
export const runtime='nodejs';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{
 const p=parse(z.object({url:z.string().max(3000),tripId:z.string().max(80)}),await jsonBody(request));await readTrip(p.tripId);
 const preview=await previewLink(p.url,user.id,p.tripId);await readTrip(p.tripId);return Response.json(preview,{headers:{'Cache-Control':'private, no-store'}});
});}catch(e){return failure(e);}}
