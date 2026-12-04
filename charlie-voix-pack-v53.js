'use strict';
// Caches de logiciels consentis seulement. Aucun micro et aucun texte durant l’installation.
(function (env) {
 const CACHE_CODE='odicolor-voix-fr-code-v1',CACHE_DATA='odicolor-voix-fr-pack-v1';
 const MAX_ASSET=25*1024*1024, hex=x=>[...new Uint8Array(x)].map(b=>b.toString(16).padStart(2,'0')).join('');
 const paquet=()=>env.ODICOLOR_PWA?.voixFR||{};
 const fichier=n=>paquet()[n];
 function protocole(e){
   if(!e||!/^\/voix-fr\/v1\/[A-Za-z0-9._+-]+$/.test(e.chemin)||!Number.isInteger(e.octets)||
      e.octets<1||e.octets>=MAX_ASSET||!(/^[a-f0-9]{64}$/).test(e.sha256||''))throw Error('Asset invalide.');
   return new URL(e.chemin,env.location.origin).href;
 }
 async function copier(e,signal){
   const url=protocole(e), cle=url+'?sha256='+e.sha256;
   const code=e.famille.endsWith('-code');
   const cache=await caches.open(code?CACHE_CODE:CACHE_DATA);
   async function bytes(r){
     if(!r?.ok||!r.body)throw Error('Pack vocal indisponible sur ce service.');
     const l=r.body.getReader(), b=new Uint8Array(e.octets);let i=0;
     try { for(;;){
       signal.throwIfAborted();
       const {done,value}=await l.read();if(done)break;
       if(value.length+i>b.length)throw Error('Pack trop grand.');
       b.set(value,i);i+=value.length;
     }} finally {l.cancel().catch(()=>{});}
     if(i!==b.length||hex(await crypto.subtle.digest('SHA-256',b))!==e.sha256)throw Error('Empreinte du pack incorrecte.');
     signal.throwIfAborted();return b;
   }
   try{const ancien=await cache.match(cle);if(ancien)return (await bytes(ancien)).buffer;}
   catch(_){await cache.delete(cle);}
   const data=await bytes(await fetch(url,{method:'GET',mode:'same-origin',credentials:'same-origin',redirect:'error',signal}));
   const headers=code?{'Content-Type':'text/javascript; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'"}:{};
   await cache.put(cle,new Response(data,{headers}));
   signal.throwIfAborted();return data.buffer;
 }
 function controller(native){
   let tts,installation,numero=0,parole,playback;
   async function installer(){
     if(!env.isSecureContext||!env.navigator.serviceWorker?.controller||!env.caches)return false;
     installation?.abort();const a=installation=new AbortController();
     const signal=AbortSignal.any([a.signal,AbortSignal.timeout(60000)]);
     try {
       for(const e of Object.values(paquet()).filter(x=>x.famille==='tts-code'))await copier(e,signal);
       const wasm=await copier(fichier('espeak-ng.wasm'),signal);
       const coreData=await copier(fichier('espeak-ng.data'),signal);
       const voiceData=await copier(fichier('fr-male-data.bin'),signal);
       tts?.terminate();tts=null;
       signal.throwIfAborted();
       const w=new Worker(protocole(fichier('tts-espeak-fr.worker.mjs')),{type:'module'});
       try {
         await new Promise((ok,ko)=>{
           function nettoyer(){w.onmessage=null;w.onerror=null;signal.removeEventListener('abort',arret);}
           function arret(){nettoyer();ko(Error('Synthèse locale non prête.'));}
           signal.addEventListener('abort',arret,{once:true});
           w.onerror=arret;w.onmessage=({data})=>{
             if(data?.type!=='ready'||data.sampleRate!==22050)return arret();
             nettoyer();ok();
           };
           w.postMessage({type:'init',wasm,coreData,voiceData},[wasm,coreData,voiceData]);
         });
       }catch(e){w.terminate();throw e;}
       if(signal.aborted){w.terminate();return false;}
       tts=w;
       return true;
     }catch(_){return false;}
     finally{if(installation===a)installation=null;}
   }
   function arreterLecture(){
     native.arreterLecture();
     try{if(playback){playback.onended=null;playback.stop();}}catch(_){}
     playback=null;
     const p=parole;parole=null;
     if(p){clearTimeout(p.timer);p.ac.close().catch(()=>{});}
   }
   function parler(texte,fini){
     if(typeof texte!=='string'||!texte.trim())return false;
     // L’installation explicite choisit le moteur vérifié, même si Android annonce une autre voix locale.
     if(!tts)return native.parler(texte,fini);
     arreterLecture();
     let ac;
     try{ac=new AudioContext();}catch(_){return false;}
     const id=++numero,p=parole={id,ac};
     const fin=()=>{if(parole===p){arreterLecture();fini();}};
     p.timer=setTimeout(fin,15000);
     const resume=ac.resume();resume.catch(fin);
     tts.onmessage=async({data})=>{
       if(parole!==p||data?.id!==id)return;
       if(data.type!=='audio'||data.sampleRate!==22050||!(data.pcm instanceof ArrayBuffer)||
         data.pcm.byteLength<2||data.pcm.byteLength>22050*60*2||data.pcm.byteLength%2)return fin();
       try{
         await resume;if(parole!==p)return;
         const pcm=new Int16Array(data.pcm), buffer=ac.createBuffer(1,pcm.length,22050);
         const canal=buffer.getChannelData(0);for(let i=0;i<pcm.length;i++)canal[i]=pcm[i]/32768;
         clearTimeout(p.timer);p.timer=setTimeout(fin,(buffer.duration+2)*1000);
         const source=playback=ac.createBufferSource();source.buffer=buffer;source.connect(ac.destination);source.onended=fin;source.start();
       }catch(_){fin();}
     };
     tts.onerror=fin;
     try{tts.postMessage({type:'speak',id,text:texte.trim().slice(0,600)});return true;}
     catch(_){fin();return false;}
   }
   function nettoyer(){
     installation?.abort();installation=null;
     arreterLecture();tts?.terminate();tts=null;
   }
   return {installer,nettoyer,selectionnerVoix:()=>tts?{locale:true}:native.selectionnerVoix(),parler,arreterLecture,
     verifier:()=>native.verifier(),annulerVerification(){installation?.abort();native.annulerVerification();},
     ecouter:r=>native.ecouter(r),arreter:()=>native.arreter(),terminerEcoute:()=>native.terminerEcoute()};
 }
 env.CharlieVoixPack={controller};
})(window);
