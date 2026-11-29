/* ODICOLOR WORLD — interface (3 modes sur les MÊMES données). Lecture seule : rien n'est écrit (ni EBP, ni Airtable, ni coffre, ni feuille de Laurent).
   Mode Terrain : carte sans fond externe, positions = centres de communes (approximation annoncée), regroupement par grille (zoom/déplacement : ODICOLOR_CARTE).
   Mode Ville : vue isométrique existante (VueCommune), non réécrite. Mode Commandement : indicateurs avec provenance (réel / estimé / indisponible). */
(function () {
  'use strict';
  const W = WorldModele, MC = ModeleCommune, L0 = BureauLogique, CARTE = ODICOLOR_CARTE;
  const $ = s => document.querySelector(s), esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lire = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, ecrire = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* ignoré */ } };
  const params = new URLSearchParams(location.search), N_ESSAI = Number(params.get('jeu')) || 0;
  const donnees = N_ESSAI ? JeuEssai.generer(Math.min(N_ESSAI, 20000)) : FICTIF_IDF.avecDemoBureau(L0.garagesDemo(2026));
  const t0 = performance.now(), modele = MC.construire(donnees), w = W.construire(modele), tModele = Math.round(performance.now() - t0);
  const etat = { mode: 'terrain', niveau: 'idf', dep: null, insee: null, uid: null, filtre: null, vue: null, tournee: null, W: 900, H: 560 };
  const CENTRES = new Map(ODICOLOR_COMMUNES_CENTRES.map(r => [r[0], { lat: r[2], lng: r[3] }])), KM = 111.32, kx = KM * Math.cos(48.7 * Math.PI / 180), proj = c => ({ x: c.lng * kx, y: -c.lat * KM });
  const points = []; // un point par établissement, au CENTRE de sa commune (précision annoncée), jamais une adresse
  for (const x of w.parUid.values()) { const c = CENTRES.get(x.insee); if (!c) continue; const p = proj(c); points.push({ uid: x.uid, x: p.x, y: p.y, cat: x.statut, opp: !!x.opportunite, risk: !!x.risque, insee: x.insee, dep: x.dep }); }
  const aff = { fictif: true };
  $('#w-source').textContent = (N_ESSAI ? 'JEU D\'ESSAI DE CHARGE : ' + N_ESSAI + ' ÉTABLISSEMENTS FICTIFS' : 'DONNÉES D\'ESSAI FICTIVES') + ' · branchement aux données réelles non fait';
  document.body.dataset.pret = '1'; document.body.dataset.tmodele = String(tModele);

  // ---------- animations (désactivables, respect de prefers-reduced-motion) ----------
  const reduit = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animOn = () => document.body.classList.contains('anim');
  function regler(on) { document.body.classList.toggle('anim', on); const b = $('#w-anim'); b.setAttribute('aria-pressed', String(on)); b.textContent = 'Animations : ' + (on ? 'oui' : 'non'); ecrire('odicolor-world-anim', on ? '' : 'non'); }
  $('#w-menu').open = window.innerWidth > 700; regler(!reduit && lire('odicolor-world-anim') !== 'non'); $('#w-anim').onclick = () => regler(!animOn());

  // ---------- fil d'Ariane, panneau, modes ----------
  function fil() {
    const t = [`<button type="button" data-n="idf">Île-de-France</button>`];
    if (etat.dep) { const d = w.deps.find(x => x.dep === etat.dep); t.push(' › ', `<button type="button" data-n="dep">${esc(d ? d.nom + ' (' + d.dep + ')' : etat.dep)}</button>`); }
    if (etat.insee) { const c = w.communes.get(etat.insee); t.push(' › ', `<span>${esc(c ? c.commune : etat.insee)}</span>`); }
    if (etat.uid) { const x = w.parUid.get(etat.uid); if (x) t.push(' › ', `<span>${esc(x.nom)}</span>`); }
    $('#w-fil').innerHTML = t.join('');
  }
  $('#w-fil').onclick = e => { const b = e.target.closest('button'); if (!b) return; etat.uid = null; if (b.dataset.n === 'idf') { etat.dep = null; etat.insee = null; etat.niveau = 'idf'; } else { etat.insee = null; etat.niveau = 'dep'; } etat.vue = null; rendre(); };
  const puce = s => `<i class="w-puce" style="background:${W.STATUTS[s].couleur}"></i>`;
  const badges = x => (x.risque ? `<span class="w-badge" style="background:${W.BADGES.risque.couleur}">${W.BADGES.risque.libelle}</span>` : '') + (x.opportunite ? `<span class="w-badge" style="background:${W.BADGES.opportunite.couleur}">${W.BADGES.opportunite.libelle}</span>` : '');
  function panneauCommune(insee) {
    const c = w.communes.get(insee); if (!c) { $('#w-panneau').innerHTML = ''; return; }
    const r = c.resume, P = r.parStatut;
    $('#w-panneau').innerHTML = `<div class="w-carte"><h3>${esc(c.commune)} <span class="w-note">(${esc(c.dep)})</span></h3>
      <div>${r.total} établissement(s) recensé(s) · ${r.carrosseriesConfirmees} carrosserie(s) confirmée(s) · ${r.carrosseriesProbables} probable(s)</div>
      <div>${puce('client_actif')}${P.client_actif} client(s) actif(s) · ${puce('prospect')}${P.prospect} prospect(s) · ${puce('client_dormant')}${P.client_dormant} dormant(s) · ${puce('non_qualifie')}${P.non_qualifie} non qualifié(s)</div>
      <div class="w-note">Couverture : ${r.couverturePct == null ? 'indisponible' : r.couverturePct + ' % (mes garages / établissements recensés, estimation)'}. Une absence d'information ne signifie pas qu'un établissement n'existe pas ou n'a pas de potentiel.</div>
      <button type="button" class="w-act" data-ville="${esc(insee)}" style="margin-top:.5rem;width:100%">Voir la ville de ${esc(c.commune)}</button></div>
      <div class="w-carte"><h3>Établissements prioritaires</h3>${c.prioritaires.length ? '<div class="w-liste">' + c.prioritaires.map(p => `<button type="button" data-fiche="${esc(p.uid)}">${puce(p.statut)}<b>${esc(p.nom)}</b><br><span class="w-note">${esc(p.raison)}</span></button>`).join('') + '</div>' : '<div class="w-note">Aucun établissement prioritaire d\'après les données chargées (ce n\'est pas une preuve d\'absence de potentiel).</div>'}</div>`;
  }
  function panneauFiche(uid) {
    const x = w.parUid.get(uid); if (!x) return; const f = W.resumeFiche(x);
    $('#w-panneau').innerHTML = `<div class="w-carte" data-fiche-ouverte="${esc(uid)}"><h3>${puce(f.statut)}${esc(f.nom)}</h3><div>${badges(x)}</div>
      <div class="w-note">Résumé en lecture seule de la fiche existante (même enregistrement, aucune fiche en double).</div>
      <p><b>${esc(W.STATUTS[f.statut].libelle)}</b> · ${esc(f.commune)}</p>
      <p>SIRET : ${esc(f.siret)}<br>Contact : ${esc(f.contact)}<br>Visites : ${esc(f.visites)}<br>Dernière commande : ${esc(f.derniereCommande)}<br>Chiffre d'affaires : ${esc(f.chiffreAffaires)}<br>Relance prévue : ${esc(f.relancePrevue)}<br>Produits et marques : ${esc(f.produitsMarques)}</p>
      <p><b>Action recommandée</b> : ${esc(f.actionRecommandee)}</p>${f.avertissements.length ? '<p class="w-note">⚠ ' + f.avertissements.map(esc).join('<br>⚠ ') + '</p>' : ''}
      <p class="w-note">Sources : ${esc(f.sources.join(', '))}</p><a class="w-btn" href="../index.html" style="width:100%">Ouvrir la fiche complète du Bureau</a></div>`;
  }
  $('#w-panneau').onclick = e => { const v = e.target.closest('[data-ville]'), f = e.target.closest('[data-fiche]'); if (v) { etat.insee = v.dataset.ville; etat.mode = 'ville'; rendre(); } else if (f) { selectionner(f.dataset.fiche); } };
  function selectionner(uid) { const x = w.parUid.get(uid); if (!x) return; etat.uid = uid; etat.insee = x.insee; etat.dep = x.dep; fil(); panneauFiche(uid); }
  document.querySelectorAll('.w-modes button').forEach(b => b.onclick = () => { etat.mode = b.dataset.mode; if (etat.mode === 'ville' && !etat.insee) etat.insee = w.communes.has('95280') ? '95280' : [...w.communes.keys()][0]; rendre(); });

  // ---------- MODE 1 : TERRAIN ----------
  function sous(dep) { return { points: dep ? points.filter(p => p.dep === dep) : points, marche: [] }; }
  function cadrerVue() { const v = CARTE.cadrer(sous(etat.dep), etat.W, etat.H, false); return v; }
  function grappes(vue, rayon) {
    const cases = new Map(), f = etat.filtre;
    for (const p of points) {
      if (f && !f.has(p.uid)) continue; if (etat.dep && p.dep !== etat.dep) continue;
      const px = (p.x - vue.cx) / vue.kmParPx + vue.largeur / 2, py = (p.y - vue.cy) / vue.kmParPx + vue.hauteur / 2;
      if (px < -rayon || py < -rayon || px > vue.largeur + rayon || py > vue.hauteur + rayon) continue;
      const k = Math.floor(px / rayon) * 100003 + Math.floor(py / rayon); let g = cases.get(k);
      if (!g) { g = { sx: 0, sy: 0, n: 0, cats: {}, opp: 0, risk: 0, insees: new Set() }; cases.set(k, g); }
      g.sx += px; g.sy += py; g.n++; g.cats[p.cat] = (g.cats[p.cat] || 0) + 1; if (p.opp) g.opp++; if (p.risk) g.risk++; g.insees.add(p.insee);
    }
    return [...cases.values()].map(g => ({ x: g.sx / g.n, y: g.sy / g.n, n: g.n, cats: g.cats, opp: g.opp, risk: g.risk, insees: [...g.insees] }));
  }
  const dominant = c => Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
  function dessinerTerrain() {
    const el = $('#w-zone') || $('#w-vue'); etat.W = Math.max(320, el.clientWidth || 900); etat.H = Math.max(320, el.clientHeight || 560);
    if (!etat.vue) etat.vue = cadrerVue(); const vue = Object.assign({}, etat.vue, { largeur: etat.W, hauteur: etat.H });
    const g = grappes(vue, 46), t = performance.now();
    const svg = g.map((c, i) => {
      const r = Math.min(34, 13 + Math.sqrt(c.n) * 2.4), d = dominant(c.cats), un = c.insees.length === 1, sel = etat.insee && un && c.insees[0] === etat.insee;
      const com = un ? w.communes.get(c.insees[0]) : null;
      return `<g class="w-grappe${sel ? ' sel' : ''}" data-i="${i}" role="button" tabindex="0" aria-label="${esc(com ? com.commune + ' : ' + c.n + ' établissement(s)' : c.n + ' établissements regroupés')}"><circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${W.STATUTS[d].couleur}" fill-opacity=".85" stroke="${sel ? '#69fff0' : '#0A0B0D'}" stroke-width="3"/>
        <text x="${c.x.toFixed(1)}" y="${(c.y + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="700">${c.n}</text>${c.opp ? `<circle cx="${(c.x + r * .7).toFixed(1)}" cy="${(c.y - r * .7).toFixed(1)}" r="6" fill="${W.BADGES.opportunite.couleur}" stroke="#0A0B0D"/>` : ''}${c.risk ? `<circle cx="${(c.x - r * .7).toFixed(1)}" cy="${(c.y - r * .7).toFixed(1)}" r="6" fill="${W.BADGES.risque.couleur}" stroke="#0A0B0D"/>` : ''}
        ${com && vue.kmParPx < 0.35 ? `<text x="${c.x.toFixed(1)}" y="${(c.y + r + 14).toFixed(1)}" text-anchor="middle" font-size="12">${esc(com.commune)}</text>` : ''}</g>`;
    }).join('');
    $('#w-svg-g').innerHTML = svg + tourneeSvg(vue); etat.grappes = g; etat.derniereVue = vue; document.body.dataset.rendu = String(Math.round(performance.now() - t)); document.body.dataset.groupes = String(g.length);
  }
  function tourneeSvg(vue) {
    const T = etat.tournee; if (!T) return '';
    const P = T.noeuds.map(n => { const c = proj(n.pos); return { n, x: (c.x - vue.cx) / vue.kmParPx + vue.largeur / 2, y: (c.y - vue.cy) / vue.kmParPx + vue.hauteur / 2 }; });
    const trace = P.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
    return `<polyline points="${trace}" fill="none" stroke="#69fff0" stroke-width="3" stroke-dasharray="8 6"/>` + P.map(p => `<g><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" fill="${p.n.couleur}" stroke="${p.n.laurent ? '#fff' : '#0A0B0D'}" stroke-width="3"/><text x="${p.x.toFixed(1)}" y="${(p.y + 5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="800">${p.n.rang}</text></g>`).join('');
  }
  function montageTerrain() {
    const k = etat.tournee ? etat.tournee.kpi : null;
    $('#w-vue').innerHTML = (k ? `<div class="w-kpi" id="w-tkpi"><span>Tournée du ${esc(etat.tournee.jour)}</span><span>Prévus ${k.prevus}</span><span>Vus ${k.vus}</span><span>Restants ${k.restants}</span><span>Absents ${k.absents}</span>${etat.tournee.ecarts.length ? `<span>${etat.tournee.ecarts.length} écart(s) avec la feuille de Laurent</span>` : '<span>Aucun écart avec la feuille de Laurent</span>'}</div>` : '')
      + `<details class="w-legende" ${window.innerWidth > 700 ? 'open' : ''}><summary>Légende</summary>${Object.entries(W.STATUTS).map(([k2, s]) => `<span><i style="background:${s.couleur}"></i>${s.libelle}</span>`).join('')}<span><i style="background:${W.BADGES.opportunite.couleur}"></i>Opportunité</span><span><i style="background:${W.BADGES.risque.couleur}"></i>Risque</span><span class="w-note">Positions : centre de la commune (approximation)</span></details><div class="w-deps" role="group" aria-label="Départements">${w.deps.map(d => `<button type="button" data-dep="${d.dep}" aria-pressed="${etat.dep === d.dep}">${d.dep} · ${d.resume.total}</button>`).join('')}</div><div class="w-zone" id="w-zone"><svg id="w-svg" class="w-svg" role="img" aria-label="Carte du territoire commercial" viewBox="0 0 ${etat.W} ${etat.H}" preserveAspectRatio="none"><g id="w-svg-g"></g></svg>

      <div class="w-zoom"><button type="button" id="w-plus" aria-label="Zoom avant">+</button><button type="button" id="w-moins" aria-label="Zoom arrière">−</button></div>
      </div>`;
    const svg = $('#w-svg'); let drag = null, raf = 0;
    const dessiner = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; dessinerTerrain(); }); };
    const tailleReelle = () => { etat.W = Math.max(320, $('#w-zone').clientWidth); etat.H = Math.max(320, $('#w-zone').clientHeight); svg.setAttribute('viewBox', `0 0 ${etat.W} ${etat.H}`); };
    tailleReelle(); svg.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, d: 0 }; });
    svg.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.d += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; etat.vue = CARTE.deplacer(etat.derniereVue, dx * etat.W / svg.clientWidth, dy * etat.H / svg.clientHeight); dessiner(); });
    window.addEventListener('pointerup', () => { setTimeout(() => { drag = null; }, 0); });
    svg.addEventListener('wheel', e => { e.preventDefault(); etat.vue = CARTE.zoomer(etat.derniereVue, e.deltaY < 0 ? 1.3 : 1 / 1.3, e.offsetX * etat.W / svg.clientWidth, e.offsetY * etat.H / svg.clientHeight); dessiner(); }, { passive: false });
    const clic = e => { const g = e.target.closest('.w-grappe'); if (!g || (drag && drag.d > 6)) return; const c = etat.grappes[Number(g.dataset.i)]; if (!c) return;
      if (c.insees.length === 1) { etat.insee = c.insees[0]; etat.uid = null; fil(); panneauCommune(etat.insee); dessinerTerrain(); }
      else { etat.vue = CARTE.zoomer(etat.derniereVue, 2.4, c.x, c.y); dessinerTerrain(); } };
    svg.addEventListener('click', clic); svg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clic(e); } });
    $('#w-plus').onclick = () => { etat.vue = CARTE.zoomer(etat.derniereVue, 1.6, etat.W / 2, etat.H / 2); dessinerTerrain(); };
    $('#w-moins').onclick = () => { etat.vue = CARTE.zoomer(etat.derniereVue, 1 / 1.6, etat.W / 2, etat.H / 2); dessinerTerrain(); };
    document.querySelector('.w-deps').onclick = e => { const b = e.target.closest('button'); if (!b) return; etat.dep = etat.dep === b.dataset.dep ? null : b.dataset.dep; etat.niveau = etat.dep ? 'dep' : 'idf'; etat.insee = null; etat.vue = null; fil(); montageTerrain(); $('#w-panneau').innerHTML = ''; };
    dessinerTerrain();
  }

  // ---------- MODE 2 : VILLE (vue isométrique existante) ----------
  function montageVille() {
    const c = MC.commune(modele, etat.insee); const el = $('#w-vue');
    if (!c) { el.innerHTML = '<div class="w-carte" style="margin:.8rem">Choisis une commune (recherche ou carte).</div>'; return; }
    el.innerHTML = ''; VueCommune.monter(el, c, { fictif: true, ouvrirFiche: uid => selectionner(uid) });
    panneauCommune(etat.insee);
  }

  // ---------- MODE 3 : COMMANDEMENT ----------
  const BADGE_PROV = { reel: ['Réel', 'w-reel'], estime: ['Estimé', 'w-estime'], indisponible: ['Indisponible', 'w-indisponible'] };
  function carteInd(titre, i, fmt) {
    const [lib, cl] = BADGE_PROV[i.statut]; const v = i.valeur == null ? '—' : (fmt ? fmt(i.valeur) : i.valeur);
    return `<div class="w-carte" data-ind="${esc(titre)}"><h3>${esc(titre)} <span class="w-badge ${cl}">${lib}</span></h3><div class="w-val">${esc(v)}</div><div class="w-note">${esc(i.source || '')}${i.note ? (i.source ? ' · ' : '') + esc(i.note) : ''}</div></div>`;
  }
  const eur = v => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v);
  function montageCommande() {
    const obj = Number(lire('odicolor-objectif-mensuel-ht')) || null, ca = CaFacture.calculer({ pieces: donnees.piecesEbp, avoirs: donnees.avoirsEbp, clientsEbp: donnees.clientsEbp, modele, arrete: donnees.arrete, aujourdhui: donnees.arrete }), C = W.commandement(w, { ca, arrete: donnees.arrete, objectifMensuelEur: obj ? obj / 100 : null });
    const I = w.idf, couleurs = W.STATUTS;
    $('#w-vue').innerHTML = `<div class="w-grille">${carteInd('Objectif mensuel', C.objectifMensuelEur, eur)}${carteInd('CA facturé du mois', C.caMois, eur)}${carteInd('Progression vers l\'objectif', C.progressionObjectifPct, v => v + ' %')}
      ${carteInd('Marge réelle', C.marge)}${carteInd('Encaissements', C.encaissements)}${carteInd('Impayés', C.impayes)}${carteInd('Prospects prioritaires', C.prospectsPrioritaires)}${carteInd('Potentiel commercial', C.potentielCommercial)}
      ${carteInd('Garages sans visite enregistrée', C.garagesJamaisVisites)}${carteInd('Clients à reconquérir', C.clientsAReconquerir)}${carteInd('Comptes à risque', C.comptesARisque)}${carteInd('Couverture du territoire', C.couverture, v => v + ' %')}${carteInd('Évolution du portefeuille', C.evolutionPortefeuille)}</div>
      <div class="w-carte" style="margin:0 .8rem .8rem"><h3>Territoire par département <span class="w-badge w-reel">Réel</span></h3>${w.deps.map(d => { const t = d.resume.total || 1, P = d.resume.parStatut; return `<div style="margin:.4rem 0"><div>${esc(d.nom)} (${d.dep}) · ${d.resume.total} établissement(s)</div><div class="w-barre-dep" role="img" aria-label="Répartition ${esc(d.nom)}">${Object.keys(couleurs).map(k => `<i style="width:${(P[k] / t * 100).toFixed(1)}%;background:${couleurs[k].couleur}" title="${couleurs[k].libelle} : ${P[k]}"></i>`).join('')}</div></div>`; }).join('')}</div>
      <div class="w-carte" style="margin:0 .8rem .8rem"><h3>Oompa Loompa de CHARLIE</h3><div class="w-oompa">${['Prospection', 'Tournées', 'Fidélisation', 'Finance', 'Recouvrement', 'Analyse commerciale', 'Marketing', 'Contrôle qualité'].map(n => `<span>${n}</span>`).join('')}</div><div class="w-note">Connexion au service CHARLIE non établie dans cette version : aucune activité d'agent n'est affichée (rien n'est inventé).</div></div>
      <div class="w-carte" style="margin:0 .8rem .8rem"><label>Objectif mensuel HT (€, enregistré sur cet appareil seulement) <input id="w-obj" inputmode="numeric" value="${obj ? obj / 100 : ''}" style="min-height:3rem;width:9rem;border-radius:.8rem;border:1px solid var(--trait);background:var(--fond);color:var(--texte);padding:0 .6rem"></label> <button type="button" class="w-act" id="w-obj-ok">Enregistrer</button></div>`;
    $('#w-obj-ok').onclick = () => { const v = Math.round(Number($('#w-obj').value) * 100); ecrire('odicolor-objectif-mensuel-ht', v > 0 ? String(v) : ''); montageCommande(); };
    $('#w-panneau').innerHTML = '';
  }

  // ---------- recherche ----------
  $('#w-q').addEventListener('input', () => {
    const q = $('#w-q').value, r = MC.rechercher(modele, q), res = $('#w-res'); if (q.trim().length < 2) { res.style.display = 'none'; return; }
    res.innerHTML = r.communes.map(c => `<button type="button" role="option" data-c="${c.insee}">Commune · ${esc(c.commune)} (${esc(c.dep)})</button>`).join('') + r.etablissements.map(e => `<button type="button" role="option" data-e="${esc(e.uid)}">${esc(e.nom.valeur)} · ${esc(e.commune || '')}</button>`).join('') || '<button type="button" disabled>Aucun résultat</button>';
    res.style.display = 'block';
  });
  $('#w-res').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; $('#w-res').style.display = 'none'; $('#w-q').value = '';
    if (b.dataset.c) { etat.insee = b.dataset.c; etat.dep = null; etat.vue = null; if (etat.mode === 'commande') etat.mode = 'terrain'; rendre(); panneauCommune(etat.insee); }
    else if (b.dataset.e) { etat.dep = null; etat.vue = null; if (etat.mode === 'commande') etat.mode = 'terrain'; selectionner(b.dataset.e); rendre(); panneauFiche(b.dataset.e); } };

  // ---------- CHARLIE (réponses calculées sur les données ; aucun agent IA simulé) ----------
  const CHIPS = ['Montre-moi mes prospects prioritaires', 'Prépare ma journée de travail', 'Montre-moi les clients que je risque de perdre', 'Affiche les garages que je n\'ai jamais visités', 'Où puis-je développer mon chiffre d\'affaires ?'];
  $('#w-chips').innerHTML = CHIPS.map((c, i) => `<button type="button" data-q="${i}">${esc(c.replace(/^(Montre-moi|Affiche) /, '').replace(/ ?\?$/, ''))}</button>`).join('');
  function demander(texte) {
    const r = W.repondre(w, texte), z = $('#w-creponse'); $('#w-noyau').setAttribute('aria-label', 'CHARLIE : réponse');
    etat.filtre = r.uids ? new Set(r.uids) : null; if (etat.mode === 'commande') etat.mode = 'terrain';
    z.innerHTML = `<div class="w-carte" data-charlie="${esc(r.intention || 'inconnue')}"><h3>${esc(r.titre)}</h3><div class="w-note">${esc(r.note || '')}</div>` +
      (r.action && r.action.type === 'ouvrir_tournee' ? `<p><a class="w-btn" href="../charlie-carte.html">Ouvrir la tournée du jour (feuille de Laurent)</a></p><label class="w-btn" style="cursor:pointer">Charger un fichier de tournée<input id="w-tfile" type="file" accept=".json,application/json" style="display:none"></label>` : '') +
      (r.lignes.length ? '<div class="w-liste">' + r.lignes.slice(0, 12).map(l => l.uid ? `<button type="button" data-fiche="${esc(l.uid)}"><b>${esc(l.nom)}</b> · ${esc(l.commune)}<br><span class="w-note">${esc(l.raison)}</span></button>` : `<button type="button" data-c2="${esc(l.insee)}"><b>${esc(l.commune)}</b><br><span class="w-note">${esc(l.raison)}</span></button>`).join('') + '</div>' : '') + '</div>';
    etat.vue = null; rendre();
    const tf = $('#w-tfile'); if (tf) tf.onchange = chargerTournee;
  }
  $('#w-creponse').onclick = e => { const f = e.target.closest('[data-fiche]'), c = e.target.closest('[data-c2]'); if (f) { selectionner(f.dataset.fiche); } else if (c) { etat.insee = c.dataset.c2; etat.dep = null; etat.vue = null; rendre(); panneauCommune(etat.insee); } };
  $('#w-chips').onclick = e => { const b = e.target.closest('button'); if (b) demander(CHIPS[Number(b.dataset.q)]); };
  $('#w-cform').onsubmit = e => { e.preventDefault(); demander($('#w-cin').value); };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) { const m = $('#w-micro'); m.hidden = false; m.onclick = () => { const r = new SR(); r.lang = 'fr-FR'; r.onresult = ev => { $('#w-cin').value = ev.results[0][0].transcript; demander($('#w-cin').value); }; try { r.start(); } catch (e) { /* ignoré */ } }; }
  function chargerTournee(ev) {
    const f = ev.target.files[0]; if (!f || f.size > 5 * 1024 * 1024) return; const rd = new FileReader();
    rd.onload = () => { try { const d = JSON.parse(rd.result), v = CharlieBureau.vueJournee(d), noeuds = v.noeuds.map((n, i) => Object.assign({}, n, { pos: d.plan.ordre[i].pos }));
      etat.tournee = { jour: v.jour, noeuds, kpi: v.kpi, ecarts: v.ecartsLaurent }; etat.mode = 'terrain'; etat.vue = null; rendre(); } catch (e) { $('#w-creponse').insertAdjacentHTML('afterbegin', '<div class="w-carte">' + esc(e.message) + '</div>'); } };
    rd.readAsText(f);
  }

  function rendre() {
    document.querySelectorAll('.w-modes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === etat.mode)));
    fil(); document.body.dataset.vue = etat.mode;
    if (etat.mode === 'terrain') { montageTerrain(); if (etat.insee && !etat.uid) panneauCommune(etat.insee); } else if (etat.mode === 'ville') montageVille(); else montageCommande();
  }
  window.addEventListener('resize', () => { if (etat.mode === 'terrain') { etat.vue = null; montageTerrain(); } });
  window.OdicolorWorld = { w, etat, demander, rendre, modele };
  rendre();
})();
