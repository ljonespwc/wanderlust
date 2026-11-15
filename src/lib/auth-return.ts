// Only return to app-owned entry points. Never accept an external redirect.
export function authReturn(value:unknown):string {
 if(typeof value!=='string'||value.length>1000||!value.startsWith('/')||value.startsWith('//')||value.includes('\\'))return '/';
 const url=new URL(value,'https://wanderlust.invalid');
 return url.origin==='https://wanderlust.invalid'&&['/','/join'].includes(url.pathname)?url.pathname+url.search+url.hash:'/';
}
