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
