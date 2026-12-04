'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const D=require('../charlie-dialogue-v51.js');
const auj='2026-12-10', demain='2026-12-11';
const base={auj,clients:[
  {id:1,nom:'Garage Azur Test',ent:{adresse:'11 rue Test'},ville:'Palaiseau',cp:'91120',rappel:'2026-12-09',visites:[{date:'2026-12-04',res:'vu'}]},
  {id:2,nom:'Garage Corail Test',ville:'Massy',cp:'91300',rappel:'2026-12-11'}
],tournees:{[auj]:{ids:[1],res:{},rdv:{1:'09:15'}},[demain]:{ids:[2],res:{}}},calculerMois:()=>({nFactures:0,nAvoirs:0,totalCents:0})};
test('dialogue contextuel : garage, adresse, dernière visite, date et prochaine tournée',async()=>{
  const dialogue=D.creer({lireLocal:async()=>base});
  assert.match((await dialogue.demander('Charlie, Quel est mon prochain garage dans la tournée du téléphone ?')).texte,/Azur Test à 09:15/);
  assert.match((await dialogue.demander('Et son adresse ?')).texte,/11 rue Test/);
  assert.match((await dialogue.demander('Et la dernière visite ?')).texte,/04\/12\/2026/);
  assert.match((await dialogue.demander('Adresse de Garage Inconnu ?')).texte,/De quel garage/);
  assert.match((await dialogue.demander('Quel est mon prochain garage dans la tournée du téléphone ?')).texte,/Azur Test/);
  assert.match((await dialogue.demander('Et demain ?')).texte,/Corail Test sans horaire renseigné le 11\/12\/2026/);
  assert.match((await dialogue.demander('Et son adresse ?')).texte,/pas d’adresse précise.*Corail Test/);
  assert.match((await dialogue.demander('Ma tournée le 31/02/2026')).texte,/date est invalide/);
  assert.match((await dialogue.demander('Ma tournée il y a trois semaines')).texte,/date|tournée/);
});
test('les réponses distinguent l’état local, la prévision, les pièces absentes et aucune action',async()=>{
  const dialogue=D.creer({lireLocal:async()=>({...base,tournees:{},tournee:{jour:auj,proposition:{plan:{ordre:[{garageId:1}]}}}})});
  assert.match((await dialogue.demander('Quelle est ma tournée ?')).texte,/pas de tournée validée/);
  assert.match((await dialogue.demander('Quel est mon CA ?')).texte,/Aucune facture/);
  assert.match((await dialogue.demander('Quel est mon CA ?')).texte,/20 000 € HT/);
  assert.match((await dialogue.demander('Enregistre une visite pour Garage Azur Test')).texte,/ne fais que consulter/);
  assert.match((await dialogue.demander('Fais-moi rire')).texte,/Je peux lire ta tournée/);
});
test('un énoncé local ne déclenche aucun réseau, le briefing utilise un GET fixe sans historique',async()=>{
  let lectures=0;
  const dialogue=D.creer({lireLocal:async()=>base,briefing:()=>D.lireBriefing(async(url,opts)=>{
    lectures++;assert.equal(url,'/api/charlie/briefing');assert.equal(opts.method,'GET');assert.equal(opts.cache,'no-store');
    assert.equal(opts.credentials,'same-origin');assert.equal(opts.mode,'same-origin');
    assert.deepEqual(opts.headers,{Accept:'application/json'});assert.equal(opts.body,undefined);
    return Response.json({source:'Airtable',luA:'2026-12-10T07:30:00Z',opportunites:[
      {nom:'Opportunité A',compte:'Garage A',etape:'Conquête',prochaineAction:'Préparer une offre'},
      {nom:'Opportunité B',compte:'Garage B',etape:'Devis',prochaineAction:'Relancer par téléphone'}
    ],finances:{importe:false},objectifCents:2000000});
  })});
  await dialogue.demander('Prochain garage');await dialogue.demander('Et son adresse ?');assert.equal(lectures,0);
  assert.match((await dialogue.demander('Mon briefing Airtable')).texte,/2 opportunité/);
  const x=await dialogue.demander('Et les offres ?');
  assert.match(x.texte,/1 opportunité.*\nOpportunité A/);
  assert.doesNotMatch(x.texte,/Opportunité B/);
  assert.match(x.texte,/Aucun import EBP/);assert.match(x.source,/Airtable/);
  assert.equal(lectures,2);
  assert.equal(await D.lireBriefing(async()=>Response.json({source:'Airtable',luA:'mauvaise'})),null);
});
test('micro et lecture : français local obligatoire, une écoute à la fois, aucun repli sur le cloud',async()=>{
  let starts=0, aborte=0, instance, audio, avail='downloadable', controles=[];
  class R {
    get processLocally(){return this.l;} set processLocally(v){this.l=v;}
    static async available(opts){controles.push(opts);return avail;}
    constructor(){instance=this;}
    start(){assert.equal(this.processLocally,true);assert.equal(this.lang,'fr-FR');starts++;}
    abort(){aborte++;}
    stop(){this.onend();}
  }
  const remote={lang:'fr-FR',localService:false}, local={lang:'fr-FR',localService:true};let voix=[remote];
  class U{constructor(t){this.text=t;}}
  const api=D.voixLocale({SpeechRecognition:R,SpeechSynthesisUtterance:U,speechSynthesis:{getVoices:()=>voix,speak:u=>{audio=u;}}});
  assert.equal(await api.verifier(),false);assert.equal(api.ecouter({}),false);assert.equal(api.parler('Bonsoir'),false);
  avail='available';assert.equal(await api.verifier(),true);
  assert.deepEqual(controles,[{langs:['fr-FR'],processLocally:true},{langs:['fr-FR'],processLocally:true}]);
  let dicte='';assert.equal(api.ecouter({recu:t=>{dicte=t;},termine:()=>{},erreur:()=>{}}),true);
  assert.equal(api.ecouter({}),false);
  const r=[{transcript:'Quels garages ?'}];r.isFinal=true;instance.onresult({results:[r]});assert.equal(dicte,'Quels garages ?');
  api.arreter();assert.equal(aborte,1);assert.equal(starts,1);
  instance.onresult({results:[r]});assert.equal(dicte,'Quels garages ?');
  voix=[remote,local];assert.equal(api.parler('Bonsoir'),true);assert.equal(audio.voice,local);assert.equal(audio.lang,'fr-FR');
  assert.equal(await D.voixLocale({SpeechRecognition:class{get processLocally(){return true;}}}).verifier(),false);
});
test('une vérification audio annulée ou dépassée et un événement TTS ancien ne réactivent rien',async()=>{
  let finVerif=[],avances=[],annulations=0;
  class R {
    get processLocally(){return this.l;} set processLocally(v){this.l=v;}
    static available(){return new Promise(ok=>finVerif.push(ok));}
  }
  class U{constructor(t){this.text=t;}}
  const api=D.voixLocale({SpeechRecognition:R,SpeechSynthesisUtterance:U,speechSynthesis:{
    getVoices:()=>[{lang:'fr-FR',localService:true}],speak:u=>avances.push(u),cancel:()=>annulations++
  }});
  const ancien=api.verifier();api.annulerVerification();const actuel=api.verifier();
  finVerif[1]('unavailable');assert.equal(await actuel,false);
  finVerif[0]('available');assert.equal(await ancien,false);
  assert.equal(api.ecouter({}),false);
  let termines=0;
  api.parler('ancien',()=>termines++);api.arreterLecture();
  api.parler('actuel',()=>termines++);avances[0].onend();
  assert.equal(termines,0);api.arreterLecture();assert.equal(annulations,2);
});

