import {redirect} from 'next/navigation';
import HomePage from '@/components/marketing/HomePage';
import {pageSession} from '@/lib/page-session';
import {APP_HOME,hasAppDestination,searchString} from '@/lib/auth-return';
export const dynamic='force-dynamic';
export const metadata={title:'Wanderlust: dream it up, pin it down',description:'Find ideas with Scout, plan your trip together, and share something to look forward to.',robots:{index:true,follow:true},alternates:{canonical:'https://wanderlust.day/'}};
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const query=searchString(await searchParams),params=new URLSearchParams(query);
 if(hasAppDestination(params))redirect(APP_HOME+'?'+query);
 if(params.get('home')!=='1'&&await pageSession())redirect(APP_HOME);
 return <HomePage/>;
}
