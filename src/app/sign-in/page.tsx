import {redirect} from 'next/navigation';
import {SignInPage} from '@/components/SignIn';
import {pageSession} from '@/lib/page-session';
import {authReturn} from '@/lib/auth-return';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{next?:string}>}){
 const next=authReturn((await searchParams).next);
 if(await pageSession())redirect(next);
 return <SignInPage returnTo={next}/>;
}
