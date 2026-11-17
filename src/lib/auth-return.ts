export const APP_HOME='/app';
export const START_TRIP='/app?new=trip';
export const PUBLIC_HOME='/?home=1';
const appParameters=new Set(['trip','view','idea','day','job','candidate','dining','fromIdea','fromDay','parent','area','lat','lng','share','updates','preferences','show','type','q','map','assist','edit','new','activity','comments']);
export function hasAppDestination(params:URLSearchParams){return [...params.keys()].some(key=>appParameters.has(key));}
export function searchString(values:Record<string,string|string[]|undefined>){const params=new URLSearchParams();for(const [key,value] of Object.entries(values))for(const item of Array.isArray(value)?value:value===undefined?[]:[value])params.append(key,item);return params.toString();}
// Only return to app-owned entry points. Normalize old bookmarks without losing intent.
export function authReturn(value:unknown):string {
 if(typeof value!=='string'||value.length>4000||!value.startsWith('/')||value.startsWith('//')||/[\\\u0000-\u0020]/.test(value))return APP_HOME;
 const url=new URL(value,'https://wanderlust.invalid');
 if(url.origin!=='https://wanderlust.invalid'||!['/','/app','/join'].includes(url.pathname))return APP_HOME;
 if(url.pathname==='/'){url.pathname=APP_HOME;url.searchParams.delete('home');}
 return url.pathname+url.search+url.hash;
}
export function signInUrl(next:unknown=APP_HOME){return '/sign-in?'+new URLSearchParams({next:authReturn(next)});}
