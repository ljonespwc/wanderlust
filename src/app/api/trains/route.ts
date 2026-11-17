import {checkOrigin,withUser,HttpError} from '@/lib/auth';
import {jsonBody,failure} from '@/lib/http';
import {parse} from '@/lib/validation';
import {trainImportRequest,importTrains} from '@/lib/train-import';
import {safeAiError} from '@/lib/ai';
export const runtime='nodejs';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async()=>{
 const input=parse(trainImportRequest,await jsonBody(request));
 return Response.json(await importTrains(input.text,AbortSignal.any([request.signal,AbortSignal.timeout(90000)])),{headers:{'Cache-Control':'private, no-store'}});
});}catch(e){return failure(e instanceof HttpError?e:new HttpError(safeAiError(e),502));}}
