import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
export function publicUrl(value:string) {
  const u=new URL(value);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||(u.port&&!['80','443'].includes(u.port)))throw new Error('Only public web links are supported.');
  const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');
  if(!host.includes('.')&&!ipaddr.isValid(host))throw new Error('Local addresses cannot be fetched.');
  if(/(^|\.)(localhost|local|internal|ts\.net)$/.test(host))throw new Error('Private addresses cannot be fetched.');
  if(ipaddr.isValid(host)&&!publicIp(host))throw new Error('Private addresses cannot be fetched.');
  return u;
}
export function publicIp(value:string) {try {let ip=ipaddr.parse(value);if(ip.kind()==='ipv6'&&(ip as ipaddr.IPv6).isIPv4MappedAddress())ip=(ip as ipaddr.IPv6).toIPv4Address();return ip.range()==='unicast';}catch{return false;}}
export async function publicGet(value:string,maxBytes=1_500_000,redirects=0,validateUrl?:(url:URL)=>void):Promise<{bytes:Buffer;type:string;url:string}> {
  if(redirects>4)throw new Error('Too many redirects.');
  const u=publicUrl(value),host=u.hostname.replace(/^\[|\]$/g,'');
  validateUrl?.(u);
  const addresses=await lookup(host,{all:true});
  if(!addresses.length||addresses.some(a=>!publicIp(a.address)))throw new Error('Private addresses cannot be fetched.');
  const address=addresses[0];
  const result=await new Promise<{bytes:Buffer;type:string;location?:string;status:number}>((resolve,reject)=>{
    const request=(u.protocol==='https:'?https:http).request(u,{
      method:'GET',family:address.family,headers:{'User-Agent':'Wanderlust/0.1 (private travel link preview)','Accept':'text/html,image/*;q=0.9','Accept-Encoding':'identity'},
      lookup:((_hostname:unknown,_options:unknown,callback:(error:Error|null,address:string,family:number)=>void)=>callback(null,address.address,address.family)) as never
    },res=>{
      const status=res.statusCode||500;
      if(status>=300&&status<400&&res.headers.location){
        res.resume();
        try{resolve({bytes:Buffer.alloc(0),type:'',location:new URL(res.headers.location,u).href,status});}
        catch{reject(new Error('The source returned an invalid redirect.'));}
        return;
      }
      if(status<200||status>=300){res.resume();reject(new Error(`Source returned HTTP ${status}.`));return;}
      const chunks:Buffer[]=[];let size=0;
      res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>maxBytes)request.destroy(new Error('The source response is too large.'));else chunks.push(chunk);});
      res.on('end',()=>resolve({bytes:Buffer.concat(chunks),type:String(res.headers['content-type']||''),status}));res.on('error',reject);
    });
    const timer=setTimeout(()=>request.destroy(new Error('The source took too long to respond.')),8000);
    request.on('close',()=>clearTimeout(timer));request.on('error',reject);request.end();
  });
  if(result.location)return publicGet(result.location,maxBytes,redirects+1,validateUrl);
  return {...result,url:u.href};
}
