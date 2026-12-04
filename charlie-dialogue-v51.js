'use strict';
// Dialogue métier déterministe en lecture seule. Détection locale, aucun historique envoyé ou persisté.
(function (racine) {
  const clean = (x, max = 180) => typeof x === 'string' ? x.trim().slice(0, max) : '';
  const norm = x => clean(x, 500).normalize('NFD').replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const iso = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T12:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
  };
  const court = d => iso(d) ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
  const euro = c => new Intl.NumberFormat('fr-FR', {style:'currency',currency:'EUR'}).format(c / 100);
  const elts = v => Array.isArray(v) ? v : [];
  const hms = v => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
  const id = v => /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  const aide = 'Je peux lire ta tournée, les adresses et visites de tes garages, tes relances, ton chiffre facturé, le portefeuille et le briefing Airtable. Exemple : « Quel est mon prochain garage ? »';
  function lireJour(question, n, auj) {
    const m = question.match(/\b(\d{4}-\d{2}-\d{2})\b|\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
    if (m) {
      const d = m[1] || (m[4] || auj.slice(0, 4)) + '-' + m[3].padStart(2, '0') + '-' + m[2].padStart(2, '0');
      return iso(d) ? { date:d } : { invalide:true };
    }
    const decalage = /\bapres demain\b/.test(n) ? 2 : /\bavant hier\b/.test(n) ? -2 :
      /\bdemain\b/.test(n) ? 1 : /\bhier\b/.test(n) ? -1 : /\baujourd hui\b/.test(n) ? 0 : null;
    if (decalage !== null && iso(auj)) {
      const j = new Date(auj + 'T12:00:00Z');
      j.setUTCDate(j.getUTCDate() + decalage);
      return { date:j.toISOString().slice(0, 10) };
    }
    if (/\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|il y a|semaine (?:prochaine|derniere)|mois (?:dernier|prochain)|(?:pour|le) (?:[0-9]{1,2}) (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre))\b/.test(n)) return { imprécise:true };
    return {};
  }
  function garageNomme(n, clients) {
    const matches = elts(clients).map(c => ({ c, nom:norm(c.nom) })).filter(x => x.nom.length >= 2 && (' ' + n + ' ').includes(' ' + x.nom + ' '));
    if (!matches.length) return {};
    const max = Math.max(...matches.map(x => x.nom.length));
    const meilleurs = matches.filter(x => x.nom.length === max);
    return meilleurs.length === 1 ? { fiche:meilleurs[0].c } : { ambigue:true };
  }
  const reponse = (texte, source = '', garage = null) => ({ texte, source, garage:id(garage) });
  function detailsPlan(s, jour) {
    const t = s.tournee, std = s.tournees && s.tournees[jour], clients = new Map(elts(s.clients).map(c => [id(c.id), c]));
    // Une tournée habituelle non créée par CHARLIE est prioritaire sur une éventuelle ancienne proposition locale.
    if (std && !std.charlie && Array.isArray(std.ids)) {
      const preuves = std.res || {};
      return { tous:std.ids.flatMap(k => {
        const c = clients.get(id(k)); return c ? [{ garageId:id(k), nom:c.nom, debut:hms((std.rdv || {})[k]), rdv:!!hms((std.rdv || {})[k]), fait:!!preuves[k] || !!std.termine }] : [];
      }), source:'Tournée habituelle du téléphone' };
    }
    if (t && t.jour === jour && t.plan && t.plan.valideLe && Array.isArray(t.plan.ordre)) {
      const faits = new Set(elts(t.faits).concat(elts(t.retires)).map(id));
      return { tous:t.plan.ordre.flatMap(l => {
        const k = id(l.garageId), c = clients.get(k);
        return c ? [{ garageId:k, nom:c.nom, debut:hms(l.debut), rdv:!!l.rdv, fait:faits.has(k) || !!(std && ((std.res || {})[k] || std.termine)) }] : [];
      }), source:'Tournée CHARLIE validée sur ce téléphone' };
    }
    if (std && Array.isArray(std.ids)) return detailsPlan({...s, tournees:{[jour]:{...std,charlie:false}}},jour);
    return null;
  }
  async function lireBriefing(fetchImpl = globalThis.fetch, signalExterne) {
    try {
      const delai = AbortSignal.timeout(15500);
      const signal = signalExterne ? AbortSignal.any([signalExterne, delai]) : delai;
      const r = await fetchImpl('/api/charlie/briefing', { method:'GET', credentials:'same-origin', mode:'same-origin', redirect:'error', cache:'no-store', signal, headers:{Accept:'application/json'} });
      if (!r.ok || !/^application\/json(?:;|$)/i.test(r.headers.get('Content-Type') || '')) return null;
      const lecteur = r.body.getReader(), d = new TextDecoder(); let str = '', n = 0;
      for (;;) {
        const x = await lecteur.read();
        if (x.done) break;
        n += x.value.length;
        if (n > 64000) { lecteur.cancel().catch(() => {}); return null; }
        str += d.decode(x.value, {stream:true});
      }
      const b = JSON.parse(str + d.decode());
      if (b.source !== 'Airtable' || clean(b.luA, 40) !== b.luA || !Number.isFinite(Date.parse(b.luA)) ||
          !Array.isArray(b.opportunites) || b.opportunites.length > 100) return null;
      const opportunites = b.opportunites.flatMap(o => {
        if (!o || !clean(o.nom) || !clean(o.etape, 100)) return [];
        return [{ nom:clean(o.nom), compte:clean(o.compte), etape:clean(o.etape, 100), prochaineAction:clean(o.prochaineAction, 320) }];
      });
      if (opportunites.length !== b.opportunites.length) return null;
      return { source:'Airtable', luA:b.luA, opportunites, importe:b.finances && typeof b.finances.importe === 'boolean' ? b.finances.importe : null };
    } catch (_) { return null; }
  }
  const portefeuilleAPI = typeof module==='object'&&module.exports ?
    require('./charlie-portefeuille-v51.js') : racine.CharliePortefeuille;
  function creer({ lireLocal, briefing = () => Promise.resolve(null), portefeuille = () => Promise.resolve(null) }) {
    let garageCourant = null, jourCourant = null, intention = null;
    async function demander(question, signal) {
      const q = clean(question, 500), n = norm(q).replace(/^(?:dis )?charlie(?: |$)/, '');
      if (!n) return reponse(aide);
      if (/\b(envoie|envoyer|annule|annuler|efface|effacer|supprime|supprimer|modifie|modifier|enregistre|enregistrer|declenche|appelle|commande le|passe commande|valide|valider)\b/.test(n))
        return reponse('Je ne fais que consulter dans cette conversation. Pour enregistrer une visite ou modifier la tournée, utilise les boutons de la tournée.');
      if (signal && signal.aborted) return null;
      const motsPortefeuille=/\bportefeuille\b/.test(n);
      const suiviPortefeuille=intention==='portefeuille'&&/^(?:et )?(?:(?:pour|en|sur) )?(?:(?:le|mon) )?(?:mois de )?(?:decembre|20\d{2})(?: |$)/.test(n);
      if (motsPortefeuille||suiviPortefeuille) {
        intention='portefeuille';
        const p=await portefeuille(signal);
        if(signal?.aborted)return null;
        if(!p||!portefeuilleAPI)return reponse('Je ne peux pas lire le relevé du portefeuille en ce moment. Je ne le remplace pas par les factures de ce téléphone.');
        const periodes=n.match(/\b20\d{2}\b/g)||[];
        const unique=periodes.length===1&&!/\b(?:depuis|a aujourd hui|jusqu)\b/.test(n)?Number(periodes[0]):null;
        const options={decembreSeul:/\bdecembre\b/.test(n),anneeDemandee:unique};
        return reponse(portefeuilleAPI.afficher(p,options).join('\n'),portefeuilleAPI.SOURCE);
      }
      const demandeBriefing = /\b(airtable|briefing|opportunites?|offres a preparer)\b/.test(n) ||
        (intention === 'briefing' && /^(?:et )?(?:les )?(?:offres?|relances?|actions?)(?: |$)/.test(n));
      if (demandeBriefing) {
        intention = 'briefing';
        const b = await briefing(signal);
        if (signal && signal.aborted) return null;
        if (!b) return reponse('Je n’ai pas pu lire le briefing Airtable. Je ne peux pas confirmer les opportunités actuelles. Ta tournée sur ce téléphone reste disponible.');
        const offres = /\boffres?\b/.test(n), relances = /\brelances?\b/.test(n), actions = /\bactions?\b/.test(n);
        const liste = offres ? b.opportunites.filter(o => /\boffres?\b/.test(norm(o.etape + ' ' + o.prochaineAction))) :
          relances ? b.opportunites.filter(o => /\brelanc/.test(norm(o.prochaineAction))) :
          actions ? b.opportunites.filter(o => o.prochaineAction) : b.opportunites;
        const lignes = liste.slice(0, 8).map(o => o.nom + ' (' + o.etape + ')' + (o.prochaineAction ? ' : ' + o.prochaineAction : ''));
        const titre = liste.length + (offres ? ' opportunité(s) mentionnant une offre.' :
          relances ? ' opportunité(s) mentionnant une relance.' : actions ? ' opportunité(s) avec une prochaine action.' : ' opportunité(s) relevée(s).');
        const details = lignes.length ? '\n' + lignes.join('\n') + (liste.length > lignes.length ? '\nPremières ' + lignes.length + ' affichées.' : '') : '';
        const finances = b.importe === false ? '\nAucun import EBP indiqué dans ce briefing.' : '';
        return reponse(titre + details + finances, 'Airtable · lu le ' + new Date(b.luA).toLocaleString('fr-FR'));
      }

      const s = await lireLocal();
      if (!s || !iso(s.auj)) return reponse('Les données locales ne sont pas accessibles pour le moment.');
      if (signal && signal.aborted) return null;
      const d = lireJour(q, n, s.auj);
      if (d.invalide) return reponse('Cette date est invalide. Tu peux écrire, par exemple, « le 10/12/2026 ».');
      if (d.imprécise) return reponse('Indique la date, par exemple « le 10/12/2026 ». Je ne veux pas te donner des informations sur le mauvais jour.');
      const reference = garageNomme(n, s.clients);
      if (reference.ambigue) return reponse('Plusieurs fiches portent ce nom. Pour éviter une erreur, ouvre la fiche concernée ou précise un nom unique.');
      const j = d.date || ((/^et\b/.test(n) || !/\b(aujourd hui|demain|hier)\b/.test(n)) && jourCourant) || s.auj;
      const explicite = reference.fiche;
      if (explicite) garageCourant = id(explicite.id);

      const suiteSeule = !!d.date && /^(?:et )?(?:(?:avant |apres )?(?:hier|demain)|aujourd hui|le \d{1,4} \d{1,2}(?: \d{2,4})?)$/.test(n);
      const nPlan = /\b(tournee|planning|prochain(?:e)? (?:garage|client|visite)|a (?:quelle|quel) heure|heure de la visite|rendez vous)\b/.test(n);
      const nAdresse = /\b(adresse|situe|ou se trouve|ou est il|c est ou)\b/.test(n);
      const nVisites = /\b(derniere visite|dernier passage)\b/.test(n);
      const nRelances = /\b(relances?|rappels?|relancer)\b/.test(n);
      const nChiffre = /\b(ca|chiffre d affaires|chiffre facture|facture|facturation|objectif)\b/.test(n);
      const plan = detailsPlan(s, j);
      const fiche = explicite || elts(s.clients).find(c => id(c.id) === garageCourant);
      const autreGarage = !explicite && /\b(?:(?:adresse|visite|passage|rappel|rendez vous) (?:chez|de|du|pour) (?!ce |mon |son |la tournee|demain$|hier$|aujourd hui$)[a-z]{2,}|(?:chez|garage nomme) [a-z]{2,})/.test(n);
      const sourceLocal = 'Fiches garages de ce téléphone';

      if (nAdresse || nVisites || ((nRelances) && fiche && (explicite || /\b(son|sa|ses|ce garage|celui la)\b/.test(n)))) {
        if (!fiche || autreGarage) return reponse('De quel garage parles-tu ? Donne-moi son nom exact, ou demande-moi d’abord ton prochain garage.');
        const k = id(fiche.id), nom = clean(fiche.nom);
        if (nAdresse) {
          intention = 'adresse';
          const adresse = clean(fiche.ent && fiche.ent.adresse, 260), ville = clean(fiche.villeProspection || fiche.ville), cp = clean(fiche.cp || (fiche.ent && fiche.ent.cp), 12);
          return reponse(adresse ? nom + ' : ' + [adresse, [cp, ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') + '.' :
            'Je n’ai pas d’adresse précise enregistrée pour ' + nom + (ville ? '. Commune : ' + ville + '.' : '.'), sourceLocal, k);
        }
        if (nVisites) {
          intention = 'visites';
          const recentes = elts(fiche.visites).filter(v => v && iso(v.date) && v.date <= j)
            .sort((a,b) => b.date.localeCompare(a.date));
          const vue = recentes.find(v => v.res === 'vu');
          return reponse(vue ? 'Dernière visite avec échange notée pour ' + nom + ' : ' + court(vue.date) + '.' :
            'Je ne trouve pas de visite avec échange enregistrée pour ' + nom + ' au ' + court(j) + '.', sourceLocal, k);
        }
        intention = 'relances_fiche';
        return reponse(iso(fiche.rappel) ? 'Rappel enregistré pour ' + nom + ' : ' + court(fiche.rappel) + '.' :
          'Pas de rappel daté dans la fiche de ' + nom + '.', sourceLocal, k);
      }

      if (nPlan || (suiteSeule && intention === 'tournee')) {
        if (autreGarage) return reponse('Je ne retrouve pas ce garage par son nom exact. Donne-moi le nom indiqué sur sa fiche.');
        intention = 'tournee'; jourCourant = j;
        if (!plan) return reponse('Je n’ai pas de tournée validée sur ce téléphone pour le ' + court(j) + '. Une proposition non validée n’est pas un rendez-vous.');
        const nomme = explicite || (n.includes('a quelle heure') ? fiche : null), lieuId = nomme ? id(nomme.id) : null;
        const aFaire = plan.tous.filter(o => !o.fait);
        const arret = lieuId ? plan.tous.find(o => o.garageId === lieuId) : aFaire[0];
        if (!arret) return reponse(lieuId ? clean(nomme.nom) + ' ne figure pas dans la tournée du ' + court(j) + '.' :
          'Aucun arrêt restant dans la tournée du ' + court(j) + '.', plan.source, lieuId);
        garageCourant = arret.garageId;
        const nom = clean(arret.nom), heure = arret.debut ? ' à ' + arret.debut + (arret.rdv ? ' (horaire enregistré)' : ' (estimé)') : ' sans horaire renseigné';
        return reponse((lieuId ? nom + ' est prévu' : 'Prochain arrêt : ' + nom) + heure + ' le ' + court(j) + '.' +
          (!lieuId && aFaire.length > 1 ? ' ' + aFaire.length + ' arrêts restent au planning.' : ''), plan.source, garageCourant);
      }

      if (nRelances || (suiteSeule && intention === 'relances')) {
        intention = 'relances'; jourCourant = j;
        const dus = elts(s.clients).filter(c => iso(c.rappel) && c.rappel <= j).sort((a,b) => a.rappel.localeCompare(b.rappel));
        return reponse(dus.length ? dus.length + ' rappel(s) daté(s) au ' + court(j) + ' ou avant :\n' +
          dus.slice(0, 5).map(c => clean(c.nom) + ' · ' + court(c.rappel)).join('\n') +
          (dus.length > 5 ? '\nLes cinq premiers sont affichés.' : '') :
          'Aucun rappel daté au ' + court(j) + ' ou avant dans les fiches de ce téléphone.', sourceLocal);
      }

      if (nChiffre || (suiteSeule && intention === 'factures')) {
        if (fiche && (explicite || /\b(son|sa|ce garage)\b/.test(n))) return reponse('Je n’ai pas de total facturé par garage suffisamment vérifié dans ce dialogue. Je peux donner le total des pièces du mois enregistrées sur ce téléphone.');
        intention = 'factures'; jourCourant = j;
        const mois = j.slice(0, 7), f = typeof s.calculerMois === 'function' ? s.calculerMois(mois) : null;
        const objectif = 'L’objectif est 20 000 € HT facturés par mois d’ici fin février 2027.';
        return reponse((f && Number.isSafeInteger(f.totalCents) && f.nFactures + f.nAvoirs > 0 ?
          'Total des pièces locales datées du mois ' + mois + ' : ' + euro(f.totalCents) + ' HT, avoirs déduits. Ce n’est pas un relevé EBP complet. ' :
          'Aucune facture ni aucun avoir daté du mois ' + mois + ' n’est disponible sur ce téléphone. Je ne peux pas confirmer le chiffre réel. ') + objectif, 'Factures et avoirs enregistrés sur ce téléphone');
      }
      return reponse(aide);
    }
    return { demander };
  }
  function voixLocale(env = globalThis) {
    const langue = 'fr-FR';
    let SR;
    let confirme = false, actif = null, minuterie = null, generationVerification = 0;
    const arreter = () => { if (!actif) return; const r = actif; actif = null; clearTimeout(minuterie); try { r.abort(); } catch (_) {} };
    function annulerVerification() { ++generationVerification; }
    async function verifier() {
      const generation = ++generationVerification;
      confirme = false;
      try {
        const reconnaissance = env.SpeechRecognition || env.webkitSpeechRecognition;
        if (env.isSecureContext === false || !reconnaissance || !reconnaissance.prototype ||
            !('processLocally' in reconnaissance.prototype) || typeof reconnaissance.available !== 'function') return false;
        const locale = (await reconnaissance.available({langs:[langue],processLocally:true})) === 'available';
        if (generation !== generationVerification) return false;
        SR = reconnaissance; confirme = locale;
      } catch (_) { return false; /* aucun repli sur un service en ligne */ }
      return confirme;
    }
    function ecouter({recu, termine, erreur}) {
      if (!confirme || actif) return false;
      let r;
      try {
        r = new SR();
        r.processLocally = true;
        if (r.processLocally !== true) return false;
        r.lang = langue; r.continuous = false; r.interimResults = false;
        const nettoyer = () => { if (actif !== r) return false; actif = null; clearTimeout(minuterie); return true; };
        r.onresult = e => {
          if (actif !== r) return;
          const transcript = Array.from(e.results || []).filter(a => a && a.isFinal && a[0])
            .map(a => clean(a[0].transcript,500)).join(' ');
          if (transcript) recu(clean(transcript,500));
        };
        r.onend = () => { if (nettoyer()) termine(); };
        r.onerror = () => { if (nettoyer()) erreur(); };
        actif = r;
        minuterie = setTimeout(() => { if (actif === r) { arreter(); termine(); } }, 12000);
        r.start();
        return true;
      } catch (_) {
        arreter();
        return false;
      }
    }
    function selectionnerVoix() {
      try {
        const voix = env.speechSynthesis?.getVoices()?.filter(v => v.localService === true && /^fr(?:[-_]|$)/i.test(v.lang)) || [];
        return voix.find(v => /^fr[-_]fr$/i.test(v.lang)) || voix[0] || null;
      } catch (_) { return null; }
    }
    let parole = null;
    function parler(texte, fini = () => {}) {
      const v = selectionnerVoix();
      if (!v || typeof env.SpeechSynthesisUtterance !== 'function' || !texte) return false;
      try {
        const u = new env.SpeechSynthesisUtterance(texte);
        u.voice = v; u.lang = v.lang;
        u.onend = u.onerror = () => { if (parole === u) { parole = null; fini(); } };
        parole = u; env.speechSynthesis.speak(u); return true;
      } catch (_) { parole = null; return false; }
    }
    const arreterLecture = () => { if (parole) { parole = null; try { env.speechSynthesis.cancel(); } catch (_) {} } };
    const terminerEcoute = () => { if (!actif) return false; try { actif.stop(); return true; } catch (_) { arreter(); return false; } };
    return { verifier, annulerVerification, ecouter, arreter, terminerEcoute, parler, arreterLecture, selectionnerVoix };
  }
  const api = { creer, lireBriefing, voixLocale };
  if (typeof module === 'object' && module.exports) module.exports = api; else racine.CharlieDialogue = api;
})(typeof window !== 'undefined' ? window : globalThis);
