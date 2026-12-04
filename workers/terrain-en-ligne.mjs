import version from '../pwa-release.json' with {type:'json'};
// Sous /bureau/ le service worker déjà installé laisse passer ces requêtes.
// Ne jamais utiliser le paramètre "odicolor" sur les URLs de cette entrée.
export const CHEMIN_TERRAIN='/bureau/terrain/';
const empreintes=new Map(version.assets.filter(a=>!/^(?:index\.html|recuperation-v47\.html|manifest\.webmanifest)$/.test(a.path))
  .map(a=>[a.path,a.sha256]));
export function selectionEnLigne(path,search){
  if(path===CHEMIN_TERRAIN.slice(0,-1)&&!search)return {redirection:CHEMIN_TERRAIN};
  if(!path.startsWith(CHEMIN_TERRAIN))return null;
  if(path===CHEMIN_TERRAIN&&!search)return {cible:'/index.html',page:true};
  const nom=path.slice(CHEMIN_TERRAIN.length), sha=empreintes.get(nom);
  if(!sha||(search!=='?v='+sha&&(search||!/^.+\.(?:png|webp|woff2)$/.test(nom))))return {refuse:true};
  return {cible:'/'+nom};
}
export function htmlEnLigne(index){
  if(index.length>100000||!/<html lang="fr"/.test(index))throw Error('Shell absent');
  let ressources=0;
  const html=index.replace(/<link rel="manifest" href="manifest\.webmanifest\?odicolor=[a-f0-9]{64}">/,'')
    .replace(/\b(src|href)="([A-Za-z0-9._/-]+)\?odicolor=([a-f0-9]{64})"/g,(_match,att,nom,sha)=>{
      if(empreintes.get(nom)!==sha)throw Error('Ressource hors version');
      ressources++;
      return att+'="'+CHEMIN_TERRAIN+nom+'?v='+sha+'"';
    })
    .replace('<title>Odicolor Solution</title>','<title>Odicolor Solution · En ligne</title>')
    .replace('<span id="etat"','<small data-version-en-ligne="'+version.id.slice(0,12)+'">Version en ligne</small><span id="etat"');
  if(ressources<40||html.includes('?odicolor=')||html.includes('rel="manifest"'))throw Error('Shell incomplet');
  return html;
}
