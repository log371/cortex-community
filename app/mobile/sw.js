// Only the public shell can be reused. No note, session, response or pairing API enters Cache Storage.
const version='cortex-2.2.3-source',publicFiles=['/','/mobile.js','/mobile.css','/app.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(publicFiles)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('cortex-')&&name!==version)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method==='GET'&&u.origin===self.location.origin&&!u.search&&publicFiles.includes(u.pathname))
    e.respondWith(fetch(e.request).catch(()=>caches.match(u.pathname)));
});
