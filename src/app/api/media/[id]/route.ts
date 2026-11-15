import {readUpload} from '@/lib/uploads';
import {withUser,HttpError} from '@/lib/auth';
import {privateTripPhoto} from '@/lib/private-media';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{return await withUser(request.headers,async user=>{
  const {id}=await params;
  const media=await privateTripPhoto(user.id,id);
  const file=new URL(request.url).searchParams.has('full')?media.filename:media.thumbnail;
  const bytes=await readUpload(file);
  const current=await privateTripPhoto(user.id,id);
  if(current.filename!==media.filename||current.thumbnail!==media.thumbnail||current.trip_id!==media.trip_id)throw new HttpError('Photo not found.',404);
  return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
});}catch(e){return failure(e);}}
