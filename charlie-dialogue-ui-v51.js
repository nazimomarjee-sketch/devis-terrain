'use strict';
(function (racine) {
  function panneau({ h, lireLocal, actif, avantAudio = () => {}, voix = racine.CharlieDialogue.voixLocale(), lireAirtable, lirePortefeuille, lireMatin, lireLaurent, ouvrirMatin }) {
    const D = racine.CharlieDialogue;
    voix = racine.CharlieVoixPack?.controller(voix) || voix;
    let ouvert = false, chargement = false, qualification = null, verification = false, ecoute = false, lecture = false;
    let derniere = '', controle = null, dialogue = creer(), lignes = [], generationAudio = 0, dialoguePrive = false;
    function creer() {
      const prive=(fn,signal)=>fn?fn(signal,()=>{dialoguePrive=true;}):Promise.resolve(null);
      return D.creer({lireLocal,briefing:signal=>prive(lireAirtable,signal),portefeuille:signal=>prive(lirePortefeuille,signal),matin:signal=>prive(lireMatin,signal),laurent:(date,signal)=>prive((s,m)=>lireLaurent?.(date,s,m),signal)});
    }
    function purgerPrive() { if(dialoguePrive)fermer(false); }

    const champ = h('input', { id:'charlie-question', type:'text', maxlength:500, autocomplete:'off',
      placeholder:'Mon briefing de ce matin', autocapitalize:'sentences', spellcheck:false, enterkeyhint:'send' });
    const fil = h('div', { class:'charlie-dialogue-fil', role:'log', 'aria-live':'polite', 'aria-label':'Conversation' });
    const statut = h('p', { class:'mut', role:'status' });
    const attente = h('p', { class:'mut', role:'status', hidden:true }, 'CHARLIE consulte…');
    const bouton = (lib, action, classe = 'sec') => h('button', { type:'button', class:'btn charlie-dialogue-b ' + classe, onclick:action }, lib);
    const envoyer = h('button', { type:'submit', class:'btn charlie-dialogue-b' }, 'Envoyer');
    const micro = bouton('Vérifier le micro local', actionMicro);
    const hautParleur = bouton('Écouter la réponse', actionLecture);
    const vider = bouton('Effacer la conversation locale', () => fermer(false));
    const fermerBouton = bouton('Fermer la conversation', () => { fermer(); entree.focus(); });
    const packStatut = h('p', { class:'mut', role:'status' });
    const packVoix = bouton('Charger la voix française locale (1,1 Mo)', installerPack);
    const documentsVoix = () => h('details', {},
      h('summary', {}, 'Licence et sources eSpeak NG'),
      ...Object.entries(racine.ODICOLOR_PWA?.voixFR || {})
        .filter(([,e]) => e.famille === 'tts-legal')
        .map(([nom,e]) => h('div', {}, h('a', {href:e.chemin,download:nom}, nom))));
    const packOptions = voix.installer ? h('details', {},
      h('summary', {}, 'Lecture vocale locale facultative'),
      h('p', {class:'mut'}, 'Pour écouter les réponses sans envoyer le texte à un fournisseur. Ce téléchargement n’active pas le micro. Si le micro local du navigateur est indisponible, tu peux écrire ou utiliser la dictée de ton clavier si elle fonctionne hors connexion.'),
      packVoix, packStatut, documentsVoix()) : null;
    const reglagesAudio = h('section', { class:'charlie-dialogue-reglages', 'aria-label':'Voix et historique de CHARLIE' },
      h('h3', {}, 'Voix et historique'),
      h('div', { class:'charlie-dialogue-actions' }, micro, hautParleur), statut, packOptions,
      h('div', { class:'charlie-dialogue-actions' }, vider, fermerBouton));
    const audioVisible = () => actif() && reglagesAudio.isConnected && reglagesAudio.closest('details')?.open;
    const formulaire = h('form', { class:'charlie-dialogue-form', onsubmit:e => { e.preventDefault(); demander(champ.value); } },
      h('label', { for:'charlie-question' }, 'Ta question'), champ, envoyer);
    const contenu = h('section', { id:'charlie-dialogue-contenu', class:'carte charlie-dialogue-carte', 'aria-label':'Parler à CHARLIE', hidden:true },
      h('h2', {}, 'Parler à CHARLIE'), fil, attente, formulaire);
    const entree = bouton('Parler à CHARLIE', ouvrir, 'gros');
    entree.setAttribute('aria-controls', contenu.id);
    entree.setAttribute('aria-expanded', 'false');
    const zone = h('div', { class:'charlie-dialogue' }, entree, contenu);
    function maj() {
      entree.setAttribute('aria-expanded', String(ouvert));
      contenu.hidden = !ouvert;
      fil.setAttribute('aria-busy', String(chargement));
      attente.hidden = !chargement;
      vider.disabled = fermerBouton.disabled = !ouvert;
      envoyer.disabled = chargement || ecoute;
      champ.disabled = ecoute;
      packVoix.disabled = verification || ecoute || lecture || chargement;
      micro.disabled = qualification === false || verification || chargement || lecture;
      hautParleur.disabled = !derniere || ecoute || !voix.selectionnerVoix();
      micro.textContent = ecoute ? 'Arrêter le micro' : qualification === true ? 'Parler' : 'Vérifier le micro local';
      hautParleur.textContent = lecture ? 'Arrêter la lecture' : 'Écouter la réponse';
      statut.textContent = ecoute ? 'Écoute locale…' : chargement ? 'CHARLIE consulte les données…' :
        lecture ? 'Lecture locale…' : verification ? 'Vérification du micro local français…' :
        qualification === false ? 'Micro local français indisponible : utilise le clavier.' :
        derniere && !voix.selectionnerVoix() ? 'Lecture locale française indisponible. Les réponses restent lisibles.' : '';
    }
    const changeVoix = () => { if (ouvert) maj(); };
    function ouvrir() {
      if (ouvert) return fermer();
      if (!actif()) return;
      ouvert = true;
      racine.speechSynthesis?.addEventListener?.('voiceschanged', changeVoix);
      maj();
    }
    function fermer(fermeture = true) {
      controle?.abort(); controle = null;
      interrompreAudio(); voix.nettoyer?.(); packStatut.textContent = '';
      if (fermeture) racine.speechSynthesis?.removeEventListener?.('voiceschanged', changeVoix);
      ecoute = lecture = chargement = false;
      dialoguePrive=false; derniere = ''; champ.value = ''; lignes = []; fil.replaceChildren(); dialogue = creer();
      if (fermeture) { ouvert = false; qualification = null; verification = false; }
      maj();
    }
    function rendre() {
      fil.replaceChildren(...lignes.map(l => h('div', { class:'charlie-dialogue-message' },
        h('strong', {}, l.auteur),
        h('p', {}, l.texte),
        l.source ? h('small', { class:'mut' }, 'Source : ' + l.source) : null,
        l.garage ? h('a', { class:'btn sec charlie-dialogue-b', href:'#/client/'+l.garage }, 'Ouvrir cette fiche') : null,
        l.matin && ouvrirMatin ? bouton('Ouvrir ma tournée avec Laurent', ()=>ouvrirMatin(l.dateLaurent)) : null
      )));
    }
    async function demander(question) {
      const q = String(question || '').trim().slice(0, 500);
      if (!q || !ouvert || chargement || !actif()) return;
      voix.arreterLecture(); lecture = false;
      champ.value = '';
      lignes = lignes.slice(-8).concat({ auteur:'Toi', texte:q });
      chargement = true; maj(); rendre();
      const travail = controle = new AbortController();
      let reponse;
      try { reponse = await dialogue.demander(q, travail.signal); }
      catch (_) { reponse = { texte:'Je ne peux pas lire les données demandées pour le moment.' }; }
      if (!ouvert || !actif() || controle !== travail || travail.signal.aborted) return;
      controle = null; chargement = false;
      if (reponse) { derniere = reponse.texte; lignes.push({ auteur:'CHARLIE', ...reponse }); rendre(); }
      maj();
    }
    async function actionMicro() {
      if (!audioVisible() || chargement || verification || qualification === false) return;
      if (!ouvert) ouvrir();
      if (qualification === null) {
        const generation = ++generationAudio;
        verification = true; maj();
        const v = await voix.verifier();
        if (generation !== generationAudio || !ouvert || !audioVisible()) return;
        verification = false; qualification = v; maj();
        return;
      }
      if (ecoute) { if (!voix.terminerEcoute()) { ecoute = false; maj(); } return; }
      avantAudio(); if (!audioVisible()) return;
      ecoute = true; maj();
      let transcription = '';
      if (!voix.ecouter({
        recu:x => { transcription = x; },
        termine:() => { ecoute = false; maj(); if (transcription) demander(transcription); },
        erreur:() => { ecoute = false; qualification = false; maj(); }
      })) { ecoute = false; qualification = false; maj(); }
    }
    async function installerPack() {
      if (!audioVisible() || verification || ecoute || lecture || chargement) return;
      if (!racine.navigator.serviceWorker?.controller) {
        packStatut.textContent = 'Ferme puis rouvre ODICOLOR une fois pour préparer la lecture. Tu peux toujours écrire.';
        return;
      }
      const generation = ++generationAudio;
      verification = true; packStatut.textContent = 'Chargement local en cours…'; maj();
      let valide = false;
      try { valide = await voix.installer?.(); } catch (_) {}
      if (generation !== generationAudio || !audioVisible()) return;
      verification = false;
      packStatut.textContent = valide ? 'Lecture locale prête.' : 'Lecture locale indisponible. Les réponses restent lisibles.';
      maj();
    }
    function actionLecture() {
      if (!ouvert || !audioVisible() || !derniere || ecoute) return;
      if (lecture) { voix.arreterLecture(); lecture = false; maj(); return; }
      avantAudio(); if (!audioVisible()) return;
      lecture = true;
      if (!voix.parler(derniere, () => { lecture = false; maj(); })) lecture = false;
      maj();
    }
    function interrompreAudio() {
      if (verification) packStatut.textContent = '';
      ++generationAudio; voix.annulerVerification(); voix.arreter(); voix.arreterLecture();
      verification = ecoute = lecture = false; maj();
    }
    function suspendre() {
      controle?.abort(); controle = null;
      if (chargement && lignes.at(-1)?.auteur === 'Toi') { lignes.pop(); rendre(); }
      chargement = false;
      interrompreAudio(); voix.nettoyer?.(); packStatut.textContent = ''; maj();
    }
    maj();
    return { zone, reglagesAudio, fermer, interrompreAudio, suspendre, purgerPrive };
  }
  racine.CharlieDialogueUI = { panneau };
})(window);
