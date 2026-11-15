import { withUser,HttpError } from '@/lib/auth';
import {readActivityPage} from '@/lib/companion-reader';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{return await withUser(request.headers,async user=>{const raw=new URL(request.url).searchParams.get('before');const before=raw?Number(raw):Number.MAX_SAFE_INTEGER;if(!Number.isSafeInteger(before)||before<0)throw new HttpError('Invalid activity page.');return Response.json(await readActivityPage(user.id,before),{headers:{'Cache-Control':'private, no-store'}});});}catch(e){return failure(e)}}
