import {canSeeAvatar} from '@/lib/access';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withUser,HttpError } from '@/lib/auth';
import { db,dataDir } from '@/lib/db';
import { avatarFilename } from '@/lib/profile';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{return await withUser(request.headers,async user=>{
  const {id}=await params;
  const image=`/api/avatar/${id}`,filename=avatarFilename(image);
  const owner=db().prepare('SELECT id FROM user WHERE image=?').get(image) as {id:string}|undefined;
  if(!filename||!owner||!canSeeAvatar(user.id,owner.id))throw new HttpError('Photo not found.',404);
  const photo=await fs.readFile(path.join(dataDir(),'uploads',filename)).catch(()=>{throw new HttpError('Photo not found.',404);});
  return new Response(photo,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
});}catch(error){return failure(error);}}
