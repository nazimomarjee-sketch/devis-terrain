'use strict';
/* Tournée vente : carte indicative et estimations locales, Waze uniquement au toucher du lien.
 * Les fiches, réglages et résultats ne sont pas transmis à un fournisseur d’itinéraires. */
(() => {
  const P = window.TourneePlanif, CLE = 'tourneeCarte';
  if (!P || !window.ODICOLOR_CHARLIE || typeof window.ODICOLOR_CHARLIE.donnees !== 'function') return;
  const lireMeta = async (k, defaut) => { try { const v = await get('meta', k); return v == null ? defaut : v; } catch (e) { return defaut; } };
  const ecrireMeta = (k, v) => put('meta', v, k);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}, ...enf) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); enf.forEach((c) => e.append(c)); return e; };
  const COULEUR = { a_faire: '#0b5cad', fait: '#1a7f37', absent: '#b35900', reporte: '#6b4fa3' };
  const LIBELLE = { a_faire: 'À faire', fait: 'Fait', absent: 'Absent', reporte: 'Reporté' };

  const TYPE = { visite: 'Visite commerciale', livraison: 'Livraison', relance: 'Relance', prospection: 'Prospection' };
  const norme = (v) => ODICOLOR_CARTE.norm(v);
  const localiser = (texte, clients) => {
    const texteNet = String(texte || '').trim().slice(0, 180);
    const gps = /^(-?[0-9]{1,2}(?:\.[0-9]+)?)\s*,\s*(-?[0-9]{1,3}(?:\.[0-9]+)?)$/.exec(texteNet);
    if (gps) {
      const pos = { lat: Number(gps[1]), lng: Number(gps[2]) };
      return P.posOk(pos) ? { nom: texteNet, pos, qualite: 'coordonnées saisies' } : null;
    }
    const matches = clients.filter(c => c.adresse && norme(c.adresse) === norme(texteNet) && P.posOk(c.pos) && c.precision === 'gps');
    if (matches.length === 1) return { nom: texteNet, pos: matches[0].pos, qualite: 'fiche locale géolocalisée' };
    const centres = ODICOLOR_COMMUNES_CENTRES.filter(r => norme(r[1]) === norme(texteNet) || r[4].split(' ').includes(texteNet));
    return centres.length === 1 ? { nom: centres[0][1], pos: { lat: centres[0][2], lng: centres[0][3] }, qualite: 'centre de commune, approximatif' } : null;
  };
  const heure = (v) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? Number(v.slice(0,2)) * 3600 + Number(v.slice(3)) * 60 : null;
  const vers = (c, mod = {}) => P.arret({ id: c.id, nom: c.nom, pos: c.pos, duree: c.duree,
    creneaux: c.creneaux, adresse: c.adresse, action: c.action, precision:c.precision,
    rdv: c.rdv && c.creneaux && c.creneaux[0] ? { debutS: c.creneaux[0][0] } : null, laurent: c.laurent, priorite: c.score, ...mod });
  function construire(d, sauve) {
    const par = new Map(d.candidats.map((c) => [String(c.id), c]));
    const ordre = sauve && Array.isArray(sauve.ordre) ? sauve.ordre.filter((id) => par.has(id)) : d.ordre.filter((id) => par.has(id));
    const statuts = sauve?.statuts || {};
    const arrets = ordre.map((id) => vers(par.get(id), { ...(sauve?.missions?.[id] || {}),
      statut: P.STATUTS.includes(statuts[id]) ? statuts[id] : d.faits.includes(id) ? 'fait' : d.retires.includes(id) ? 'absent' : 'a_faire' }));
    // En cas de doublon ancien, garder en priorité une visite déjà renseignée.
    const { uniques, doublons } = P.dedoublonner(arrets);
    const dep = d.depart && P.posOk(d.depart) ? { nom: 'Départ CHARLIE', pos: d.depart } : { ...P.DEFAUTS.retour, qualite: 'centre de commune, approximatif' };
    return { depart: P.posOk(sauve?.depart?.pos) ? sauve.depart : dep,
      retour: P.posOk(sauve?.retour?.pos) ? sauve.retour : P.DEFAUTS.retour,
      debutS: sauve?.debutS ?? d.plage?.[0] ?? P.DEFAUTS.debutS, finJourneeS: sauve?.finJourneeS ?? d.plage?.[1] ?? P.DEFAUTS.finJourneeS, pause: sauve?.pause === undefined ? (Array.isArray(d.pauses) ? (d.pauses[0] || null) : P.DEFAUTS.pause) : sauve.pause,
      pauseFaite: !!sauve?.pauseFaite, arrets: uniques, doublons };
  }
  const resume = (jour, plan) => ({ jour, ordre: plan.arrets.map((a) => a.id), statuts: Object.fromEntries(plan.arrets.map((a) => [a.id, a.statut])),
    // La reprise GPS est ponctuelle : n'enregistre pas la localisation instantanée.
    depart: plan.depart.nom === 'Position actuelle' ? null : plan.depart, retour: plan.retour, debutS: plan.debutS, finJourneeS:plan.finJourneeS, pause: plan.pause, pauseFaite: plan.pauseFaite,
    missions: Object.fromEntries(plan.arrets.map(a => [a.id, { duree: a.duree, action: a.action, mission: a.mission, rdv:a.rdv, creneaux:a.creneaux, note:a.note, prochaineAction:a.prochaineAction }])) });

  function carte(plan, ev, geometrie) {
    const pts = [plan.depart.pos, plan.retour ? plan.retour.pos : P.DEFAUTS.retour.pos].concat(plan.arrets.filter((a) => a.pos).map((a) => a.pos), (geometrie || []).map((c) => ({ lat: c[0], lng: c[1] })));
    const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length, k = Math.cos(lat0 * Math.PI / 180);
    const X = pts.map((p) => p.lng * k), Y = pts.map((p) => -p.lat), minX = Math.min(...X), maxX = Math.max(...X), minY = Math.min(...Y), maxY = Math.max(...Y);
    const W = 340, H = 260, m = 26, e = Math.max(maxX - minX, maxY - minY, 1e-4), s = (Math.min(W, H) - 2 * m) / e;
    const pr = (p) => [m + (p.lng * k - minX) * s + (W - 2 * m - (maxX - minX) * s) / 2, m + (-p.lat - minY) * s + (H - 2 * m - (maxY - minY) * s) / 2];
    const racine = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'tc-carte', role: 'img', 'aria-label': 'Tournée : arrêts numérotés, ' + (geometrie ? 'tracé routier' : 'tracé à vol d’oiseau') });
    racine.append(svg('rect', { width: W, height: H, fill: 'var(--tc-fond,#eef3f8)', rx: 10 }));
    // Quelques centres officiels des communes donnent des repères sans tuiles externes.
    const communes = ODICOLOR_COMMUNES_CENTRES.map(r => [r[1], ...pr({lat:r[2],lng:r[3]})])
      .filter(([,x,y])=>x>12 && x<W-52 && y>18 && y<H-12)
      .sort((a,b)=>Math.hypot(a[1]-W/2,a[2]-H/2)-Math.hypot(b[1]-W/2,b[2]-H/2));
    const places=[];
    for (const [nom,x,y] of communes) {
      if (places.length>=9 || places.some(([bx,by])=>Math.abs(x-bx)<70 && Math.abs(y-by)<23)) continue;
      places.push([x,y]);
      const t=svg('text',{x,y,fill:'#a6bad1',opacity:.68,'font-size':9,'aria-hidden':'true'},nom.length>24?nom.slice(0,23)+'…':nom);
      racine.append(t);
    }
    const route = (geometrie || [plan.depart.pos].concat(ev.etapes.filter((x) => x.type === 'visite').map((x) => x.pos), [(plan.retour || P.DEFAUTS.retour).pos]).map((p) => ({ lat: p.lat, lng: p.lng }))).map((p) => pr(Array.isArray(p) ? { lat: p[0], lng: p[1] } : p));
    racine.append(svg('polyline', Object.assign({ points: route.map((p) => p.map((v) => Math.round(v * 10) / 10).join(',')).join(' '), fill: 'none', stroke: '#50aaff', 'stroke-width': 2.5, opacity: 0.85, class: geometrie ? 'tc-route-reelle' : 'tc-route-schema' }, geometrie ? {} : { 'stroke-dasharray': '6 4' })));
    const [bx, by] = pr(plan.depart.pos); racine.append(svg('rect', { x: bx - 6, y: by - 6, width: 12, height: 12, fill: '#b8c5d6' }));
    const [rx, ry] = pr((plan.retour || P.DEFAUTS.retour).pos); racine.append(svg('path', { d: 'M' + rx + ' ' + (ry - 9) + ' l8 14 h-16 z', fill: '#b8c5d6' }));
    plan.arrets.filter((a) => a.pos && a.statut !== 'a_faire').forEach((a) => { const [x, y] = pr(a.pos); racine.append(svg('circle', { cx: x, cy: y, r: 7, fill: COULEUR[a.statut], opacity: 0.55 })); });
    ev.etapes.filter((x) => x.type === 'visite').forEach((x) => {
      const [cx, cy] = pr(x.pos), g = svg('g', { class: 'tc-pt', tabindex: 0, role: 'button', 'aria-label': 'Arrêt ' + x.rang + ' : ' + x.nom, 'data-id': x.garageId });
      g.append(svg('circle', { cx, cy, r: 13, fill: x.flags.some((f) => f === 'FERME' || f === 'RDV_MANQUE') ? '#c62828' : COULEUR.a_faire, stroke: '#fff', 'stroke-width': 2 }),
        svg('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', fill: '#fff', 'font-size': 14, 'font-weight': 700 }, String(x.rang)));
      racine.append(g);
    });
    return racine;
  }

  async function ouvrir() {
    const hashOuvert = location.hash;
    const [charlie, locaux, historique, sauvegardes] = await Promise.all([window.ODICOLOR_CHARLIE.donnees(), getAll('clients'), lireTournees(), lireMeta(CLE, null)]);
    ODICOLOR_CARTE.charger(ODICOLOR_COMMUNES_CENTRES);
    const auj = jourLocal(new Date());
    const dateDemandee = location.hash.split('/')[2];
    const jour = /^\d{4}-\d{2}-\d{2}$/.test(dateDemandee || '') ? dateDemandee : auj;
    const cands = new Map(locaux.map(c => {
      const m = ODICOLOR_CARTE.placer(c);
      return [String(c.id), { id:c.id, nom:c.nom, adresse:cibleWaze(c)?.adresse || c.adresse, pos:m.precision ? m : null, precision:m.precision, action:c.etape, waze:cibleWaze(c)?.url }];
    }));
    if (charlie?.jour === jour) charlie.candidats.forEach(c => cands.set(String(c.id), { ...cands.get(String(c.id)), ...c }));
    const hist = historique[jour];
    const d = { ...(charlie?.jour === jour ? charlie : { ordre: (hist?.ids || []).map(String), faits: Object.keys(hist?.res || {}).filter(id=>hist.res[id]==='vu'), retires:Object.keys(hist?.res || {}).filter(id=>hist.res[id]==='absent') }),
      jour, candidats: [...cands.values()] };
    const sauve = sauvegardes?.parJour?.[jour] || (sauvegardes?.jour === jour ? sauvegardes : null);
    let plan = construire(d, sauve), economie = null;
    let confirme = !!sauve?.confirme && plan.arrets.length > 0 && plan.arrets.length === sauve.ordre.length, occupe = false, requete = '';
    let journal = sauve?.journal || {};
    let ordreInitial = sauve?.ordreInitial || [...new Set(d.ordre)];
    const fmtDate = t => new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'}).format(new Date(t));
    const passage = (a,type) => {
      if (jour !== auj || !locaux.some(c=>String(c.id)===a.id)) throw new Error('Ouvre la tournée du jour et une fiche locale identifiée.');
      journal = P.enregistrerPassage(journal,a.id,type);
      if (type==='livre') plan=P.marquer(plan,a.id,'fait');
      economie=null;
    };
    const garder = async () => {
      const ancien = await lireMeta(CLE, null);
      const parJour = { ...(ancien?.parJour || (ancien?.jour ? { [ancien.jour]:ancien } : {})), [jour]: { ...resume(jour, plan), confirme, journal, ordreInitial } };
      const recent = Object.keys(parJour).sort().slice(-60);
      await ecrireMeta(CLE, { parJour: Object.fromEntries(recent.map(j => [j,parJour[j]])) });
    };
    const act = (f) => async () => {
      if (occupe) return;
      occupe = true;
      const scroll = window.scrollY;
      try { const r = await f(); if (r !== false) await garder(); } catch (e) { toast(e.message, true); }
      finally { occupe = false; }
      if (location.hash === hashOuvert) { dessiner(); window.scrollTo(0, scroll); }
    };

    function dessiner() {
      const ev = P.evaluer(plan);
      if (!ev.ok) { montrer('Carte de la tournée', h('div', { class: 'carte erreur', role: 'alert' }, ev.erreur)); return; }
      const bilan = P.bilanPassages(journal,ordreInitial);
      const boutonsPassage = a => {
        if (jour !== auj || !locaux.some(c=>String(c.id)===a.id)) return [];
        const j=journal[a.id] || {};
        return [
          h('button',{class:'btn sec',type:'button',disabled:!!j.arrive,onclick:act(()=>passage(a,'arrive'))},j.arrive?'Arrivée notée':'Arrivé'),
          h('button',{class:'btn sec',type:'button',disabled:!!j.livre,onclick:act(()=>passage(a,'livre'))},j.livre?'Livraison notée':'Livré')
        ];
      };
      const T = ev.totaux, suivant = plan.arrets.find(a => a.statut === 'a_faire');
      const cible = suivant && d.candidats.find(c => String(c.id) === suivant.id);
      const lienW = cible && (cible.waze || (cible.precision !== 'commune' && P.lienNavigation(suivant.pos, 'waze')));
      const lignes = plan.arrets.map((a, i) => {
        const notes = h('textarea',{'aria-label':'Notes de tournée',maxlength:480,rows:2},a.note);
        const suite = h('input',{'aria-label':'Prochaine action',maxlength:150,value:a.prochaineAction});
        const enregistrerNotes = act(() => {
          plan = {...plan, arrets:plan.arrets.map(x=>x.id===a.id ? {...x,note:notes.value.trim().slice(0,480),prochaineAction:suite.value.trim().slice(0,150)} : x)};
        });
        const mission = h('select', {'aria-label':'Type de mission'}, Object.entries(TYPE).map(([v,n]) => h('option',{value:v,selected:v===a.mission},n)));
        const action = h('input', {'aria-label':'Objectif commercial', maxlength:150, value:a.action, placeholder:'Ex. livrer le carton, présenter un produit'});
        const duree = h('input',{type:'number',min:1,max:180,value:Math.round(a.duree/60),'aria-label':'Durée de l’arrêt (minutes)'});
        const rdv = h('input',{type:'time',value: a.rdv ? P.fmt(a.rdv.debutS) : '', 'aria-label':'Heure du rendez-vous'});
        const ouvertures = h('input',{maxlength:45,value:a.creneaux.map(c=>c.map(P.fmt).join('-')).join(', '),'aria-label':'Horaires d’ouverture',placeholder:'09:00-12:00, 14:00-18:00'});
        const ajuster = act(() => {
          const min = duree.valueAsNumber;
          if (!Number.isInteger(min) || min < 1 || min > 180) throw new Error('Choisis une durée de 1 à 180 min.');
          const creneaux = ouvertures.value.trim() ? ouvertures.value.split(',').map(s=>s.trim().split('-').map(t=>heure(t.trim()))) : [];
          if (creneaux.length>3 || creneaux.some(c=>c.length!==2 || c[0]==null || c[1]==null || c[0]>=c[1])) throw new Error('Horaires invalides. Exemple : 09:00-12:00, 14:00-18:00.');
          const rendezVous = heure(rdv.value);
          plan = { ...plan, arrets:plan.arrets.map(x => x.id === a.id ? {...x, duree:min*60, dureeSource:'saisie', action:action.value.trim().slice(0,150), mission:mission.value,
            rdv:rendezVous==null?null:{debutS:rendezVous},creneaux} : x) };
          confirme = false; economie = null;
        });
        const et = ev.etapes.find((x) => x.type === 'visite' && x.garageId === a.id), alertes = ev.alertes.filter((x) => x.garageId === a.id);
        return h('li', { class: 'tc-ligne tc-' + a.statut, 'data-id': a.id },
          h('div', { class: 'tc-tete' }, h('b', { class: 'tc-num', style: 'background:' + COULEUR[a.statut] }, et ? String(et.rang) : '–'), h('span', { class: 'tc-nom' }, a.nom, a.rdv ? ' · RDV ' + P.fmt(a.rdv.debutS) : ''), h('em', {}, LIBELLE[a.statut])),
          h('div', { class: 'tc-info' }, et ? 'Arrivée ' + et.arrivee + ' · visite ' + et.debut + '–' + et.fin + ' · ' + et.trajetKm + ' km · ' + et.trajetMin + ' min de route' : (a.pos ? 'Hors calcul (' + LIBELLE[a.statut].toLowerCase() + ')' : 'Adresse non localisée'), (d.candidats.find(c=>String(c.id)===a.id)?.precision==='commune' ? ' · position commune, approximative' : '') + ' · durée ' + Math.round(a.duree / 60) + ' min' + (a.dureeSource.startsWith('HYP') ? ' (hypothèse)' : '')),
          h('div', { class:'tc-commercial' }, TYPE[a.mission] + ' · ' + (a.action || 'Objectif à préciser')),
          h('details', {class:'tc-details'}, h('summary',{},'Affiner cet arrêt'),
            h('div', {class:'tc-controls'}, h('label',{},'Type',mission),h('label',{},'Objectif',action),h('label',{},'Durée (min)',duree),h('label',{},'Rendez-vous (facultatif)',rdv),h('label',{},'Horaires (facultatif)',ouvertures),h('button',{class:'btn sec',type:'button',onclick:ajuster},'Enregistrer l’arrêt'))),
          journal[a.id]?.arrive || journal[a.id]?.livre ? h('small',{},[
            journal[a.id].arrive && 'Arrivé '+fmtDate(journal[a.id].arrive), journal[a.id].livre && 'Livré '+fmtDate(journal[a.id].livre)].filter(Boolean).join(' · ')) : null,
          h('details',{class:'tc-details'},h('summary',{},'Notes et prochaine action'),
            h('div',{class:'tc-controls'},h('label',{},'Notes',notes),h('label',{},'Prochaine action',suite),
            h('button',{class:'btn sec',type:'button',onclick:enregistrerNotes},'Enregistrer les notes'))),
          a.note ? h('div', {class:'tc-info'}, a.note) : null,
          a.prochaineAction ? h('div', {class:'tc-info'}, 'Suite : '+a.prochaineAction) : null,
          alertes.length ? h('div', { class: 'tc-alerte', role: 'alert' }, alertes.map((x) => x.texte).join(' ')) : null,
          h('div', { class: 'tc-boutons' },
            ...boutonsPassage(a),
            a.statut === 'a_faire' && locaux.some(c=>String(c.id)===a.id) ? h('a',{class:'btn sec',href:'#/visite/'+encodeURIComponent(a.id)},'Ouvrir la visite') : null,
            h('button', { type: 'button', class: 'btn sec', 'aria-label': 'Monter ' + a.nom, disabled: i === 0, onclick: act(() => { plan = P.deplacer(plan, a.id, i - 1); economie = null; confirme = false; }) }, '↑'),
            h('button', { type: 'button', class: 'btn sec', 'aria-label': 'Descendre ' + a.nom, disabled: i === plan.arrets.length - 1, onclick: act(() => { plan = P.deplacer(plan, a.id, i + 1); economie = null; confirme = false; }) }, '↓'),
            h('button', { type: 'button', class: 'btn', onclick: act(() => { plan = P.marquer(plan, a.id, 'fait'); }) }, '✅ Visité'),
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'absent'); }) }, '🚪 Absent'),
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'reporte'); }) }, '⏭ Reporté'),
            a.statut !== 'a_faire' ? h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'a_faire'); }) }, '↺ Remettre') : null,
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { if (journal[a.id]?.arrive || journal[a.id]?.livre) { toast('Passage déjà noté : conserver sa trace.', true); return false; } if (!confirm('Retirer ' + a.nom + ' de la tournée du jour ? (le client n’est pas supprimé)')) return false; plan = P.retirer(plan, a.id); economie = null; confirme = false; }) }, '✖ Retirer')));
      });
      const hors = d.candidats.filter((c) => !plan.arrets.some((a) => a.id === String(c.id)));
      const filtre = h('input',{type:'search', value:requete,'aria-label':'Rechercher un client',placeholder:'Rechercher un client…'});

      const choix = h('select', { 'aria-label': 'Ajouter un client à la tournée' });
      const filtrer = () => {
        requete = filtre.value;
        choix.replaceChildren(h('option', { value: '' }, '➕ Ajouter un client…'),
          ...hors.filter(c => norme(c.nom).includes(norme(requete))).slice(0,100).map(c => h('option',{value:String(c.id)},c.nom)));
      };
      filtre.oninput = filtrer; filtrer();
      choix.onchange = act(() => {
        if (!choix.value) return false;
        const c = d.candidats.find(x => String(x.id) === choix.value);
        if (!c) return false;
        plan = P.ajouter(plan, vers(c)); economie = null; confirme = false; requete = '';
      });
      const depTexte = h('input',{value:plan.depart.nom, maxlength:180,'aria-label':'Départ',placeholder:'Commune, code postal, adresse de fiche ou lat,lng'});
      const retTexte = h('input',{value:plan.retour.nom, maxlength:180,'aria-label':'Retour',placeholder:'Commune, code postal, adresse de fiche ou lat,lng'});
      const departHeure = h('input',{type:'time',value:P.fmt(plan.debutS),'aria-label':'Heure de départ'});
      const limiteRetour = h('input',{type:'time',value:P.fmt(plan.finJourneeS),'aria-label':'Heure limite du retour'});
      const pauseHeure = h('input',{type:'time',value:P.fmt(plan.pause?.creneau?.[0] ?? 12*3600),'aria-label':'Début de pause'});
      const pauseMin = h('input',{type:'number',min:0,max:120,value:(plan.pause?.duree || 0)/60,'aria-label':'Durée de pause'});
      const jourChamp = h('input',{type:'date',value:jour,'aria-label':'Date de la tournée'});
      jourChamp.onchange = () => { if (/^\d{4}-\d{2}-\d{2}$/.test(jourChamp.value)) location.hash = '#/tournee-carte/' + jourChamp.value; };
      const regler = act(() => {
        const depart = depTexte.value === plan.depart.nom ? plan.depart : localiser(depTexte.value,d.candidats);
        const retour = retTexte.value === plan.retour.nom ? plan.retour : localiser(retTexte.value,d.candidats);
        const debutS = heure(departHeure.value), finJourneeS=heure(limiteRetour.value), dp = heure(pauseHeure.value), minutes = pauseMin.valueAsNumber;
        if (!depart || !retour) throw new Error('Point introuvable localement. Essaie une commune, un code postal unique ou des coordonnées lat,lng.');
        if (debutS == null || finJourneeS == null || debutS >= finJourneeS || (minutes > 0 && dp != null && (dp < debutS || dp+minutes*60>finJourneeS)) || !Number.isInteger(minutes) || minutes < 0 || minutes > 120 || (minutes > 0 && dp == null)) throw new Error('Contrôle les horaires et la durée de pause.');
        plan = {...plan, depart, retour, debutS, finJourneeS, pause:minutes ? {creneau:[dp, Math.min(86400,dp+2*3600)],duree:minutes*60} : null,pauseFaite:false};
        economie = null; confirme = false;
      });
      const choixReglages = h('details',{class:'carte tc-details'},h('summary',{},'Affiner départ, retour et pause'),
        h('div',{class:'tc-controls'},h('label',{},'Départ',depTexte),h('label',{},'Heure de départ',departHeure),h('label',{},'Retour',retTexte),h('label',{},'Heure limite du retour',limiteRetour),
          h('label',{},'Début de pause',pauseHeure),h('label',{},'Pause (min, 0 sans pause)',pauseMin),
          h('small',{},'Saisie locale. Une commune donne son centre ; une adresse exacte doit correspondre à une fiche géolocalisée.'),
          h('button',{class:'btn sec',type:'button',onclick:regler},'Enregistrer les horaires')));
      const optim = act(() => { const r = P.economies(plan, {}, plan.arrets.map((a) => a.id)); if (!r.ok) throw new Error(r.erreur); economie = r; return false; });
      const appliquer = act(() => { plan = economie.plan; economie = null; confirme = false; toast('Ordre optimisé appliqué. Rien n’est envoyé à personne.'); });
      const gps = act(() => new Promise((ok) => {
        if (jour !== auj) { toast('Le GPS de reprise est réservé à la tournée du jour.', true); ok(false); return; }
        if (!navigator.geolocation) { toast('Localisation indisponible sur cet appareil.', true); ok(false); return; }
        navigator.geolocation.getCurrentPosition((p) => {
          try {
            const n = new Date();
            if (location.hash !== hashOuvert) { ok(false); return; }
            plan = P.recalculerDepuis(plan, {lat:p.coords.latitude,lng:p.coords.longitude}, n.getHours()*3600+n.getMinutes()*60);
            economie = null; confirme = false;
            toast('Tournée recalculée depuis ta position. À valider.'); ok(true);
          } catch(e) { toast(e.message,true); ok(false); }
        }, () => { toast('Position GPS refusée ou indisponible : rien n’a été recalculé.', true); ok(false); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      }));
      const ex = economie;
      montrer('Ma tournée',
        h('div',{class:'tc-date'},h('label',{},'Jour de tournée : '+jour.split('-').reverse().join('/'),jourChamp), h('span',{class:'tag '+(confirme?'ok':'warn')},confirme?'Confirmée sur ce téléphone':'Brouillon')),
        h('div', { class: 'carte tc-bilan' }, h('b', {}, T.visites + ' arrêt(s) calculé(s) · ' + T.km + ' km'),
          h('div', {}, 'Départ ' + P.fmt(plan.debutS) + ' · ' + plan.depart.nom + (plan.depart.qualite ? ' ('+plan.depart.qualite+')' : '')),
          h('div', {}, T.pauseMin ? 'Pause comprise : '+T.pauseMin+' min' : T.pauseImpossible ? 'Pause non placée : créneau dépassé' :
            plan.pause && !plan.pauseFaite ? 'Pause non comprise : retour avant le créneau ou aucun arrêt calculé' : 'Pas de pause à planifier'),
          h('div', {}, 'Conduite ' + T.conduiteMin + ' min · chez les clients ' + T.clientMin + ' min' + (T.attenteMin ? ' · attente ' + T.attenteMin + ' min' : '')),
          h('div', { class: 'tc-retour' }, 'Retour estimé à ' + (T.retourNom || 'la base') + ' : ' + (T.retour || '—')),
          h('small', {}, ev.source)),
        carte(plan, ev), h('small', { class: 'tc-legende' }, 'Aperçu schématique hors ligne. Navigation et circulation dans Waze.'),
        suivant ? h('section',{class:'carte tc-prochain'},h('strong',{},'Prochain arrêt · '+suivant.nom),
          h('p',{},TYPE[suivant.mission]+' · '+(suivant.action || 'Objectif à préciser')),
          h('div',{class:'tc-boutons'},
            lienW ? h('a',{class:'btn',href:lienW,target:'_blank',rel:'noopener noreferrer'},'Naviguer avec Waze') : h('small',{},'Adresse à vérifier avant Waze.'),
            ...boutonsPassage(suivant))) : null,
        plan.doublons.length ? h('p',{class:'tc-alerte',role:'status'},'Doublon(s) fusionné(s) pour le calcul seulement : ' + plan.doublons.map(a => a.nom).join(', ')) : null,
        !plan.arrets.length ? h('p',{class:'mut'},'Aucun arrêt pour ce jour. Ajoute un client ci-dessous ou prépare une tournée dans CHARLIE.') : null,
        choixReglages,
        h('div', { class: 'tc-actions' },
          h('button', { type:'button', class:'btn gros', disabled:confirme || !T.visites || !!economie || ev.violations > 0, onclick:act(() => { if (!ordreInitial.length) ordreInitial=plan.arrets.map(a=>a.id); confirme = true; toast('Tournée confirmée sur ce téléphone.'); }) }, 'Confirmer la tournée'),
          h('button', { type: 'button', class: 'btn sec', disabled:T.visites < 2, onclick: optim }, '⚡ Optimiser l’ordre'),
          jour === auj ? h('button', { type: 'button', class: 'btn sec', disabled:!T.visites, onclick: gps }, '📍 Recalculer depuis ma position') : null, filtre, choix),
        ev.violations > 0 ? h('div',{class:'tc-alerte',role:'alert'},ev.alertes.filter(a=>a.code!=='ROUTAGE_PARTIEL').map(a=>h('p',{},a.texte))) : null,
        ex ? h('div', { class: 'carte tc-eco', role: 'status' }, h('b', {}, ex.kmEconomises > 0 || ex.minutesEconomisees > 0 ? 'Gain estimé : ' + ex.kmEconomises + ' km et ' + ex.minutesEconomisees + ' min' + (ex.retourGagneMin ? ' (retour ' + ex.retourGagneMin + ' min plus tôt)' : '') : 'L’ordre actuel est déjà le meilleur trouvé.'),
          h('div', {}, 'Avant ' + ex.avant.km + ' km, après ' + ex.apres.km + ' km · alertes ' + ex.alertesAvant + ' → ' + ex.alertesApres), h('small', {}, ex.note),
          h('div', { class: 'tc-boutons' }, h('button', { type: 'button', class: 'btn gros', onclick: appliquer }, 'Appliquer cet ordre'), h('button', { type: 'button', class: 'btn gros sec', onclick: () => { economie = null; dessiner(); } }, 'Garder le mien'))) : null,
        h('ol', { class: 'tc-liste' }, ...lignes),
        h('details',{class:'carte tc-details'},h('summary',{},'Passages effectués : '+bilan.passages+' · Livraisons : '+bilan.livraisons),
          h('p',{},'Circuit prévu : '+ordreInitial.length+' · '+bilan.horsTournee+' hors plan · '+plan.arrets.filter(a=>a.statut==='absent'||a.statut==='reporte').length+' absent(s)/reporté(s)'),
          h('p',{},bilan.respecte===null?'Ordre non comparable : moins de deux passages prévus horodatés.':bilan.respecte?'Ordre des passages prévus respecté.':'Ordre réel différent du plan initial.'),
          h('ol',{},bilan.lignes.map((x,i)=>h('li',{},(i+1)+'. '+(d.candidats.find(c=>String(c.id)===x.id)?.nom || 'Fiche indisponible')+' · '+fmtDate(x.premier)+(x.prevu===null?' · hors plan':' · rang initial '+x.prevu)))),
          h('small',{},'Le bilan compte chaque arrêt une seule fois. Une livraison ne vaut ni commande ni facture.')),
        h('a', { class: 'btn sec', href: '#/tournee' }, '← Retour à Tournée'));
      document.querySelectorAll('.tc-pt').forEach(g => {
        g.onclick = () => [...document.querySelectorAll('.tc-ligne')].find(l => l.dataset.id === g.dataset.id)?.scrollIntoView({ block: 'center' });
        g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.onclick(); } };
      });
    }
    if (location.hash === hashOuvert) dessiner();
  }
  async function historique(clientId) {
    if (!Number.isSafeInteger(clientId) || clientId < 1) return [];
    const sauve=await lireMeta(CLE,null);
    return Object.entries(sauve?.parJour || {}).flatMap(([jour,v])=>{
      const ligne=P.bilanPassages(v?.journal,[]).lignes.find(x=>x.id===String(clientId));
      if (!ligne) return [];
      return [{jour,arrive:ligne.arrive,livre:ligne.livre}];
    }).sort((a,b)=>b.jour.localeCompare(a.jour));
  }
  window.ODICOLOR_TOURNEE_CARTE = { ouvrir, historique };
})();
