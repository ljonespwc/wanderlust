import { checkOrigin, withUser, HttpError } from '@/lib/auth';
import { failure, jsonBody } from '@/lib/http';
import { appState, mutate } from '@/lib/store';
import { previewIdea } from '@/lib/media';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{return await withUser(request.headers,async user=>{return Response.json(appState(user,new URL(request.url).searchParams.get('trip')||undefined),{headers:{'Cache-Control':'private, no-store'}});});}catch(e){return failure(e);}}
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{const body=await jsonBody(request);
  if(body.action==='preview'){if(typeof body.data?.idea_id!=='string')throw new HttpError('Choose an idea.');return Response.json(await previewIdea(body.data.idea_id));}
  return Response.json(mutate(user,body));
});}catch(e){return failure(e);}}
