'use strict';
// ODICOLOR WORLD — essais navigateur (Chromium, émulation Galaxy S9+ et PC). Données FICTIVES. ⚠ Ce n'est PAS un essai sur le vrai Samsung ni le vrai PC Windows.
// Usage : node tests/world-navigateur.cjs            (essais)
//         WORLD_CAPTURES=1 node tests/world-navigateur.cjs   (écrit aussi docs/world/captures/*.png et docs/world/mesures.json)
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const { chromium, devices } = require(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright'));
const RACINE = path.resolve(__dirname, '..'), CAP = process.env.WORLD_CAPTURES === '1', SORTIE = path.join(RACINE, 'docs', 'world');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json' };
const serveur = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]), f = path.join(RACINE, u.endsWith('/') ? u + 'index.html' : u); if (!f.startsWith(RACINE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('introuvable'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const TOURNEE = { schema: 'charlie-tournee/v1', jour: '2026-12-01', depart: { lat: 48.7, lng: 2.25 }, plan: { totaux: { km: 100, conduiteMin: 150 }, source: 'essai fictif', ecartsLaurent: [], ordre: [
  { rang: 1, garageId: 'g1', nom: 'GARAGE ESSAI 1', type: 'prospect', laurent: true, pos: { lat: 49.0266, lng: 2.4683 }, heure: '09:00', arriveeS: 32400, finS: 34200 }, { rang: 2, garageId: 'g2', nom: 'GARAGE ESSAI 2', type: 'prospect', laurent: true, pos: { lat: 48.9856, lng: 2.4602 }, heure: '10:00', arriveeS: 36000, finS: 37800 },
  { rang: 3, garageId: 'g3', nom: 'GARAGE ESSAI 3', type: 'client', laurent: false, pos: { lat: 49.0444, lng: 2.5011 }, heure: '11:00', arriveeS: 39600, finS: 41400 }] }, faits: ['g1'], reel: [{ garageId: 'g1', resultat: 'vu', arriveeS: 32500, finS: 34100 }] };
const resultats = [], mesures = { avertissement: 'Mesures sous Chromium émulé sur un serveur Linux : indicatives, pas des mesures sur un vrai téléphone ou un vrai PC.', pages: {} };
const ok = (nom) => { resultats.push(nom); console.log('OK   ' + nom); };
(async () => {
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + serveur.address().port, nav = await chromium.launch();
  const ouvrir = async (opts, url, extra = {}) => { const ctx = await nav.newContext(opts), p = await ctx.newPage(), err = [], ecritures = [], externes = []; p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') err.push(m.text()); });
    p.on('request', (r) => { if (r.method() !== 'GET') ecritures.push(r.method() + ' ' + r.url()); if (!r.url().startsWith(base) && !r.url().startsWith('data:')) externes.push(r.url()); });
    const t0 = Date.now(); await p.goto(base + url); await p.waitForSelector('body[data-pret="1"]', { timeout: 60000 }); return { ctx, p, err, ecritures, externes, chargeMs: Date.now() - t0 }; };
  const SAM = { ...devices['Galaxy S9+'] }, PC = { viewport: { width: 1366, height: 768 } };
  for (const [nom, opts] of [['Samsung (émulation)', SAM], ['PC (émulation)', PC]]) {
    const court = nom.startsWith('Samsung') ? 'samsung' : 'pc', { ctx, p, err, ecritures, externes } = await ouvrir(opts, '/bureau/world/world.html');
    await p.waitForSelector('#w-svg-g .w-grappe'); assert.ok((await p.locator('.w-grappe').count()) > 5, 'bulles du territoire');
    // Mode Terrain par défaut ; légende des 6 couleurs
    assert.equal(await p.getAttribute('.w-modes [data-mode=terrain]', 'aria-pressed'), 'true'); ok(nom + ' : Terrain par défaut');
    if (court === 'samsung') { await p.click('.w-legende summary'); }
    const legende = await p.locator('.w-legende').innerText(); for (const m of ['Client actif', 'Prospect', 'Client dormant', 'Non qualifié', 'Opportunité', 'Risque']) assert.ok(legende.includes(m), m); ok(nom + ' : légende des statuts');
    if (CAP) await p.screenshot({ path: path.join(SORTIE, 'captures', 'apres-' + court + '-terrain.png') });
    if (court === 'samsung') { // cibles tactiles ≥ 72 px CSS pour les actions principales
      for (const sel of ['.w-modes [data-mode=terrain]', '.w-modes [data-mode=ville]', '.w-modes [data-mode=commande]', '#w-plus', '#w-moins', '#w-chips button', '#w-cok']) { const hs = await p.locator(sel).evaluateAll((l) => l.map((x) => Math.round(x.getBoundingClientRect().height))); assert.ok(hs.length && hs.every((h) => h >= 72), sel + ' : ' + hs); } ok('Samsung : actions principales ≥ 72 px CSS'); }
    // Recherche → commune → panneau (5 prioritaires avec justification) → Ville → fiche
    await p.fill('#w-q', 'Goussainville'); await p.click('#w-res button[data-c]'); await p.waitForSelector('#w-panneau [data-ville]');
    const prio = await p.locator('#w-panneau [data-fiche]').count(); assert.ok(prio >= 1 && prio <= 5, 'priorités : ' + prio); assert.match(await p.locator('#w-panneau').innerText(), /Prospect carrosserie confirmé|Compte bloqué|dormant/i); ok(nom + ' : commune, ≤ 5 prioritaires justifiés');
    await p.click('#w-panneau [data-ville]'); await p.waitForSelector('.vc-svg'); assert.equal(await p.getAttribute('.w-modes [data-mode=ville]', 'aria-pressed'), 'true'); ok(nom + ' : vue Ville existante (isométrique)');
    if (CAP) await p.screenshot({ path: path.join(SORTIE, 'captures', 'apres-' + court + '-ville.png') });
    await p.locator('.vc-cible').first().click(); await p.locator('.vc-ouvrir').click(); await p.waitForSelector('#w-panneau [data-fiche-ouverte]', { timeout: 8000 });
    const fiche = await p.locator('#w-panneau').innerText(); assert.match(fiche, /même enregistrement, aucune fiche en double/); assert.match(fiche, /Non renseigné/); assert.match(fiche, /Action recommandée/); ok(nom + ' : ouverture de la fiche (résumé de la fiche existante)');
    // Commandement : provenance
    await p.click('.w-modes [data-mode=commande]'); await p.waitForSelector('.w-grille'); const t = await p.locator('.w-grille').innerText(); assert.match(t, /Indisponible/); assert.match(t, /Réel/); assert.match(t, /Estimé/);
    assert.equal(await p.locator('[data-ind="Marge réelle"] .w-indisponible').count(), 1); ok(nom + ' : Commandement (réel / estimé / indisponible)');
    if (CAP) await p.screenshot({ path: path.join(SORTIE, 'captures', 'apres-' + court + '-commandement.png') });
    // CHARLIE : les 5 demandes
    await p.click('.w-modes [data-mode=terrain]'); await p.waitForSelector('#w-svg');
    const attendus = await p.evaluate(() => ({ prospects: OdicolorWorld.w.idf.opportunites, risque: OdicolorWorld.w.idf.risques }));
    const chips = await p.locator('#w-chips button').count(); assert.equal(chips, 5);
    for (let i = 0; i < 5; i++) { await p.locator('#w-chips button').nth(i).click(); await p.waitForSelector('#w-creponse [data-charlie]'); const intent = await p.getAttribute('#w-creponse [data-charlie]', 'data-charlie'); assert.ok(['prospects', 'journee', 'perdre', 'jamais_visites', 'developper'][i] === intent, i + ' ' + intent); if (i === 0) assert.match(await p.locator('#w-creponse h3').innerText(), new RegExp(String(attendus.prospects))); }
    assert.match(await p.locator('#w-creponse').innerText(), /pas un agent IA|vient de la feuille de Laurent|Pistes d'après les données/); ok(nom + ' : cinq demandes à CHARLIE (réponses calculées, sans agent simulé)');
    // Tournée du jour (fichier) : visible sans modifier la feuille de Laurent
    await p.locator('#w-chips button').nth(1).click(); await p.waitForSelector('#w-tfile', { state: 'attached' }); const f = path.join(require('node:os').tmpdir(), 'tournee-essai-world.json'); fs.writeFileSync(f, JSON.stringify(TOURNEE)); await p.setInputFiles('#w-tfile', f);
    await p.waitForSelector('#w-tkpi'); assert.match(await p.locator('#w-tkpi').innerText(), /Prévus 3.*Vus 1.*Restants 2/s); assert.ok((await p.locator('#w-svg polyline').count()) === 1); ok(nom + ' : tournée visible (prévus / vus / restants, écarts avec Laurent)');
    // Animations désactivables et mémorisées
    await p.locator('#w-menu > summary').click().catch(() => {}); if (!(await p.locator('#w-anim').isVisible())) await p.evaluate(() => { document.getElementById('w-menu').open = true; });
    await p.click('#w-anim'); assert.equal(await p.evaluate(() => document.body.classList.contains('anim')), false); await p.reload(); await p.waitForSelector('body[data-pret="1"]'); assert.equal(await p.evaluate(() => document.body.classList.contains('anim')), false); ok(nom + ' : animations désactivables (mémorisé)');
    // Aucune écriture réseau, aucune ressource externe
    assert.deepEqual(ecritures, [], 'requêtes non GET : ' + ecritures); assert.deepEqual(externes, [], 'ressources externes : ' + externes); assert.deepEqual(err, [], 'erreurs : ' + err.join(' | ')); ok(nom + ' : lecture seule, aucune ressource externe, aucune erreur');
    // Retour à la carte classique
    if (!(await p.locator('#w-classique').isVisible())) await p.evaluate(() => { document.getElementById('w-menu').open = true; }); await Promise.all([p.waitForURL(/bureau\/index\.html/), p.click('#w-classique')]); await p.waitForLoadState('domcontentloaded'); assert.ok((await p.title()).length > 0); ok(nom + ' : retour immédiat à la carte classique');
    await ctx.close();
  }
  // Grandes polices : aucun débordement horizontal, boutons principaux visibles
  { const { ctx, p } = await ouvrir(SAM, '/bureau/world/world.html'); await p.addStyleTag({ content: 'html{font-size:200% !important}' }); await p.waitForTimeout(300);
    const deb = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })); assert.ok(deb.sw <= deb.cw + 4, 'débordement horizontal ' + JSON.stringify(deb));
    for (const m of ['terrain', 'ville', 'commande']) assert.ok(await p.locator('.w-modes [data-mode=' + m + ']').isVisible()); ok('Samsung (émulation) : police à 200 %, sans débordement horizontal'); await ctx.close(); }
  // Charge : 1 500 et 5 000 établissements fictifs (mesures avant/après)
  for (const n of [1500, 5000]) { const { ctx, p, err } = await ouvrir(PC, '/bureau/world/world.html?jeu=' + n); await p.waitForSelector('.w-grappe');
    const rendu0 = Number(await p.evaluate(() => document.body.dataset.rendu)); const bo = await p.locator('#w-svg').boundingBox();
    const t0 = Date.now(); for (let i = 0; i < 30; i++) { await p.mouse.move(bo.x + 300, bo.y + 200); await p.mouse.down(); await p.mouse.move(bo.x + 300 + (i % 2 ? 40 : -40), bo.y + 200 + 10); await p.mouse.up(); } const panMs = (Date.now() - t0) / 30;
    const t1 = Date.now(); for (let i = 0; i < 10; i++) { await p.click('#w-plus'); await p.click('#w-moins'); } const zoomMs = (Date.now() - t1) / 20;
    const tm = Number(await p.evaluate(() => document.body.dataset.tmodele)), tas = await p.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
    assert.ok(rendu0 < 150, 'premier rendu ' + rendu0 + ' ms'); assert.ok(panMs < 200, 'déplacement ' + panMs); assert.ok(zoomMs < 250, 'zoom ' + zoomMs); assert.deepEqual(err, []);
    mesures.pages['world-' + n] = { etablissements: n, modeleMs: tm, premierRenduMs: rendu0, deplacementMoyenMs: Math.round(panMs), zoomMoyenMs: Math.round(zoomMs), tasMo: tas, groupes: Number(await p.evaluate(() => document.body.dataset.groupes)) };
    ok('Charge ' + n + ' établissements : rendu ' + rendu0 + ' ms, déplacement ' + Math.round(panMs) + ' ms, zoom ' + Math.round(zoomMs) + ' ms'); await ctx.close(); }
  // Connexion faible (3G lente) : la page reste utilisable, sans ressource externe ; comparaison avec la carte classique du Bureau
  for (const [cle, url] of [['bureau-classique', '/bureau/index.html'], ['world', '/bureau/world/world.html']]) { const ctx = await nav.newContext(SAM), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50000, uploadThroughput: 25000 });
    const t0 = Date.now(); await p.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 120000 }); if (cle === 'world') await p.waitForSelector('body[data-pret="1"]', { timeout: 120000 }); const ms = Date.now() - t0;
    const tas = await p.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null)); mesures.pages[cle + '-3g-lente'] = { chargementMs: ms, tasMo: tas }; ok('Connexion faible (3G lente) : ' + cle + ' chargé en ' + ms + ' ms'); await ctx.close(); }
  // Captures « avant » : carte classique du Bureau et Ville isolée existante
  if (CAP) { for (const [court, opts] of [['samsung', SAM], ['pc', PC]]) { const a = await nav.newContext(opts), p = await a.newPage(); await p.goto(base + '/bureau/index.html'); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(SORTIE, 'captures', 'avant-' + court + '-bureau.png') }); await p.goto(base + '/bureau/ville/demo-commune.html'); await p.waitForTimeout(800); await p.screenshot({ path: path.join(SORTIE, 'captures', 'avant-' + court + '-ville.png') }); await a.close(); }
    fs.writeFileSync(path.join(SORTIE, 'mesures.json'), JSON.stringify(mesures, null, 2)); }
  await nav.close(); serveur.close(); console.log('\n' + resultats.length + ' vérifications réussies (émulation Chromium, données fictives).');
})().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
