import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import HomePage from '@/components/marketing/HomePage';
import {pageSession} from '@/lib/page-session';
import {APP_HOME,hasAppDestination,searchString} from '@/lib/auth-return';
export const dynamic='force-dynamic';
const title='Wanderlust: dream it up, pin it down';
const description='Find ideas with Scout, plan your trip together, and share something to look forward to.';
const shareImage={
 url:'https://wanderlust.day/homepage/share-postcards-20261207.jpg',
 width:1200,height:630,type:'image/jpeg',
 alt:'Wanderlust travel postcards showing Kyoto, the Algarve, and Santorini.'
};
export const metadata:Metadata={
 title,description,robots:{index:true,follow:true},
 alternates:{canonical:'https://wanderlust.day/'},
 openGraph:{type:'website',siteName:'Wanderlust',url:'https://wanderlust.day/',title,description,images:[shareImage]},
 twitter:{card:'summary_large_image',title,description,images:[{url:shareImage.url,alt:shareImage.alt}]}
};
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const query=searchString(await searchParams),params=new URLSearchParams(query);
 if(hasAppDestination(params))redirect(APP_HOME+'?'+query);
 if(params.get('home')!=='1'&&await pageSession())redirect(APP_HOME);
 return <HomePage/>;
}
