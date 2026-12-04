'use strict';
// Lecture minimale du planning officiel. Aucun jeton ni identifiant réel dans ce dépôt.
const CHAMPS = ['Tournée', 'Date', 'Zone', 'Comptes prévus'];
function dateValide(date) {
  if (!/^20\d\d-\d\d-\d\d$/.test(date)) return false;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}
function json(statut, corps) { return { statut, corps }; }
const indispo = () => json(503, { erreur: 'Planning Airtable indisponible.' });
function creerPlanning({ base, table, jeton, patVerifie = false, transport = fetch, maintenant = Date.now } = {}) {
  const configure = /^app[A-Za-z0-9]{14}$/.test(base || '') && /^tbl[A-Za-z0-9]{14}$/.test(table || '') &&
    typeof jeton === 'string' && /^[A-Za-z0-9._-]{20,250}$/.test(jeton);
  const cache = new Map(), attente = new Map();
  let dernierControle = 0;
  let verification = null;
  async function get(url) {
    const rep = await transport(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + jeton } });
    if (!rep.ok) throw new Error('Lecture indisponible');
    return rep.json();
  }
  async function portee() {
    if (dernierControle && maintenant() - dernierControle < 3600000) return;
    if (verification) return verification;
    verification = (async () => {
      const { id, scopes } = await get('https://api.airtable.com/v0/meta/whoami');
      if (!/^usr[A-Za-z0-9]{14}$/.test(id || '')) throw new Error('Identité non vérifiée');
      // OAuth révèle ses portées ; Airtable ne renvoie pas celles d'un PAT.
      // Un PAT est accepté uniquement s'il a été provisionné et vérifié dans le Developer Hub
      // pour cette seule base avec data.records:read, puis attesté côté serveur.
      const limite = Array.isArray(scopes)
        ? scopes.length === 1 && scopes[0] === 'data.records:read'
        : scopes === undefined && patVerifie === true && /^pat[A-Za-z0-9]+\.[A-Fa-f0-9]{32,}$/.test(jeton);
      if (!limite) throw new Error('Portée non vérifiée');
      dernierControle = maintenant();
    })().finally(() => { verification = null; });
    return verification;
  }
  async function lire(date) {
    try {
      await portee();
      const url = new URL('https://api.airtable.com/v0/' + base + '/' + table);
      for (const champ of CHAMPS) url.searchParams.append('fields[]', champ);
      url.searchParams.set('maxRecords', '2');
      url.searchParams.set('filterByFormula', 'AND({Date}, DATETIME_FORMAT({Date}, "YYYY-MM-DD")="' + date + '", LEFT({Tournée}, 10)="Laurent | ")');
      const d = await get(url);
      if (!Array.isArray(d.records) || d.offset) return indispo();
      if (d.records.length === 0) return json(404, { erreur: 'Aucune tournée Laurent pour cette date.' });
      if (d.records.length !== 1) return json(409, { erreur: 'Plusieurs tournées pour cette date : planning à vérifier.' });
      const f = d.records[0]?.fields;
      if (!f || f.Date !== date || !/^Laurent \| /.test(f['Tournée'] || '') || !/^\d{2}(?:\/\d{2})?$/.test(f.Zone || '') || typeof f['Comptes prévus'] !== 'string') return indispo();
      const lignes = f['Comptes prévus'].split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      if (lignes.length < 1 || lignes.length > 35 || lignes.some((x, i) => !x.startsWith(`${i+1}. `))) return indispo();
      const garages = lignes.map(x => x.replace(/^\d+\. /, '').trim());
      if (garages.some(g => !g || g.length > 180 || /[\x00-\x1f\x7f]/.test(g))) return indispo();
      return json(200, {
        date, zone: f.Zone, garages, statut: 'prévu', source: 'Feuille de Laurent · Airtable',
        luA: new Date(maintenant()).toISOString(),
        alertes: ['Ordre de Laurent. Les passages et horaires ne sont pas confirmés.'],
      });
    } catch { return indispo(); }
  }
  return async date => {
    if (!dateValide(date)) return json(400, { erreur: 'Date invalide.' });
    if (!configure) return indispo();
    const rec = cache.get(date);
    if (rec && maintenant() < rec.expire) return rec.reponse;
    if (attente.has(date)) return attente.get(date);
    if (attente.size >= 3) return indispo();
    const p = lire(date).then(reponse => {
      if (reponse.statut === 200 || reponse.statut === 404) {
        cache.delete(date);
        cache.set(date, { reponse, expire: maintenant() + 120000 });
        if (cache.size > 24) cache.delete(cache.keys().next().value);
      }
      return reponse;
    }).finally(() => attente.delete(date));
    attente.set(date, p);
    return p;
  };
}
module.exports = { creerPlanning, dateValide };
