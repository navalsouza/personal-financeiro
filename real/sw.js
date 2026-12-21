const CACHE='pf-real-shell-v42-extrato-nas-visoes';
const FILES=['/real/index.html','/real/app-v17.js','/real/account-statement-v1.js','/real/install-v1.js','/real/quick-expense-v1.js','/real/quick-capture-v1.js','/real/voice-local-v1.js','/real/voice-local-worker-v1.mjs','/real/manifest.webmanifest','/icon-192.png','/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES.map(path=>new Request(path,{cache:'reload',credentials:'omit'}))))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('pf-real-shell-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==self.location.origin)return;
 if(req.mode==='navigate'&&(u.pathname==='/real/'||u.pathname==='/real/index.html')){
  event.respondWith(fetch(req).catch(async()=>{const cache=await caches.open(CACHE);return await cache.match('/real/index.html')||Response.error()}));return;
 }
 if(FILES.includes(u.pathname)&&!u.search){
  event.respondWith(fetch(req).catch(async()=>{const cache=await caches.open(CACHE);return await cache.match(u.pathname)||Response.error()}));
 }
});
// Only public application assets are cached. No API requests, tokens or financial records.

