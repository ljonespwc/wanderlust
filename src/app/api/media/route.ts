import { checkOrigin, withUser, HttpError } from '@/lib/auth';
import { limitedBody, failure } from '@/lib/http';
import { saveImage } from '@/lib/media-write';
import {readTrip,readIdea} from '@/lib/sql-access';
import {publicGet} from '@/lib/public-fetch';
import {readPhotoToken,imageDigest} from '@/lib/photo-tokens';
export const runtime='nodejs';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{
  const bytes=await limitedBody(request,12_100_000);
  const form=await new Response(bytes,{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();
  const tripId=String(form.get('trip_id')||''),ideaId=form.get('idea_id')?String(form.get('idea_id')):undefined;
  await readTrip(tripId);if(ideaId&&(await readIdea(ideaId)).trip_id!==tripId)throw new HttpError('Choose an idea from this trip.');
  const token=form.get('photo_token'),file=form.get('file');let photo:Buffer,alt:string,source='';
  if(typeof token==='string'&&token){
    const ticket=readPhotoToken(token,user.id,{tripId,ideaId});
    let found;try{found=await publicGet(ticket.url,12_000_000);}catch{throw new HttpError('This photo is no longer available. Choose another or ask Scout again.',409);}
    if(!found.type.startsWith('image/')||imageDigest(found.bytes)!==ticket.digest)throw new HttpError('This photo changed at its source. Ask Scout for fresh choices.',409);
    photo=found.bytes;alt=ticket.title;source=ticket.source;
  }else{if(!(file instanceof File))throw new HttpError('Choose a photo.');photo=Buffer.from(await file.arrayBuffer());alt=String(form.get('alt')||file.name);}
  const mediaId=await saveImage(photo,tripId,ideaId||null,alt,source,user.id,form.get('make_cover')==='1');
  return Response.json({mediaId});
});}catch(e){return failure(e);}}
