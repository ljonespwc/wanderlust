/* Only device ownership is stored. No trip pages, API responses or photos are cached. */
const DEVICE_CACHE='wanderlust-device-v1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 if(event.request.mode!=='navigate'||new URL(event.request.url).origin!==self.location.origin)return;
 event.respondWith((async()=>{try{return await fetch(event.request)}catch{return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wanderlust</title><style>body{margin:0;padding:12vh 24px;font:18px/1.6 system-ui;color:#17203e;background:white}main{max-width:460px;margin:auto}h1{font-size:42px;line-height:1.1;letter-spacing:-1.5px}p{color:#626b81}button{font:600 18px system-ui;border:0;border-radius:12px;padding:17px 24px;background:#3655ff;color:white;cursor:pointer}</style><main><h1>Couldn’t connect.</h1><p>Check your internet connection, then try again.</p><button onclick="location.reload()">Try again</button></main></html>`,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})}})());
});
self.addEventListener('message',event=>{
 if(!event.source?.url||new URL(event.source.url).origin!==self.location.origin)return;
 event.waitUntil((async()=>{
  if(event.data?.type==='owner'){const c=await caches.open(DEVICE_CACHE);await c.put('/__notification_owner',new Response(JSON.stringify({id:event.data.id})));}
  if(event.data?.type==='clear-owner'){await caches.delete(DEVICE_CACHE);for(const n of await self.registration.getNotifications())n.close();}
  event.ports?.[0]?.postMessage('done');
 })());
});
self.addEventListener('push',event=>event.waitUntil((async()=>{
 let data;try{data=event.data.json()}catch{return}
 const c=await caches.open(DEVICE_CACHE);const stored=await c.match('/__notification_owner');const owner=stored?await stored.json():null;
 if(!owner||owner.id!==data.owner)return;
 const u=new URL(data.url||'/app',self.location.origin);if(u.origin!==self.location.origin||!['/','/app'].includes(u.pathname))return;
 await self.registration.showNotification('Wanderlust ✨',{body:String(data.body||'A little nudge from Wanderlust. Come see what’s new.'),icon:'/icons/ribbon-w-192.png',badge:'/icons/ribbon-w-192.png',tag:data.tag,data:{url:u.href},renotify:false});
})()));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const url=new URL(event.notification.data?.url||'/app',self.location.origin);if(url.origin!==self.location.origin||!['/','/app'].includes(url.pathname))return;
 // A new window preserves any unfinished form in an already open tab.
 await self.clients.openWindow(url.href);
 })());
});
