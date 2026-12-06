const cacheName='pepshome-shell-0.6.0';
const shell=['./','./index.html','./icon.svg','./maison.svg','./home.css','./home.js','./config.js','./workspace.js','./energy.js','./domain.js','./catalog/sections.json','./documents.js','./connections.js','./offline.js','./layout.js','./privacy.js','./desk.js','./notebook.js','./private-tools.js','./restore.js','./vendor/qr.js','./vendor/scan.js','./vendor/zip.js','./vendor/tesseract.esm.min.js','./vendor/worker.min.js','./vendor/tesseract-core-lstm.wasm.js','./vendor/eng.traineddata.gz','./confirmation.js','./schedule.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('pepshome-shell-')&&k!==cacheName).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),base=new URL(self.registration.scope);
  if(event.request.method!=='GET'||url.origin!==base.origin)return;
  const path=url.pathname;
  if(!shell.some(asset=>new URL(asset,base).pathname===path))return;
  event.respondWith(fetch(event.request).catch(async()=>await caches.match(new URL(path,base.origin).href)||Response.error()));
});
