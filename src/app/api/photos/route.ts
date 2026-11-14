import {checkOrigin,withUser,HttpError} from '@/lib/auth';
import {jsonBody,failure} from '@/lib/http';
import {searchContext,findPhotos} from '@/lib/photo-search';
import {safeAiError} from '@/lib/ai';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{const context=searchContext(await jsonBody(request));
 const photos=await findPhotos(context,user.id,AbortSignal.any([request.signal,AbortSignal.timeout(120_000)]));
 return Response.json({photos},{headers:{'Cache-Control':'private, no-store'}});
});}catch(error){return failure(error instanceof HttpError?error:new HttpError(safeAiError(error),502));}}
