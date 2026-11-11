import fs from 'node:fs/promises';
import path from 'node:path';
import { userFrom,HttpError } from '@/lib/auth';
import { db,dataDir } from '@/lib/db';
import { avatarFilename } from '@/lib/profile';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{
  await userFrom(request.headers);const {id}=await params;
  const image=`/api/avatar/${id}`,filename=avatarFilename(image);
  if(!filename||!db().prepare('SELECT id FROM user WHERE image=?').get(image))throw new HttpError('Photo not found.',404);
  const photo=await fs.readFile(path.join(dataDir(),'uploads',filename)).catch(()=>{throw new HttpError('Photo not found.',404);});
  return new Response(photo,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
}catch(error){return failure(error);}}
