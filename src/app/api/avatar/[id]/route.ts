import {privateAvatar} from '@/lib/private-media';
import {readUpload} from '@/lib/uploads';
import { withUser,HttpError } from '@/lib/auth';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{return await withUser(request.headers,async user=>{
  const {id}=await params;
  const filename=await privateAvatar(user.id,id);
  const photo=await readUpload(filename).catch(()=>{throw new HttpError('Photo not found.',404);});
  await privateAvatar(user.id,id);
  return new Response(photo,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
});}catch(error){return failure(error);}}
