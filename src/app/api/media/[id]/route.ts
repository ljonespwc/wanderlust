import fs from 'node:fs/promises';
import path from 'node:path';
import { userFrom, HttpError } from '@/lib/auth';
import { db, dataDir } from '@/lib/db';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{
  await userFrom(request.headers);const {id}=await params;
  const media=db().prepare('SELECT filename,thumbnail FROM media WHERE id=?').get(id) as {filename:string;thumbnail:string}|undefined;
  if(!media)throw new HttpError('Photo not found.',404);
  const file=new URL(request.url).searchParams.has('full')?media.filename:media.thumbnail;
  return new Response(await fs.readFile(path.join(dataDir(),'uploads',path.basename(file))),{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','Vary':'Cookie'}});
}catch(e){return failure(e);}}
