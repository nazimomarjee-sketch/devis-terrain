'use strict';
/* ODICOLOR — Accueil commercial v23.
   Vue terrain uniquement : ne modifie aucun devis, client, paiement ou historique.
   Les opportunités EBP sont utilisées uniquement si leurs preuves sont recevables. */
(function () {
  const lim = (s, n=180) => String(s == null ? '' : s).slice(0,n);
  const lien = (url, label, cls='sec') => h('a',{href:url,class:'btn '+cls},label);
  const p = (txt, cls='mut') => h('p',{class:cls},txt);
  const dateValide = s => /^\d{4}-\d{2}-\d{2}$/.test(s||'');
  const montant = n => eur(Number(n)||0);
  const compteBloque = c => Boolean(c && c.compte && c.compte.statut==='bloque');
  const dateExport = pc => pc && dateValide(pc.arrete) ? 'EBP du '+dateFr(pc.arrete+'T12:00:00') : 'EBP non synchronisé';

  // Objectif = CA FACTURÉ HT (factures − avoirs saisis). Les commandes et les encaissements restent affichés à part : jamais confondus avec le CA.
  function carteObjectif(dv, pc, now, caStore, cl) {
    const sw=semaineObj(dv,now), objectif=Math.max(0,Number(sw.cible)||0), om=objectifDuMois(now);
    const renseigne=ODICOLOR_CA.aDesPieces(caStore), auj=jourLocal(now), mk=auj.slice(0,7);
    const source=pc && pc.chiffre && pc.chiffre.source==='import';
    const jourPc=pc && dateValide(pc.arrete) ? ecartJours(pc.arrete,now.getTime()) : Infinity;
    const ligneEbp=source && jourPc>=0 && jourPc<=7
      ? dateExport(pc)+' · montants EBP à consulter sur Mon travail'
      : 'Données EBP non validées ou anciennes';
    const semaine=renseigne?ODICOLOR_CA.calculer(caStore,sw.l,auj):null, mois=renseigne?ODICOLOR_CA.calculerMois(caStore,mk):null;
    const saisies=Boolean(mois&&(mois.nFactures||mois.nAvoirs));
    const cap=2000000;
    const jalons=[
      {cle:'2026-12',nom:'Déc.',nomLong:'Décembre',confirme:500000},
      {cle:'2027-01',nom:'Janv.',nomLong:'Janvier',suggestion:1000000},
      {cle:'2027-02',nom:'Févr.',nomLong:'Février',confirme:cap}
    ];
    const cibleDe=j=>j.confirme??objectifDuMois(new Date(j.cle+'-15T12:00:00'))?.cents;
    const actuel=jalons.find(j=>j.cle===mk);
    const cible=actuel?(cibleDe(actuel)||actuel.suggestion):(om?.cents||cap);
    const cibleIndicative=Boolean(actuel&&!cibleDe(actuel));
    const pct=n=>Math.max(0,Math.min(100,Math.round(n/cible*100)));
    const jauge=(n,libelle)=>h('div',{class:'piste v23-jauge',role:'progressbar','aria-valuenow':pct(n),
      'aria-valuemin':'0','aria-valuemax':'100','aria-label':libelle},
        h('div',{class:'rempli',style:'width:'+pct(n)+'%'}));
    const releve=h('div',{class:'v23-releve','aria-live':'polite',hidden:true});
    const peutLire=mk==='2026-12'&&window.ODICOLOR_PWA?.terrainEnLigne&&window.CharliePortefeuille;
    if(peutLire)void window.CharliePortefeuille.lire().then(d=>{
      if(!d||d.anneeFichier!==2026||!Number.isSafeInteger(d.decembreCentimes)||!releve.isConnected)return;
      const n=d.decembreCentimes;
      releve.replaceChildren(
        h('strong',{},montant(n)+' HT'),h('small',{},'Relevé de décembre · provisoire'),
        !saisies?h('small',{},pct(n)+' % '+(cibleIndicative?'du palier indicatif':'de l’objectif')+' de décembre'):null,
        !saisies?jauge(n,'Avancement indicatif d’après le relevé de décembre'):null);
      releve.hidden=false;
    }).catch(()=>{});
    const commandes=dv.filter(d=>d.commandeLe&&String(d.commandeLe).slice(0,7)===mk).reduce((a,d)=>a+totaux(d).ht,0);
    const encaisse=(cl||[]).reduce((a,c)=>a+(Array.isArray(c.factures)?c.factures:[]).filter(f=>f&&f.regleLe&&String(f.regleLe).slice(0,7)===mk).reduce((b,f)=>b+(f.montant||0),0),0);
    return h('section',{class:'carte v23-objectif','aria-labelledby':'acc-ca-titre'},
      h('h2',{id:'acc-ca-titre'},'CA facturé HT ce mois'),
      h('details',{class:'v49-ca-details'},
        h('summary',{'aria-label':'Détails du CA facturé'},
          h('span',{class:'v49-ca-resume'},
            h('span',{class:'v23-argent'},h('strong',{},saisies?montant(mois.totalCents):'Non renseigné')),
            h('span',{class:'v23-cap'},saisies
              ?pct(mois.totalCents)+' % '+(cibleIndicative?'du palier indicatif':'de l’objectif')
              :'Voir la source et les détails')),
          h('span',{class:'v23-ca-chevron','aria-hidden':'true'},'⌄')),
        p('Source : factures et avoirs HT saisis.'),
        saisies?null:p('Aucune facture ni aucun avoir saisi pour ce mois. Le relevé agrégé est affiché séparément, sans être ajouté au CA facturé.'),
        semaine&&(semaine.nFactures||semaine.nAvoirs)?p('Semaine en cours : '+montant(semaine.totalCents)+(objectif?' / '+montant(objectif):'')+' HT'):null,
        p('Commandes envoyées : '+montant(commandes)+' HT · Encaissé : '+montant(encaisse)+' · '+ligneEbp),
        h('a',{href:'#/ca',class:'v23-lien-calme','aria-label':'Saisir mon CA facturé'},'Voir les factures et avoirs')),
      saisies?jauge(mois.totalCents,'Avancement du CA facturé du mois'):null,
      releve,
      h('ul',{class:'v23-jalons','aria-label':'Objectifs HT de décembre à février'},jalons.map(j=>{
        const montantCible=cibleDe(j);
        return h('li',{'aria-current':j===actuel?'date':null},h('abbr',{title:j.nomLong},j.nom),
          h('strong',{},montant(montantCible||j.suggestion).replace(/,00(?=\s*€)/,'')),
          !montantCible?h('small',{},'Indicatif'):null);
      })));

  }

  function candidats(dv,cl,pc,tours) {
    const out=[], maintenant=Date.now(), today=jourLocal(maintenant), map=new Map(cl.map(c=>[c.id,c]));
    const ajouter=x=>{if(x&&x.titre&&x.url)out.push(x)};
    // Recouvrement saisi : priorité de contrôle, jamais preuve d'un reste EBP.
    const fEnRetard=factures(cl).filter(f=>!f.regleLe&&enRetard(f,maintenant))
      .sort((a,b)=>ecartJours(b.echeance,maintenant)-ecartJours(a.echeance,maintenant));
    fEnRetard.slice(0,3).forEach(f=>ajouter({rang:0,age:ecartJours(f.echeance,maintenant),euros:0,
      categorie:'RÈGLEMENT À VÉRIFIER',titre:f.client.nom,
      description:'Facture '+(f.num||'sans numéro')+' notée échue depuis '+ecartJours(f.echeance,maintenant)+' j sur le téléphone.',
      justification:'Source : saisie locale. Vérifier le solde et le règlement dans EBP avant toute relance chiffrée.',
      url:'#/client/'+f.client.id,bouton:'Contrôler le règlement'}));

    // Actions validées du plan PC, uniquement si l'export a une date récente et n'est pas une démo.
    const fresh=pc&&pc.chiffre&&pc.chiffre.source==='import'&&dateValide(pc.arrete)
      &&ecartJours(pc.arrete,maintenant)>=0&&ecartJours(pc.arrete,maintenant)<=7;
    if(fresh&&Array.isArray(pc.actions))pc.actions.filter(a=>a.prio===1&&a.statut!=='fait'&&a.statut!=='bloque'
      &&(!a.jourPrevu||a.jourPrevu<=today)&&a.preuve&&a.source)
      .slice(0,3).forEach(a=>ajouter({rang:0.5,age:0,euros:0,categorie:'PRIORITÉ DU PC',
        titre:lim(a.t),description:lim(a.d)||'Action signalée par le PC.',
        justification:'Source : '+lim(a.source,70)+' · '+lim(a.preuve,180)+' · '+dateExport(pc),
        url:'#/pc',bouton:'Traiter cette action'}));

    dv.filter(d=>d.statut==='accepte'&&!d.commandeLe&&Array.isArray(d.lignes)&&d.lignes.length)
      .forEach(d=>{const c=map.get(d.clientId),bloque=compteBloque(c),total=totaux(d).ht;
        ajouter({rang:bloque?0.8:1,age:0,euros:total,categorie:bloque?'COMPTE BLOQUÉ':'VENTE À CONCRÉTISER',
          titre:d.clientNom,description:(bloque?'Compte bloqué : ne pas envoyer la commande sans vérification.':'Devis accepté '+numero(d)+' · '+montant(total)+' HT · commande non déclarée envoyée.'),
          justification:'Source : devis et statut enregistrés sur ce téléphone. Accepté ne signifie pas commandé.',
          url:bloque&&c?'#/client/'+c.id:'#/devis/'+d.id,
          bouton:bloque?'Vérifier le compte':'Préparer la commande'});});
    dv.filter(d=>d.statut==='envoye'&&Array.isArray(d.lignes)&&d.lignes.length).forEach(d=>{
      const age=relanceDue(d,maintenant);if(age==null)return;
      ajouter({rang:2,age,euros:totaux(d).ht,categorie:'DEVIS À RELANCER',titre:d.clientNom,
        description:numero(d)+' · '+montant(totaux(d).ht)+' HT · sans réponse depuis '+age+' j.',
        justification:'Source : devis envoyé sur ton téléphone. Seuil de relance : '+(S.relanceJours||3)+' j (réglable).',
        url:'#/devis/'+d.id,bouton:'Relancer le devis'});});

    const tour=prochaineTournee(cl,dv,{tournees:tours},maintenant);
    if(tour)ajouter({rang:3,age:0,euros:0,categorie:'PROCHAINE VISITE',titre:tour.c.nom,
      description:'Garage '+tour.rang+'/'+tour.total+' de ta tournée du jour.',
      justification:'Source : tournée que tu as préparée · '+(tour.pourquoi||[]).slice(0,2).join(' · '),
      url:'#/client/'+tour.c.id,bouton:'Préparer ma visite'});
    cl.forEach(c=>(Array.isArray(c.essais)?c.essais:[]).forEach(e=>{
      if(!e||e.statut!=='encours'||!dateValide(e.date))return;
      const age=ecartJours(e.date,maintenant);if(age<2)return;
      ajouter({rang:4,age,euros:0,categorie:'ESSAI PRODUIT À SUIVRE',titre:c.nom,
        description:'Essai de '+lim(e.produit||'consommable',70)+' enregistré depuis '+age+' j.',
        justification:'Source : essai enregistré sur le téléphone. J+2 / J+7 sont des seuils de suivi, pas des besoins prouvés.',
        url:'#/client/'+c.id,bouton:'Faire le point sur l’essai'});}));
    const v22=window.__commercialV22;
    if(v22&&pc&&v22.fiabilite(pc).ok)cl.forEach(c=>{
      if(compteBloque(c))return;
      v22.signauxClient(pc,c,cl).forEach(s=>ajouter({
        rang:5,age:0,euros:0,categorie:s.type==='reconquete'?'CLIENT À RECONQUÉRIR':'ACHATS EN BAISSE',
        titre:c.nom,description:lim(s.titre||'Vérifier les besoins en consommables du garage.'),
        justification:'Source : '+lim(s.source||'export EBP',70)+' · '+lim(s.preuve||'preuves sur la fiche client',200),
        url:'#/client/'+c.id,bouton:'Préparer le réassort'}));
    });
    cl.forEach(c=>{if(compteBloque(c))return;const e=echeance(c,maintenant);
      if(!e||!e.du)return;
      ajouter({rang:6,age:e.jours||0,euros:0,categorie:'VISITE À PRÉPARER',titre:c.nom,
        description:e.rappel?'Rappel prévu dans la fiche client.':e.jours==null?'Premier contact à préparer.':'Dernière visite il y a '+e.jours+' j.',
        justification:'Source : fréquence de visite définie dans la fiche. Aucune consommation ou rupture de stock déduite.',
        url:'#/client/'+c.id,bouton:'Préparer la visite'});
    });
    const suivi=window.__notesTerrainV29;
    if(suivi)cl.forEach(c=>suivi.notesDe(c).filter(suivi.estEchue).forEach(n=>{
      ajouter({rang:2.5,age:ecartJours(n.suiviLe,maintenant),euros:0,categorie:'SUIVI TERRAIN',
        titre:c.nom,description:'Suivi noté pour le '+dateFr(n.suiviLe+'T12:00:00')+'.',
        justification:'Source : échéance enregistrée dans tes notes terrain.',
        url:'#/notes-client/'+c.id,bouton:'Voir les suivis du garage'});
    }));
    out.sort((a,b)=>a.rang-b.rang||b.age-a.age||b.euros-a.euros||a.titre.localeCompare(b.titre,'fr'));
    return out;
  }

  let lectureDuJour=null;
  const estAccueil=()=>!location.hash||location.hash==='#/';
  const fermerLecture=()=>lectureDuJour?.suspendre();
  const actualiserJour=()=>{
    if(!estAccueil()||!lectureDuJour)return;
    if(lectureDuJour.jour!==jourLocal(new Date())){fermerLecture();void pageAccueil().catch(()=>{});}
    else void lectureDuJour.charger();
  };
  addEventListener('hashchange',()=>{if(!estAccueil())fermerLecture();});
  addEventListener('pagehide',fermerLecture);
  addEventListener('offline',fermerLecture);
  addEventListener('online',actualiserJour);
  addEventListener('pageshow',actualiserJour);
  document.addEventListener('visibilitychange',()=>document.hidden?fermerLecture():actualiserJour());

  async function lireJour(signal){
    try{
      const r=await fetch('/api/accueil/aujourdhui',{method:'GET',mode:'same-origin',credentials:'same-origin',cache:'no-store',
        redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.any([signal,AbortSignal.timeout(14000)])});
      if(!r.ok||!r.body||!/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type')||''))return null;
      const flux=r.body.getReader(), dec=new TextDecoder('utf-8',{fatal:true});
      let taille=0,txt='';
      for(;;){
        const {value,done}=await flux.read();if(done)break;
        taille+=value.length;if(taille>10000){flux.cancel().catch(()=>{});return null;}
        txt+=dec.decode(value,{stream:true});
      }
      const j=JSON.parse(txt+dec.decode());
      if(j?.source!=='Airtable'||!dateValide(j.date)||(j.actions!==null&&(!Array.isArray(j.actions)||j.actions.length>12)))return null;
      return j;
    }catch{return null;}
  }

  function ligneAction(a){
    return h('a',{class:'v23-jour-lien',href:a.url},
      h('strong',{},a.titre),h('small',{},a.description),h('small',{class:'v23-jour-source'},a.bouton));
  }

  function carteAujourdHui(actions,prochain,plan,jour,planCharlie){
    fermerLecture();
    lectureDuJour=null;
    const urgences=actions.filter(a=>a.rang<=.8);
    const relances=actions.filter(a=>a.rang>=1&&a.rang!==3);
    const nav=h('a',{class:'v23-jour-lien',href:'#/tournee'},'Voir ma tournée');
    const etape=h('div',{class:'v23-jour-suivant'});
    const echeances=h('div',{class:'v23-jour-a-distance'});
    const rappels=h('div',{class:'v23-jour-rappels'});
    const section=h('section',{class:'carte v23-aujourdhui','aria-labelledby':'acc-jour-titre'},
      h('h2',{id:'acc-jour-titre'},'Aujourd’hui'),
      h('div',{class:'v23-jour-groupe'},
        h('h3',{},'Urgences et échéances'),
        urgences[0]?ligneAction(urgences[0]):null,
        urgences.length>1?h('details',{},h('summary',{},'Autres priorités signalées'),urgences.slice(1).map(ligneAction)):null,
        echeances),
      h('div',{class:'v23-jour-groupe'},h('h3',{},'Relances et suivis'),
        relances[0]?ligneAction(relances[0]):null,
        relances.length>1?h('details',{},h('summary',{},'Autres rappels'),relances.slice(1).map(ligneAction)):null,
        rappels,
        !relances.length?p('Aucune relance datée dans les données locales.'):null),
      h('div',{class:'v23-jour-groupe'},h('h3',{},'Prochain garage'),etape,nav));
    const local=plan&&(plan.termine||(Array.isArray(plan.ids)&&plan.ids.length>0));
    const ordreCharlie=!local&&planCharlie?.jour===jour&&Boolean(planCharlie.plan?.valideLe)&&Array.isArray(planCharlie.plan.ordre)?planCharlie.plan.ordre:null;
    const terminesCharlie=[planCharlie?.faits,planCharlie?.retires].flatMap(x=>Array.isArray(x)?x:[]);
    const compteCharlie=ordreCharlie?.find(x=>x&&Number.isSafeInteger(x.garageId)&&x.garageId>0&&
      !terminesCharlie.some(id=>Number(id)===x.garageId)&&
      typeof x.nom==='string'&&x.nom.trim());
    if(prochain)etape.append(h('a',{class:'v23-jour-lien',href:'#/client/'+prochain.c.id},
      h('strong',{},prochain.c.nom),h('small',{},'Tournée du téléphone · arrêt '+(plan.ids.indexOf(prochain.c.id)+1)+' sur '+plan.ids.length)));
    else if(compteCharlie)etape.append(h('a',{class:'v23-jour-lien',href:'#/client/'+compteCharlie.garageId},
      h('strong',{},lim(compteCharlie.nom,160)),h('small',{},'Tournée CHARLIE validée sur ce téléphone')));
    else if(local||ordreCharlie)etape.append(p('Aucun garage restant dans ta tournée du téléphone.'));
    else etape.append(p('Pas de tournée enregistrée sur ce téléphone pour aujourd’hui.'));
    const enligne=Boolean(window.ODICOLOR_PWA?.terrainEnLigne&&window.CharliePrive);
    if(!enligne){if(!urgences.length)echeances.append(p('Aucune urgence signalée sur ce téléphone.'));return section;}
    let controle=null, fait=false;
    const actif=()=>section.isConnected&&estAccueil()&&!document.hidden&&navigator.onLine;
    function afficher(j){
      const relancesD=j?.actions?.filter(x=>x?.type==='Relance')||[];
      const note=items=>items.slice(0,12).flatMap(x=>{
        if(!x||typeof x.compte!=='string'||!x.compte.trim())return [];
        return [h('div',{class:'v23-jour-info'},h('strong',{},lim(x.compte,150)),
          h('small',{},[lim(x.type,48),lim(x.suite,220)].filter(Boolean).join(' · ')),
          h('small',{class:'v23-jour-source'},'Échéance Airtable du jour · état non vérifié ici'))];
      });
      const duJour=note(j?.actions?.filter(x=>x?.type!=='Relance')||[]);
      const lignes=duJour.slice(0,1);
      if(duJour.length>1)lignes.push(h('details',{},h('summary',{},'Autres échéances du jour'),duJour.slice(1)));
      if(!duJour.length&&!urgences.length)lignes.push(p(j?.actions?'Aucune urgence ou autre échéance du jour dans les sources consultées.':
          'Échéances Airtable non disponibles.'));
      echeances.replaceChildren(...lignes);
      rappels.replaceChildren(...note(relancesD));
      if(!local&&!ordreCharlie){
        const l=j?.laurent;
        const suit=l?.etat==='prevu'&&typeof l.garage==='string'&&l.garage.trim();
        nav.href=suit?'#/charlie':'#/tournee';
        nav.textContent=suit?'Ouvrir la feuille de Laurent':'Voir ma tournée';
        etape.replaceChildren(suit?h('div',{class:'v23-jour-info'},h('strong',{},lim(l.garage,160)),
          h('small',{},'Premier garage prévu par Laurent · passage non confirmé')):
          p(l?.etat==='absente'?'Aucune tournée Laurent enregistrée pour aujourd’hui.':l?.etat==='conflit'?'Feuilles de Laurent en conflit : ordre à vérifier.':'Planning Laurent non disponible.'));
      }
    }
    const prive=window.CharliePrive.panneau({h,actif,aujourdhui:()=>jour,effacerDialogue:()=>{fait=false;afficher(null);}});
    async function charger(){
      if(controle||fait||!actif())return;
      const c=controle=new AbortController();
      try{
        const j=await prive.lancer(lireJour,c.signal);
        if(c.signal.aborted||controle!==c||!actif())return;
        if(j?.date!==jour){afficher(null);return;}
        fait=true;afficher(j);
      }finally{if(controle===c)controle=null;}
    }
    lectureDuJour={jour,charger,suspendre(){controle?.abort();controle=null;prive.couper();}};
    afficher(null);
    return section;
  }

  function rechercheProduits(rapport){
    const input=h('input',{type:'search','aria-label':'Chercher dans le catalogue',
      placeholder:'Référence ou nom du produit…',autocomplete:'off',spellcheck:'false'});
    const sortie=h('div',{class:'v23-resultats','aria-live':'polite'});
    const dessiner=()=>{
      const q=input.value.trim();
      if(!q){sortie.replaceChildren();return;}
      const trouves=chercher(q,7);
      sortie.replaceChildren(...(trouves.length?trouves.map(a=>h('a',{href:'#/article/'+encodeURIComponent(a.code),class:'v23-produit'},
        h('span',{},h('strong',{},a.des),h('small',{class:'mut'},'Réf. '+a.code)),
        h('span',{class:'prix'},montant(a.pu)+' HT'))):
        [p('Aucun article trouvé pour « '+lim(q,45)+' » dans ton catalogue. Vérifier la référence ou importer les tarifs.')]));
    };
    input.addEventListener('input',dessiner);
    const categories=['Vernis','Mastic','Abrasif','Masquage','Apprêt'];
    const chips=h('div',{class:'v23-chips'},categories.map(c=>h('button',{class:'v23-chip',type:'button',
      onclick:()=>{input.value=c;dessiner();}},c)));
    dessiner();
    const date=rapport&&rapport.date&&Number.isFinite(Date.parse(rapport.date))
      ? 'Dernier import tarifs : '+dateFr(rapport.date)
      : 'Tarifs importés : date non disponible';
    return h('section',{class:'carte v23-produits'},
      h('div',{class:'v23-between'},h('strong',{},'Trouver un produit')),
      CAT.length?[input,chips,sortie,h('small',{class:'v23-source'},CAT.length+' références · '+date)]
        :[p('Catalogue vide : importe tes références et tarifs avant de chiffrer.'),lien('#/reglages','Ouvrir Réglages · Imports')]);
  }

  function raccourcis(dv,pc){
    const a=dv.filter(d=>d.statut==='accepte'&&!d.commandeLe).length;
    const r=dv.filter(d=>relanceDue(d,Date.now())!=null).length;
    const pcAge=pc&&dateValide(pc.arrete)?ecartJours(pc.arrete,Date.now()):Infinity;
    return h('section',{class:'carte v23-raccourcis'},
      h('strong',{},'Mon activité commerciale'),
      h('div',{class:'v23-grid'},
        h('a',{href:'#/devis/acceptes'},h('b',{},a),h('span',{},'Devis acceptés sans commande')),
        h('a',{href:'#/devis/relancer'},h('b',{},r),h('span',{},'Devis à relancer')),
        h('a',{href:'#/opportunites'},h('b',{},'↗'),h('span',{},'Clients à reconquérir'))),
      h('div',{class:'v23-liens'},lien('#/besoins','Suivi produits'),lien('#/travail','Mon travail')),
      h('small',{class:'v23-source'},pcAge>=0&&pcAge<=7?dateExport(pc):'Plan PC absent ou ancien : vérifier les données EBP avant décision.'));
  }

  pageAccueil=async function (){
    const [dv,cl,pc,tours,rapport,caStore,planCharlie]=await Promise.all([
      getAll('devis'),getAll('clients'),lirePC(),lireTournees(),get('meta','rapport_articles'),get('meta','caFacture'),get('meta','charlieTournee')]);
    const now=new Date(), JN=['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
    const actions=candidats(dv,cl,pc,tours);
    if(!estAccueil())return;
    const jour=jourLocal(now);
    montrer('Bonjour, '+(S.accueilNom||'Mr Omarjee'),
      carteObjectif(dv,pc,now,caStore,cl),
      carteAujourdHui(actions,prochaineTournee(cl,dv,{tournees:tours},now),tours?.[jour],jour,planCharlie),
      typeof lienCommandeMagasin==='function'&&lienCommandeMagasin()?h('div',{class:'actions'},lienCommandeMagasin()):null,
      rechercheProduits(rapport),
      raccourcis(dv,pc),
      h('div',{class:'fab noprint'},h('a',{class:'btn gros noir',href:'#/nouveau'},'+ Nouveau devis')),
      h('div',{style:'height:85px'}));
    void lectureDuJour?.charger();
    const sous=$('#sous');if(sous)sous.textContent=JN[now.getDay()]+' '+now.toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'})+' · Terrain';
  };

  // Le numéro du noyau d'origine n'est pas falsifié : l'extension annonce sa version propre.
  const precedentReglages=pageReglages;
  pageReglages=async function(){
    await precedentReglages();
    app.append(h('p',{class:'mut',style:'font-weight:700;text-align:center'},'Accueil commercial v23 · moteur existant conservé'));
  };
  window.__commercialAccueilV23={candidats};
})();
