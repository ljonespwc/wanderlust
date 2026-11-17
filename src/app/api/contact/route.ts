import {deliverContact} from '@/lib/contact';
import {failure} from '@/lib/http';
export const runtime='nodejs';
export async function POST(request:Request){try{await deliverContact(request);return Response.json({ok:true},{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
