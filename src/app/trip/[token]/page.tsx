import {publicSignupEnabled} from '@/lib/email';
import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {publicTripPage} from '@/lib/trip-pages';
import {HttpError} from '@/lib/errors';
import {PublicTripPage} from '@/components/PublicTripPage';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
type Props={params:Promise<{token:string}>};
export async function generateMetadata({params}:Props):Promise<Metadata>{
 try{const {token}=await params,p=await publicTripPage(token);return {title:`${p.title} · Wanderlust`,description:p.intro||`A little inspiration from ${p.destination||'a trip made with Wanderlust'}.`,robots:{index:false,follow:false,noarchive:true},openGraph:{title:p.title,description:p.intro||'Something to look forward to! A trip made with Wanderlust.',type:'website',...(p.cover?{images:[`${process.env.BETTER_AUTH_URL}/api/trip-page/${token}/media/${p.cover.id}?full=1`]}:{})}};}catch{return {title:'Wanderlust',robots:{index:false,follow:false}};}
}
export default async function Page({params}:Props){try{const {token}=await params;return <PublicTripPage page={await publicTripPage(token)} mediaBase={`/api/trip-page/${token}/media`} signupEnabled={publicSignupEnabled()}/>;}catch(e){if(e instanceof HttpError&&e.status===404)notFound();throw e;}}
