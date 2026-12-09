'use strict';
/* ODICOLOR V51 — « Carte et ordre de la tournée » (Samsung). Lit la tournée CHARLIE du jour (lecture seule),
 * permet de réordonner, ajouter, retirer, marquer fait / absent / reporté, recalculer depuis le GPS, voir les km et
 * minutes économisés, et ouvrir Waze sur l'arrêt suivant. Aucune requête réseau : carte SVG locale, tracé à vol
 * d'oiseau (étiqueté), trajets ESTIMÉS. Routage réel et trafic : branchables plus tard (opt.trajet), non activés
 * sans autorisation (coordonnées des clients transmises à un tiers). La tournée CHARLIE n'est jamais modifiée. */
(() => {
  const P = window.TourneePlanif, R = window.TourneeRoutage, CLE = 'tourneeCarte';
  if (!P || !window.ODICOLOR_CHARLIE || typeof window.ODICOLOR_CHARLIE.donnees !== 'function') return;
  const lireMeta = async (k, defaut) => { try { const v = await get('meta', k); return v == null ? defaut : v; } catch (e) { return defaut; } };
  const ecrireMeta = (k, v) => put('meta', v, k);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}, ...enf) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); enf.forEach((c) => e.append(c)); return e; };
  const COULEUR = { a_faire: '#0b5cad', fait: '#1a7f37', absent: '#b35900', reporte: '#6b4fa3' };
  const LIBELLE = { a_faire: 'À faire', fait: 'Fait', absent: 'Absent', reporte: 'Reporté' };

  function construire(d, sauve) {
    const par = new Map(d.candidats.map((c) => [String(c.id), c]));
    const vers = (c, statut) => P.arret({ id: c.id, nom: c.nom, pos: c.pos, duree: c.duree, creneaux: c.creneaux,
      rdv: c.rdv && c.creneaux && c.creneaux[0] ? { debutS: c.creneaux[0][0] } : null, laurent: c.laurent, priorite: c.score, statut });
    const ordre = sauve && sauve.jour === d.jour && Array.isArray(sauve.ordre) ? sauve.ordre.filter((id) => par.has(id)) : d.ordre.filter((id) => par.has(id));
    const statuts = sauve && sauve.jour === d.jour ? sauve.statuts || {} : {};
    const arrets = ordre.map((id) => vers(par.get(id), P.STATUTS.includes(statuts[id]) ? statuts[id] : d.faits.includes(id) ? 'fait' : d.retires.includes(id) ? 'absent' : 'a_faire'));
    const dep = d.depart && P.posOk(d.depart) ? d.depart : P.DEFAUTS.retour.pos;
    return { depart: { nom: 'Départ', pos: { lat: dep.lat, lng: dep.lng } }, debutS: Math.max(P.DEFAUTS.debutS, 0), pause: P.DEFAUTS.pause, arrets, _candidats: par };
  }
  const resume = (jour, plan) => ({ jour, ordre: plan.arrets.map((a) => a.id), statuts: Object.fromEntries(plan.arrets.map((a) => [a.id, a.statut])) });

  function carte(plan, ev, geometrie) {
    const pts = [plan.depart.pos, plan.retour ? plan.retour.pos : P.DEFAUTS.retour.pos].concat(plan.arrets.filter((a) => a.pos).map((a) => a.pos), (geometrie || []).map((c) => ({ lat: c[0], lng: c[1] })));
    const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length, k = Math.cos(lat0 * Math.PI / 180);
    const X = pts.map((p) => p.lng * k), Y = pts.map((p) => -p.lat), minX = Math.min(...X), maxX = Math.max(...X), minY = Math.min(...Y), maxY = Math.max(...Y);
    const W = 340, H = 260, m = 26, e = Math.max(maxX - minX, maxY - minY, 1e-4), s = (Math.min(W, H) - 2 * m) / e;
    const pr = (p) => [m + (p.lng * k - minX) * s + (W - 2 * m - (maxX - minX) * s) / 2, m + (-p.lat - minY) * s + (H - 2 * m - (maxY - minY) * s) / 2];
    const racine = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'tc-carte', role: 'img', 'aria-label': 'Carte schématique de la tournée : points numérotés dans l’ordre de visite, tracé à vol d’oiseau' });
    racine.append(svg('rect', { width: W, height: H, fill: 'var(--tc-fond,#eef3f8)', rx: 10 }));
    const route = (geometrie || [plan.depart.pos].concat(ev.etapes.filter((x) => x.type === 'visite').map((x) => x.pos), [(plan.retour || P.DEFAUTS.retour).pos]).map((p) => ({ lat: p.lat, lng: p.lng }))).map((p) => pr(Array.isArray(p) ? { lat: p[0], lng: p[1] } : p));
    racine.append(svg('polyline', Object.assign({ points: route.map((p) => p.map((v) => Math.round(v * 10) / 10).join(',')).join(' '), fill: 'none', stroke: '#0b5cad', 'stroke-width': 2.5, opacity: 0.85, class: geometrie ? 'tc-route-reelle' : 'tc-route-schema' }, geometrie ? {} : { 'stroke-dasharray': '6 4' })));
    const [bx, by] = pr(plan.depart.pos); racine.append(svg('rect', { x: bx - 6, y: by - 6, width: 12, height: 12, fill: '#222' }));
    const [rx, ry] = pr((plan.retour || P.DEFAUTS.retour).pos); racine.append(svg('path', { d: 'M' + rx + ' ' + (ry - 9) + ' l8 14 h-16 z', fill: '#222' }));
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
    const d = await window.ODICOLOR_CHARLIE.donnees();
    if (!d) { montrer('Carte de la tournée', h('div', { class: 'carte' }, 'Aucune tournée CHARLIE validée pour aujourd’hui. Prépare et valide d’abord la tournée.'), h('a', { class: 'btn gros', href: '#/charlie' }, 'Ouvrir Ma tournée CHARLIE')); return; }
    const sauve = await lireMeta(CLE, null);
    let plan = construire(d, sauve), message = '', economie = null, opts = {}, erreurRoutage = null, actif = !!R && !(sauve && sauve.routage === false);
    const matrices = new Map(), geos = new Map(), geoEssayes = new Set();
    const garder = async () => { await ecrireMeta(CLE, { ...resume(d.jour, plan), routage: actif }); };
    const positions = (extra = []) => { const vus = new Map(); [plan.depart.pos, P.DEFAUTS.retour.pos].concat(plan.arrets.filter((a) => a.pos).map((a) => a.pos), extra).forEach((p) => vus.set(R.cle(p), { lat: p.lat, lng: p.lng })); return [...vus.values()]; };
    /* Routage réel : matrice de trajets pour TOUTES les positions utiles ; sinon estimation étiquetée (jamais de blocage). */
    async function preparer(extra = []) {
      opts = {}; erreurRoutage = null; if (!actif) return;
      const pts = positions(extra), sig = pts.map(R.cle).sort().join('|');
      try {
        if (!matrices.has(sig)) matrices.set(sig, await R.matrice(pts, { fetchImpl: (u, o) => fetch(u, o) }));
        const M = matrices.get(sig); opts = { trajet: R.trajetDepuis(M), sourceTrajet: M.source };
      } catch (e) { erreurRoutage = e.message; }
    }
    const trace = () => { const ev = P.evaluer(plan, opts); return ev.ok ? [plan.depart.pos].concat(ev.etapes.filter((x) => x.type === 'visite').map((x) => x.pos), [P.DEFAUTS.retour.pos]) : []; };
    const act = (f) => async () => { try { const r = await f(); if (r !== false) { await garder(); } await preparer(); } catch (e) { toast(e.message, true); } dessiner(); };

    function dessiner() {
      const ev = P.evaluer(plan, opts);
      if (!ev.ok) { montrer('Carte de la tournée', h('div', { class: 'carte erreur', role: 'alert' }, ev.erreur)); return; }
      const T = ev.totaux, suivant = P.prochainArret(plan), lienW = suivant && P.lienNavigation(suivant.pos, 'waze');
      const lignes = plan.arrets.map((a, i) => {
        const et = ev.etapes.find((x) => x.type === 'visite' && x.garageId === a.id), alertes = ev.alertes.filter((x) => x.garageId === a.id);
        return h('li', { class: 'tc-ligne tc-' + a.statut, 'data-id': a.id },
          h('div', { class: 'tc-tete' }, h('b', { class: 'tc-num', style: 'background:' + COULEUR[a.statut] }, et ? String(et.rang) : '–'), h('span', { class: 'tc-nom' }, a.nom, a.laurent ? ' · Laurent' : '', a.rdv ? ' · RDV ' + P.fmt(a.rdv.debutS) : ''), h('em', {}, LIBELLE[a.statut])),
          h('div', { class: 'tc-info' }, et ? 'Arrivée ' + et.arrivee + ' · visite ' + et.debut + '–' + et.fin + ' · ' + et.trajetKm + ' km · ' + et.trajetMin + ' min de route' : (a.pos ? 'Hors calcul (' + LIBELLE[a.statut].toLowerCase() + ')' : 'Adresse non localisée'), ' · durée ' + Math.round(a.duree / 60) + ' min' + (a.dureeSource.startsWith('HYP') ? ' (hypothèse)' : '')),
          alertes.length ? h('div', { class: 'tc-alerte', role: 'alert' }, alertes.map((x) => x.texte).join(' ')) : null,
          h('div', { class: 'tc-boutons' },
            h('button', { type: 'button', class: 'btn sec', 'aria-label': 'Monter ' + a.nom, disabled: i === 0, onclick: act(() => { plan = P.deplacer(plan, a.id, i - 1); economie = null; }) }, '↑'),
            h('button', { type: 'button', class: 'btn sec', 'aria-label': 'Descendre ' + a.nom, disabled: i === plan.arrets.length - 1, onclick: act(() => { plan = P.deplacer(plan, a.id, i + 1); economie = null; }) }, '↓'),
            h('button', { type: 'button', class: 'btn', onclick: act(() => { plan = P.marquer(plan, a.id, 'fait'); }) }, '✅ Fait'),
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'absent'); }) }, '🚪 Absent'),
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'reporte'); }) }, '⏭ Reporté'),
            a.statut !== 'a_faire' ? h('button', { type: 'button', class: 'btn sec', onclick: act(() => { plan = P.marquer(plan, a.id, 'a_faire'); }) }, '↺ Remettre') : null,
            h('button', { type: 'button', class: 'btn sec', onclick: act(() => { if (!confirm('Retirer ' + a.nom + ' de la tournée du jour ? (le client n’est pas supprimé)')) return false; plan = P.retirer(plan, a.id); economie = null; }) }, '✖ Retirer')));
      });
      const hors = d.candidats.filter((c) => !plan.arrets.some((a) => a.id === String(c.id)) && P.posOk(c.pos));
      const choix = h('select', { 'aria-label': 'Ajouter un client à la tournée' }, h('option', { value: '' }, '➕ Ajouter un client…'), ...hors.map((c) => h('option', { value: String(c.id) }, c.nom)));
      choix.onchange = act(() => { if (!choix.value) return false; const c = d.candidats.find((x) => String(x.id) === choix.value); plan = P.ajouter(plan, { id: c.id, nom: c.nom, pos: c.pos, duree: c.duree, creneaux: c.creneaux, laurent: c.laurent, priorite: c.score }); economie = null; });
      const optim = act(() => { const r = P.economies(plan, opts, plan.arrets.map((a) => a.id)); if (!r.ok) throw new Error(r.erreur); economie = r; message = ''; return false; });
      const appliquer = act(() => { plan = economie.plan; economie = null; toast('Ordre optimisé appliqué. Rien n’est envoyé à personne.'); });
      const gps = act(() => new Promise((ok) => {
        if (!navigator.geolocation) { toast('Localisation indisponible sur cet appareil.', true); ok(false); return; }
        navigator.geolocation.getCurrentPosition((p) => { const n = new Date(); const g = { lat: p.coords.latitude, lng: p.coords.longitude }; preparer([g]).then(() => { plan = P.recalculerDepuis(plan, g, n.getHours() * 3600 + n.getMinutes() * 60, opts); economie = null; toast('Tournée recalculée depuis ta position. À valider.'); ok(true); }).catch((e) => { toast(e.message, true); ok(false); }); },
          () => { toast('Position GPS refusée ou indisponible : rien n’a été recalculé.', true); ok(false); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      }));
      const bascule = h('label', { class: 'tc-routage' }, h('input', { type: 'checkbox', 'aria-label': 'Itinéraire routier réel' }), ' Itinéraire routier réel (service OSRM public : seules les coordonnées des garages sont envoyées, sans nom)');
      bascule.querySelector('input').checked = actif;
      bascule.querySelector('input').onchange = async (e) => { actif = e.target.checked; economie = null; await garder(); await preparer(); dessiner(); };
      const sigTrace = trace().map((p) => R && R.cle(p)).join('|'), geo = actif && R ? geos.get(sigTrace) : null;
      if (actif && R && !geo && !erreurRoutage && sigTrace && !geoEssayes.has(sigTrace)) { geoEssayes.add(sigTrace); R.itineraire(trace(), { fetchImpl: (u, o) => fetch(u, o) }).then((g) => { geos.set(sigTrace, g.geometrie); dessiner(); }).catch(() => {}); }
      const ex = economie;
      montrer('Carte de la tournée',
        h('div', { class: 'carte tc-bilan' }, h('b', {}, T.visites + ' visite(s) · ' + T.km + ' km · ' + Math.floor((T.conduiteMin + T.clientMin) / 60) + ' h ' + String((T.conduiteMin + T.clientMin) % 60).padStart(2, '0')),
          h('div', {}, 'Conduite ' + T.conduiteMin + ' min · chez les clients ' + T.clientMin + ' min' + (T.attenteMin ? ' · attente ' + T.attenteMin + ' min' : '')),
          h('div', { class: 'tc-retour' }, 'Retour estimé à ' + (T.retourNom || 'la base') + ' : ' + (T.retour || '—')),
          h('small', {}, ev.source)),
        carte(plan, ev, geo), h('small', { class: 'tc-legende' }, (geo ? 'Tracé routier réel (OSRM), sans fond de carte.' : 'Carte schématique hors ligne : tracé à vol d’oiseau, pas la route.') + ' ■ départ ▲ retour' + (erreurRoutage ? ' · Routage indisponible (' + erreurRoutage + ') : trajets estimés.' : '')), bascule,
        lienW ? h('a', { class: 'btn gros', href: lienW, target: '_blank', rel: 'noopener noreferrer' }, '🧭 Waze → ' + suivant.nom + ' (1 clic)') : h('div', { class: 'carte' }, 'Plus d’arrêt à faire.'),
        h('div', { class: 'tc-actions' }, h('button', { type: 'button', class: 'btn gros', onclick: optim }, '⚡ Optimiser l’ordre'), h('button', { type: 'button', class: 'btn gros sec', onclick: gps }, '📍 Recalculer depuis ma position'), choix),
        ex ? h('div', { class: 'carte tc-eco', role: 'status' }, h('b', {}, ex.kmEconomises > 0 || ex.minutesEconomisees > 0 ? 'Gain estimé : ' + ex.kmEconomises + ' km et ' + ex.minutesEconomisees + ' min' + (ex.retourGagneMin ? ' (retour ' + ex.retourGagneMin + ' min plus tôt)' : '') : 'L’ordre actuel est déjà le meilleur trouvé.'),
          h('div', {}, 'Avant ' + ex.avant.km + ' km, après ' + ex.apres.km + ' km · alertes ' + ex.alertesAvant + ' → ' + ex.alertesApres), h('small', {}, ex.note),
          h('div', { class: 'tc-boutons' }, h('button', { type: 'button', class: 'btn gros', onclick: appliquer }, 'Appliquer cet ordre'), h('button', { type: 'button', class: 'btn gros sec', onclick: () => { economie = null; dessiner(); } }, 'Garder le mien'))) : null,
        h('ol', { class: 'tc-liste' }, ...lignes),
        h('a', { class: 'btn sec', href: '#/charlie' }, '← Ma tournée CHARLIE'));
      document.querySelectorAll('.tc-pt').forEach((g) => { g.onclick = () => { const li = document.querySelector('.tc-ligne[data-id="' + g.getAttribute('data-id') + '"]'); if (li) li.scrollIntoView({ block: 'center' }); }; });
    }
    await preparer(); dessiner();
  }
  window.ODICOLOR_TOURNEE_CARTE = { ouvrir };
})();
