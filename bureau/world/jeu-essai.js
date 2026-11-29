/* ODICOLOR WORLD — JEU D'ESSAI de charge (≥ 1 000 établissements). DONNÉES ENTIÈREMENT FICTIVES : noms inventés « ... ESSAI n », SIRET inventés ; seules les communes et codes postaux sont réels
   (référentiel officiel). Sert aux tests de performance ; jamais chargé en production, jamais écrit dans une base. */
(function (racine) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const CENTRES = node ? require('../../communes-centres.js') : (typeof ODICOLOR_COMMUNES_CENTRES !== 'undefined' ? ODICOLOR_COMMUNES_CENTRES : racine.ODICOLOR_COMMUNES_CENTRES);
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const J = n => new Date(Date.UTC(2026, 10, 6) - n * 86400000).toISOString().slice(0, 10);
  function generer(n = 1200, graine = 7) {
    const R = mulberry(graine), communes = CENTRES.filter(c => /^(91|92|93|94|95|75|77|78)/.test(c[0]) && c[4]);
    const terrain = [], clientsEbp = [], piecesEbp = [], annuaire = [];
    for (let i = 0; i < n; i++) {
      const c = communes[Math.floor(R() * communes.length)], cp = c[4].split(' ')[0], k = String(i + 1).padStart(5, '0'), t = R(), siret = String(40000000000000 + i * 7);
      if (t < 0.12) { // client EBP : actif, dormant ou compte bloqué
        const code = 'ESSAI-' + k, etat = R();
        clientsEbp.push({ code, nom: 'CLIENT ESSAI ' + k, ville: c[1], cp, statut: 'Actif', famille: R() < 0.7 ? 'Carrosserie' : 'Mécan', bloque: etat > 0.93, siret });
        const jours = etat < 0.6 ? [8, 38, 68] : [110, 140, 170, 200];
        jours.forEach((j, q) => piecesEbp.push({ type: 'commande', no: code + '-' + q, date: J(j + Math.floor(R() * 5)), code, client: 'CLIENT ESSAI ' + k, htCents: 40000 }));
        if (etat < 0.3) piecesEbp.push({ type: 'facture', no: 'FA-' + code, date: '2026-11-0' + (1 + Math.floor(R() * 5)), code, client: 'CLIENT ESSAI ' + k, htCents: 120000 + Math.floor(R() * 90000) });
      } else if (t < 0.5) terrain.push({ id: 100000 + i, nom: 'PROSPECT ESSAI ' + k, ville: c[1], cp, statutCrm: 'prospect', activite: R() < 0.6 ? 'Carrosserie' : 'Mécanique', etape: R() < 0.25 ? 'Visité' : undefined, etapeDate: '2026-11-03' });
      else annuaire.push({ siret, nom: 'ÉTABLISSEMENT ESSAI ' + k, ville: c[1], cp, naf: '45.20A' });
    }
    return { arrete: '2026-11-06', dates: { Terrain: '2026-11-05', SIRENE: '2026-10-20' }, terrain, clientsEbp, piecesEbp, annuaire, airtable: [] };
  }
  const api = { generer };
  if (node) module.exports = api; else racine.JeuEssai = api;
})(typeof self !== 'undefined' ? self : this);
