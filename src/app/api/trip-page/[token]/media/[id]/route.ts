import fs from 'node:fs/promises';
import path from 'node:path';
import {dataDir} from '@/lib/db';
import {publicTripPhoto} from '@/lib/trip-pages';
import {failure} from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{token:string;id:string}>}){try{
 const {token,id}=await params,media=publicTripPhoto(token,id),file=new URL(request.url).searchParams.has('full')?media.filename:media.thumbnail;
 const bytes=await fs.readFile(path.join(dataDir(),'uploads',path.basename(file)));
 // Recheck after I/O in case the owner disabled sharing or hid this photo.
 publicTripPhoto(token,id);
 return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
}catch(e){return failure(e);}}
