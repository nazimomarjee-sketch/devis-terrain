// Ne rapproche pas des noms à la volée. La liaison privée, vérifiée depuis les
// sources, porte sur le triplet date + rang + libellé original de Laurent.
const court = (v, max) => typeof v === 'string' && v === v.trim() && v.length > 0 &&
  v.length <= max && !/[\x00-\x1f\x7f<>]/.test(v);
export function ajouterArretsVerifies(plan, liaison) {
  if (plan?.statut !== 200 || !Array.isArray(plan.corps?.garages)) return plan;
  const { date, garages } = plan.corps;
  let liste;
  try {
    if (typeof liaison !== 'string' || liaison.length > 12000) return plan;
    const source = JSON.parse(liaison);
    if (!source || typeof source !== 'object' || Array.isArray(source) || !Object.hasOwn(source,date)) return plan;
    liste = source[date];
    if (!Array.isArray(liste) || liste.length !== garages.length) return plan;
  } catch { return plan; }
  // Si Laurent a modifié ou réordonné la tournée, aucune liaison périmée ne sort.
  if (liste.some((a,i) => !a || typeof a !== 'object' || a.nom !== garages[i])) return plan;
  const arrets = liste.map(a => {
    if (!court(a.adresse,180) || !court(a.ville,100) || !/^\d{5}$/.test(a.codePostal)) return null;
    const r = { nom:a.nom, adresse:a.adresse, ville:a.ville, codePostal:a.codePostal };
    // Les coordonnées doivent déjà être attestées ; aucune approximation/géocodage externe ici.
    if (typeof a.lat === 'number' && a.lat >= -90 && a.lat <= 90 &&
        typeof a.lng === 'number' && a.lng >= -180 && a.lng <= 180) {
      r.lat = a.lat; r.lng = a.lng;
    }
    return r;
  });
  return { ...plan, corps:{ ...plan.corps, arrets } };
}
