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
function creerClient({ base, jeton, patVerifie = false, transport = fetch, maintenant = Date.now } = {}) {
  const configure = /^app[A-Za-z0-9]{14}$/.test(base || '') &&
    typeof jeton === 'string' && /^[A-Za-z0-9._-]{20,250}$/.test(jeton);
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
  async function urlTable(id,champs) {
    if (!configure || !/^tbl[A-Za-z0-9]{14}$/.test(id || '')) throw new Error('Lecture désactivée');
    await portee();
    const url = new URL('https://api.airtable.com/v0/' + base + '/' + id);
    for (const champ of champs) url.searchParams.append('fields[]', champ);
    return url;
  }
  async function table(id, { champs, maximum, formule }) {
    const url = await urlTable(id,champs);
    url.searchParams.set('maxRecords', String(maximum));
    if (formule) url.searchParams.set('filterByFormula', formule);
    const retour = await get(url);
    if (!Array.isArray(retour.records) || retour.offset) throw new Error('Réponse incomplète');
    return retour.records;
  }
  async function pageComptes(id,offset) {
    const forme=v=>typeof v==='string'&&/^[A-Za-z0-9._/+=-]{1,160}$/.test(v);
    if(offset!==undefined&&!forme(offset))throw Error('Page non valide');
    const url=await urlTable(id,['Établissement','Ville','Statut compte']);
    url.searchParams.set('pageSize','25');
    url.searchParams.set('sort[0][field]','Établissement');
    if(offset)url.searchParams.set('offset',offset);
    const r=await get(url);
    if(!Array.isArray(r.records)||r.records.length>25||
        (r.offset!==undefined&&(!forme(r.offset)||r.offset===offset||r.records.length===0)))throw Error('Page incomplète');
    return {fiches:r.records,suite:r.offset};
  }
  return { table,pageComptes };
}
function creerPlanning({ table, client, maintenant = Date.now, ...options } = {}) {
  const service = client || creerClient({ ...options, maintenant });
  const cache = new Map(), attente = new Map();
  async function lire(date) {
    try {
      const records = await service.table(table, { champs: CHAMPS, maximum: 2,
        formule: 'AND({Date}, DATETIME_FORMAT({Date}, "YYYY-MM-DD")="' + date + '", LEFT({Tournée}, 10)="Laurent | ")' });
      if (records.length === 0) return json(404, { erreur: 'Aucune tournée Laurent pour cette date.' });
      if (records.length !== 1) return json(409, { erreur: 'Plusieurs tournées pour cette date : planning à vérifier.' });
      const f = records[0]?.fields;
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
const ETAPES_ACTIVES = ['Qualification', 'Audit', 'Démonstration', 'Offre', 'Négociation'];
const CHAMPS_BRIEF = ['Opportunité', 'Établissement', 'Étape', 'Prochaine action'];
const petiteChaine = (x, max) => typeof x === 'string' && x.length <= max ? x.trim() : null;
function creerBriefing({ client, opportunitesId, importsId, maintenant = Date.now }) {
  let cache, attente;
  return async () => {
    if (cache && maintenant() < cache.expire) return cache.reponse;
    if (attente) return attente;
    const reponseIndisponible = () => json(503, { erreur: 'Briefing Airtable indisponible.' });
    attente = (async () => {
      try {
        const [opp, lots] = await Promise.all([
          client.table(opportunitesId, { champs: CHAMPS_BRIEF, maximum: 41,
            formule: 'OR(' + ETAPES_ACTIVES.map(e => '{Étape}="' + e + '"').join(',') + ')' }),
          client.table(importsId, { champs: ['Type export', 'Statut contrôle'], maximum: 1,
            formule: 'AND({Statut contrôle}="Validé",{Type export}="Factures / avoirs")' }).catch(() => null),
        ]);
        if (opp.length > 40) return reponseIndisponible();
        const opportunites = opp.map(r => {
          const f = r.fields;
          const nom = petiteChaine(f?.['Opportunité'], 220), compte = petiteChaine(f?.['Établissement'], 220), etape = f?.['Étape'];
          if (!nom || !compte || !ETAPES_ACTIVES.includes(etape)) throw new Error('Enregistrement incomplet');
          const note = typeof f['Prochaine action'] === 'string' ? f['Prochaine action'].replace(/\s*\[CHARLIE:opp:[a-z0-9-]+\]\s*$/i, '') : null;
          return { nom, compte, etape, prochaineAction: petiteChaine(note, 800) };
        });
        const importe = !lots ? null : lots.length === 0 ? false : lots[0]?.fields?.['Statut contrôle'] === 'Validé' &&
          lots[0]?.fields?.['Type export'] === 'Factures / avoirs' ? true : null;
        const reponse = json(200, { source: 'Airtable', luA: new Date(maintenant()).toISOString(), opportunites, finances: { importe }, objectifCents: 2000000 });
        cache = { reponse, expire: maintenant() + 120000 };
        return reponse;
      } catch { return reponseIndisponible(); }
    })().finally(() => { attente = null; });
    return attente;
  };
}
module.exports = { creerClient, creerPlanning, creerBriefing, dateValide };
