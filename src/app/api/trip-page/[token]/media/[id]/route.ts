import {readUpload} from '@/lib/uploads';
import {publicTripPhoto} from '@/lib/trip-pages';
import {failure} from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{token:string;id:string}>}){try{
 const {token,id}=await params,media=await publicTripPhoto(token,id),file=new URL(request.url).searchParams.has('full')?media.filename:media.thumbnail;
 const bytes=await readUpload(file);
 // Recheck after I/O in case the owner disabled sharing or hid this photo.
 await publicTripPhoto(token,id);
 return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer'}});
}catch(e){return failure(e);}}
