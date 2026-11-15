import {withUser,HttpError} from '@/lib/auth';
import {failure} from '@/lib/http';
import {readTrip} from '@/lib/sql-access';
import {linkedPlace,photoBytes} from '@/lib/places';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{return await withUser(request.headers,async _user=>{
 const p=new URL(request.url).searchParams;
 const id=await linkedPlace(p.get('trip')||'',p.get('entity')||'');if(!id)throw new HttpError('No restaurant photo available.',404);
 const image=await photoBytes(id,p.get('photo')||undefined);await readTrip(p.get('trip')||'');return new Response(image.bytes,{headers:{'Content-Type':image.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});}catch(e){return failure(e);}}
