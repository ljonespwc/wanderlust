import type { Metadata } from 'next';
import './globals.css';
export const metadata:Metadata={title:'Wanderlust · Lance & Tina',description:'A private place to dream up your next trip together.',robots:{index:false,follow:false},appleWebApp:{capable:true,title:'Wanderlust'},icons:{icon:[{url:'/icons/ribbon-w-32.png',type:'image/png',sizes:'32x32'},{url:'/icons/ribbon-w-16.png',type:'image/png',sizes:'16x16'}],apple:{url:'/icons/ribbon-w-180.png',sizes:'180x180',type:'image/png'}}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