test('CA annuel et portefeuille : seul le lot agrégé répond et son périmètre est explicite',async()=>{
  let lectures=0;
  const lot={depuis:2026,anneeFichier:2026,totalCentimes:57842,decembreCentimes:23887};
  const d=D.creer({lireLocal:async()=>{throw Error('Factures locales hors périmètre');},portefeuille:async()=>{lectures++;return lot;}});
  for(const q of ['Quel est mon CA de 2025 à aujourd’hui ?', 'Chiffre d’affaires depuis 2025', 'Mon CA de 2025 à 2026']){
    const r=(await d.demander(q)).texte;
    assert.match(r,/pas confirmer un total sur toute la période/);
    assert.match(r,/uniquement ce que montre le fichier 2026/);
    assert.match(r,/578,42/);
    assert.match(r,/n’est pas du chiffre d’affaires facturé vérifié/);
  }
  for(const q of ['Mon CA 2025', 'Et 2025 ?', 'CA de mon portefeuille en 2025', 'CA de mon portefeuille depuis 2027']){
    const r=(await d.demander(q)).texte;
    assert.match(r,/pas donner de montant pour 20(?:25|27)/);
    assert.doesNotMatch(r,/578,42|238,87|0,00/);
  }
  for(const q of ['CA de mon portefeuille', 'Quel est mon CA 2026 ?', 'Chiffre d’affaires en 2026']){
    assert.match((await d.demander(q)).texte,/Total HT du fichier 2026 : 578,42/);
  }
  assert.equal(lectures,10);
});

test('la semaine et les pièces de facturation explicites ne deviennent jamais le relevé agrégé',async()=>{
  let appels=0;
  const d=D.creer({lireLocal:async()=>({...base,calculerMois:()=>({nFactures:1,nAvoirs:0,totalCents:2367})}),
    portefeuille:async()=>{appels++;throw Error('Portefeuille hors périmètre');}});
  assert.match((await d.demander('CA facturé')).texte,/Total des pièces locales.*23,67/);
  assert.match((await d.demander('CA facturé 2026')).texte,/pas confirmer un chiffre facturé pour cette période/);
  assert.match((await d.demander('Chiffre d’affaires facturé depuis 2025')).texte,/pas confirmer un chiffre facturé pour cette période/);
  for(const q of ['CA S1','CA de la semaine 1','CA de mon portefeuille S1']){
    const r=(await d.demander(q)).texte;
    assert.match(r,/pas confirmer un chiffre pour cette semaine/);
    assert.doesNotMatch(r,/23,67/);
  }
  assert.match((await d.demander('CA facturé de mon portefeuille')).texte,/n’est pas du CA facturé vérifié/);
  assert.equal(appels,0);
});
