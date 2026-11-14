import { checkOrigin,withUser,HttpError } from '@/lib/auth';
import { limitedBody,failure } from '@/lib/http';
import { saveAvatar,removeAvatar } from '@/lib/profile';
export const runtime='nodejs';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{
  const bytes=await limitedBody(request,12_100_000);
  const form=await new Response(bytes,{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();
  const file=form.get('file');if(!(file instanceof File))throw new HttpError('Choose a photo.');
  const image=await saveAvatar(user.id,Buffer.from(await file.arrayBuffer()));
  return Response.json({image},{headers:{'Cache-Control':'private, no-store'}});
});}catch(error){return failure(error);}}
export async function DELETE(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{
  await removeAvatar(user.id);
  return Response.json({image:null},{headers:{'Cache-Control':'private, no-store'}});
});}catch(error){return failure(error);}}
