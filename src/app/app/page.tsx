import {redirect} from 'next/navigation';
import Wanderlust from '@/components/Wanderlust';
import {pageSession} from '@/lib/page-session';
import {searchString,signInUrl} from '@/lib/auth-return';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const query=searchString(await searchParams);
 if(!await pageSession())redirect(signInUrl('/app'+(query?'?'+query:'')));
 return <Wanderlust/>;
}
