'use strict';
/* La feuille distante contient uniquement les informations de planification nécessaires.
   Pas de jeton côté navigateur, pas d'écriture réseau, pas de suivi sur les autres écrans. */
(function (racine) {
  function normaliser(jour, reponse) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour) || !reponse || (reponse.jour || reponse.date) !== jour ||
        !Array.isArray(reponse.garages) || reponse.garages.length > 100) return null;
    const texte = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
    const garages = reponse.garages.map(x => texte(x, 160));
    if (garages.some(x => !x)) return null;
    const heures = Object.fromEntries(garages.flatMap(nom => {
      const h = Object.hasOwn(reponse.heures || {}, nom) && reponse.heures[nom];
      return typeof h === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h) ? [[nom, h]] : [];
    }));
    // La concordance d’identité est vérifiée par le serveur propriétaire. Ne jamais
    // rapprocher ici le planning et des fiches locales par nom ou par ville.
    const details = Array.isArray(reponse.arrets) && reponse.arrets.length === garages.length ? reponse.arrets : [];
    const arrets = garages.map((nom, i) => {
      const row = details[i];
      if (!row || typeof row !== 'object' || texte(row.nom, 160) !== nom) return null;
      const adresse = texte(row.adresse, 220), codePostal = texte(row.codePostal, 10), ville = texte(row.ville, 100);
      const {lat,lng} = row;
      const point = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 && Math.abs(lng)<=180 &&
        !(lat===0 && lng===0) ? {lat,lng} : {};
      return {nom, adresse, codePostal, ville, ...point, action:texte(row.action, 260)};
    });
    return { date: jour, garages, heures, ...(details.length ? {arrets} : {}), zone: texte(reponse.zone, 32),
      statut: texte(reponse.statut, 120), alertes: (Array.isArray(reponse.alertes) ? reponse.alertes : [])
        .slice(0, 20).map(x => texte(x, 220)).filter(Boolean) };
  }
  async function lire(jour, fetchImpl = globalThis.fetch, signalExterne) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return { etat: 'invalide' };
    let r;
    try {
      r = await fetchImpl('/api/tournee/laurent/' + jour, { cache: 'no-store', credentials: 'same-origin',
        mode: 'same-origin', redirect: 'manual', signal: signalExterne ? AbortSignal.any([signalExterne,AbortSignal.timeout(13500)]) : AbortSignal.timeout(13500), headers: { Accept: 'application/json' } });
    } catch (e) { return { etat: 'indisponible' }; }
    if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { etat: 'invalide' };
    if (r.status >= 500) return { etat: 'indisponible' };
    if (r.status === 401 || r.status === 403) return { etat: 'acces_refuse' };
    if (r.status === 404) return { etat: 'absente' };
    if (r.status === 409) return { etat: 'conflit' };
    if (!r.ok || !/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type') || '')) return { etat: 'invalide' };
    try {
      const lecteur = r.body.getReader(), chunks = []; let taille = 0;
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        taille += value.byteLength;
        if (taille > 32000) { lecteur.cancel().catch(() => {}); return { etat: 'invalide' }; }
        chunks.push(value);
      }
      const octets = new Uint8Array(taille); let pos = 0;
      for (const chunk of chunks) { octets.set(chunk, pos); pos += chunk.byteLength; }
      const feuille = normaliser(jour, JSON.parse(new TextDecoder().decode(octets)));
      return feuille ? { etat: 'ok', feuille } : { etat: 'invalide' };
    } catch (e) { return { etat: 'invalide' }; }
  }
  const api = { normaliser, lire };
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.CharlieLaurent = api;
})(typeof window !== 'undefined' ? window : globalThis);
