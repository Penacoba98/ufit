// Service worker de Ufit (generado). Versión ab1f219774
const CACHE='ufit-ab1f219774';
const C3D='ufit-3d-8f7fb3af';
const BASE=['./','index.html','manifest.webmanifest','iconos/icono-192.png?v=3','iconos/icono-512.png?v=3','iconos/maskable-512.png?v=3','iconos/apple-touch-icon.png?v=3'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(BASE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE&&n!==C3D).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  // Página: primero internet (para ver siempre lo último) y, sin conexión, la copia guardada.
  if(r.mode==='navigate'){e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(CACHE).then(x=>x.put('index.html',c));return res}).catch(()=>caches.match('index.html')));return}
  // Persona 3D: se descarga una vez y se guarda aparte (no se borra al publicar otra versión).
  if(u.pathname.includes('/3d/')){e.respondWith(caches.open(C3D).then(c=>c.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok)c.put(r,res.clone());return res}))));return}
  // Iconos y letra: la copia guardada y, si no hay, internet.
  if(u.origin===location.origin||/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){
    e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c))}return res})));
  }
});
