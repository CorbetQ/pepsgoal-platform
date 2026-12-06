const cacheName='pepsfood-magasin-1';
const shell=['./magasin.html','./magasin.js','./store-mode.js','./food.css','./pepsfood.svg','../home/config.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('pepsfood-magasin-')&&key!==cacheName)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==location.origin)return;
 const urls=shell.map(p=>new URL(p,self.registration.scope).href);
 if(urls.includes(event.request.url))event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));
 else if(event.request.mode==='navigate'&&new URL(event.request.url).pathname===new URL(self.registration.scope).pathname)
  event.respondWith(fetch(event.request).catch(()=>caches.match(new URL('magasin.html',self.registration.scope).href)));
});
