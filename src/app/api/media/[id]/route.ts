import {readUpload} from '@/lib/uploads';
import { withUser, HttpError } from '@/lib/auth';
import {requireTrip} from '@/lib/access';
import { db } from '@/lib/db';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{return await withUser(request.headers,async _user=>{
  const {id}=await params;
  const media=db().prepare('SELECT filename,thumbnail,trip_id FROM media WHERE id=?').get(id) as {filename:string;thumbnail:string;trip_id:string}|undefined;
  if(!media)throw new HttpError('Photo not found.',404);requireTrip(media.trip_id);
  const file=new URL(request.url).searchParams.has('full')?media.filename:media.thumbnail;
  const bytes=await readUpload(file);
  requireTrip(media.trip_id);
  return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
});}catch(e){return failure(e);}}
