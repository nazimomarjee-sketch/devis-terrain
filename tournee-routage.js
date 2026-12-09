'use strict';
/* ODICOLOR — routage routier pour la tournée (OSRM public, gratuit, sans clé ni compte).
 * Autorisé par Nazim (adresses d'entreprises publiques). Contrat de confidentialité :
 *  - seules des COORDONNÉES (lon,lat) quittent l'appareil : jamais de nom, de note, de CA ni d'identifiant client ;
 *  - aucun cookie, aucun référent (credentials omit, referrerPolicy no-referrer) ;
 *  - toute réponse est validée strictement ; en cas d'échec l'appelant retombe sur l'estimation, étiquetée comme telle.
 * Limites assumées : le service public est en « usage raisonnable » sans garantie de disponibilité ; les durées sont des
 * temps de parcours typiques SANS trafic temps réel (le trafic réel exige une clé payante ou le guidage Waze lui-même).
 */
(function (racine) {
  const BASE = 'https://router.project-osrm.org', MAX_POINTS = 60;
  const posOk = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  const cle = (p) => p.lat.toFixed(5) + ',' + p.lng.toFixed(5);
  const coords = (pts) => pts.map((p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
  const erreur = (m) => { throw new Error(m); };

  async function appeler(url, { fetchImpl, delaiMs = 8000 }) {
    if (typeof fetchImpl !== 'function') erreur('Routage non configuré.');
    const ac = typeof AbortController === 'function' ? new AbortController() : null, t = ac && setTimeout(() => ac.abort(), delaiMs);
    try {
      const r = await fetchImpl(url, ac ? { signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' } : {});
      if (!r || !r.ok) erreur('Le service d’itinéraire a répondu ' + (r && r.status));
      return await r.json();
    } catch (e) { throw new Error(e && e.name === 'AbortError' ? 'Le service d’itinéraire ne répond pas (délai dépassé).' : e.message); }
    finally { if (t) clearTimeout(t); }
  }
  const verifierPoints = (pts) => { if (!Array.isArray(pts) || pts.length < 2 || pts.length > MAX_POINTS || !pts.every(posOk)) erreur('Points invalides pour le routage (2 à ' + MAX_POINTS + ' positions).'); };

  /** Matrice de durées (s) et distances (m) entre tous les points. */
  async function matrice(points, opt = {}) {
    verifierPoints(points);
    const j = await appeler((opt.base || BASE).replace(/\/$/, '') + '/table/v1/driving/' + coords(points) + '?annotations=duration,distance', opt), n = points.length;
    const carre = (m) => Array.isArray(m) && m.length === n && m.every((l) => Array.isArray(l) && l.length === n && l.every((x) => Number.isFinite(x) && x >= 0));
    if (!j || j.code !== 'Ok' || !carre(j.durations) || !carre(j.distances)) erreur('Réponse d’itinéraire invalide ou trajet impossible (un point hors route ?).');
    return { durees: j.durations.map((l) => l.map(Math.round)), distances: j.distances.map((l) => l.map(Math.round)), points: points.map((p) => ({ lat: p.lat, lng: p.lng })),
      source: 'ROUTAGE OSRM public (temps typiques, sans trafic temps réel)' };
  }
  /** Fonction de trajet pour le planificateur : { km, s } entre deux positions de la matrice ; null si hors matrice. */
  function trajetDepuis(M) {
    const idx = new Map(M.points.map((p, i) => [cle(p), i]));
    return (a, b) => { const i = idx.get(cle(a)), j = idx.get(cle(b)); if (i == null || j == null) return null; return { km: M.distances[i][j] / 1000, s: M.durees[i][j] }; };
  }
  /** Tracé routier réel entre les points dans l'ordre donné : [[lat,lng],…], km, minutes. */
  async function itineraire(points, opt = {}) {
    verifierPoints(points);
    const j = await appeler((opt.base || BASE).replace(/\/$/, '') + '/route/v1/driving/' + coords(points) + '?overview=full&geometries=geojson&steps=false', opt);
    const r = j && j.code === 'Ok' && Array.isArray(j.routes) && j.routes[0];
    const g = r && r.geometry && r.geometry.type === 'LineString' && Array.isArray(r.geometry.coordinates) ? r.geometry.coordinates : null;
    if (!g || g.length < 2 || g.length > 20000 || !g.every((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180)) erreur('Tracé d’itinéraire invalide.');
    if (!Number.isFinite(r.distance) || !Number.isFinite(r.duration) || r.distance < 0 || r.duration < 0) erreur('Distance d’itinéraire invalide.');
    return { geometrie: g.map((c) => [c[1], c[0]]), km: Math.round(r.distance / 100) / 10, min: Math.round(r.duration / 60), source: 'ROUTAGE OSRM public (temps typiques, sans trafic temps réel)' };
  }
  const API = { BASE, MAX_POINTS, matrice, trajetDepuis, itineraire, cle };
  if (typeof module === 'object' && module.exports) module.exports = API; else racine.TourneeRoutage = API;
})(typeof window !== 'undefined' ? window : globalThis);
