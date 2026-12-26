import { reboard } from '../core/reboard';
import { MODULES, spec } from '../catalog/modules';
import { coverage, watchRange } from '../core/surveillance';
import type { Placed, Project } from '../core/types';
import { AUDIENCE_LIMITS, computeStats, validate } from '../rules/validate';
import { NUM, amount, eurFmt, norm } from './intent';

const dec = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/*
 * Demandes directes à l'assistant, hors cahier des charges : modifier le parc affiché (retirer,
 * remplacer, corriger), le montrer (vues, visite filmée), l'exporter, l'enregistrer, le renommer, ou
 * poser une question (prix, capacité, erreurs, taille, profondeur, surveillance, modules…).
 */

/** Cible d'une demande : catégorie (`watch`, `slide`, `standalone`, `tower`, `access`), module du catalogue ou sélection. */
export interface Target {
  what: string;
  label: string;
}

export type Command =
  | { kind: 'remove'; target: Target; count: number }
  | { kind: 'replace'; from: Target; to: Target; count: number }
  | { kind: 'fix' }
  /** Placer des marches de remontée là où l'on tombe à l'eau. */
  | { kind: 'steps' }
  | { kind: 'view'; view: 'top' | '3d' | 'play' | 'stop' | 'frame' }
  | { kind: 'export'; format: 'report' | 'csv' | 'png' | 'json' | 'share' | 'anchors-gpx' | 'anchors-kml' | 'anchors-print' }
  | { kind: 'save' }
  /** Écrire un mot avec des modules, lisible vu du ciel. */
  | { kind: 'write'; text: string }
  | { kind: 'rename'; name: string }
  | { kind: 'question'; topic: Topic; module?: string }
  /** Agrandir le parc affiché avec un budget supplémentaire (€ HT). */
  | { kind: 'extend'; budget: number }
  /** Autre disposition avec exactement les mêmes modules. */
  | { kind: 'rearrange' };

type Topic = 'price' | 'capacity' | 'count' | 'rules' | 'size' | 'depth' | 'watch' | 'steps' | 'anchors' | 'list' | 'module' | 'expensive' | 'cheap' | 'audience' | 'time';

const WORD_NUM: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };

/** Reconnaît la cible dans un bout de phrase (« les toboggans », « le Dome », « ceci »…). */
export function findTarget(t: string, selected: string | null): Target | null {
  if (/\b(ceci|ca|cela|celui[- ]ci|celle[- ]ci|ce module|la selection|selectionne)\b/.test(t)) return selected ? { what: `=${selected}`, label: spec(selected).name } : { what: '', label: '' };
  if (/tours? de (garde|guet|surveillance)|postes? de (surveillance|garde)|surveillan|guard ?towers?|miradors?/.test(t)) return { what: 'watch', label: 'postes de surveillance' };
  if (/tobog+ans?|glissades?/.test(t)) return { what: 'slide', label: 'toboggans' };
  if (/modules? autonomes?|autonomes/.test(t)) return { what: 'standalone', label: 'modules autonomes' };
  if (/\btours?\b/.test(t)) return { what: 'tower', label: 'tours' };
  if (/\bacces\b|entrees?|\bsteps?\b/.test(t)) return { what: 'access', label: 'accès' };
  for (const m of [...MODULES].sort((a, b) => b.name.length - a.name.length)) {
    const n = norm(m.name);
    if (n.length >= 3 && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(t)) return { what: m.id, label: m.name };
  }
  if (/trampolines?/.test(t)) {
    const tr = MODULES.find((m) => /trampoline/i.test(m.name));
    if (tr) return { what: tr.id, label: tr.name };
  }
  return null;
}

/** Filtre de modules pour une cible. */
export function matcher(target: Target, selection: Set<string>): (m: Placed) => boolean {
  const w = target.what;
  if (w.startsWith('=')) return (m) => selection.has(m.uid) || (!selection.size && m.type === w.slice(1));
  if (w === 'watch') return (m) => spec(m.type).role === 'watch';
  if (w === 'slide') return (m) => spec(m.type).role === 'terminal' && spec(m.type).zones.some((z) => z.kind === 'slide');
  if (w === 'standalone') return (m) => spec(m.type).role === 'standalone';
  if (w === 'tower') return (m) => spec(m.type).role === 'tower';
  if (w === 'access') return (m) => spec(m.type).role === 'entry';
  return (m) => m.type === w;
}

const countIn = (t: string): number | null => {
  const m = t.match(/\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\b/);
  if (/\b(tous|toutes|les)\b/.test(t)) return 999;
  return m ? Number(m[1]) || WORD_NUM[m[1]] || 1 : null;
};

/**
 * Budget supplémentaire : « pour 20k en plus, quelle nouvelle configuration ? », « avec 50 000 € de plus »,
 * « j'ai 30 000 euros supplémentaires », « si j'ajoute 10k », « rallonge de 15 000 € ». Montant en € HT.
 */
export function parseExtraBudget(text: string): number | null {
  const t = norm(text);
  if (!/de plus|en plus|supplementaire|additionnel|rallonge|si j'ajoute|si je rajoute|si je mets|si j'investis|investir encore|en rab|de rab|budget en hausse/.test(t)) return null;
  const m = t.match(new RegExp(String.raw`${NUM}\s*(k€|k\b|ke\b|keur|mille|m€|millions?)?\s*(?:d'|de )?(€|eur\b|euros?)?`, 'g'));
  for (const raw of m ?? []) {
    const g = raw.match(new RegExp(String.raw`${NUM}\s*(k€|k\b|ke\b|keur|mille|m€|millions?)?\s*(?:d'|de )?(€|eur\b|euros?)?`))!;
    const v = amount(g[1], g[2] ?? '');
    // un montant (unité monétaire ou ≥ 1 000) : « 50 personnes de plus » n'en est pas un
    if (Number.isFinite(v) && (g[2] || g[3] || v >= 1000) && v >= 500) return Math.round(v);
  }
  return null;
}

export function parseCommand(text: string, selected: string | null): Command | null {
  const t = norm(text);
  // ---- écrire un message en modules, vu du ciel
  const wr = text.match(/^\s*(?:peux[- ]tu |tu peux |je (?:veux|voudrais) |j[’']aimerais )?(?:m[’'])?([ée]cri(?:s|re|vez)|dessine[rz]?|trace[rz]?|forme[rz]?)(?:[- ](?:moi|nous))?\s+(?:(?:avec (?:des|les) modules|sur l[’']eau)\s+)?((?:le|la|les|un|des) (?:mots?|messages?|textes?|lettres?|pr[ée]noms?|noms?)\b)?\s*[:«"“]?\s*([^»"”]*)/i);
  if (wr && (/^[ée]cri/i.test(wr[1]) || wr[2])) return { kind: 'write', text: wr[3].replace(/\s+(?:avec (?:des|les) modules|en modules|sur l[’']eau|sur le lac|vus? d(?:u ciel|e haut|['’]en haut))[\s.!]*$/i, '').trim() };
  // ---- budget supplémentaire, autre disposition avec les mêmes modules
  const extra = parseExtraBudget(text);
  if (extra) return { kind: 'extend', budget: extra };
  if (/(memes|meme) modules|reagence|rearrange|reorganise|autre disposition|autre agencement|redispose|meme materiel|sans (rien )?acheter/.test(t) && !/devis/.test(t)) return { kind: 'rearrange' };
  // « les enfants de 6 ans peuvent y aller ? » est une question, pas un changement de public
  if (/\?/.test(text) && /\b(a partir de quel age|quel age|\d+ ans|enfants?|ados?|debutants?|seniors?)\b/.test(t) && /peuvent|peut[- ]on|accessible|adapte|age|aller|autorise|convient/.test(t)) return { kind: 'question', topic: 'audience' };
  // livraison, délais : pas d'information dans l'outil
  if (/(livr|delai|quand (est[- ]ce|sera|pourr)|combien de temps|duree (du |de )?(montage|installation))/.test(t) && !/chrono/.test(t)) return { kind: 'question', topic: 'time' };
  // ---- remplacer « remplace le Dome par un Hop »
  const rep = t.match(/(?:remplace|change|echange|substitue)\s+(.+?)\s+(?:par|avec|contre)\s+(.+)/);
  if (rep) {
    const from = findTarget(rep[1], selected);
    const to = findTarget(rep[2], selected);
    if (from && to && !['watch', 'slide', 'standalone', 'tower', 'access'].includes(to.what)) return { kind: 'replace', from, to: { ...to, what: to.what.replace(/^=/, '') }, count: countIn(rep[1]) ?? 999 };
  }
  // « enlève le module le plus cher »
  const pricey = t.match(/(?:enleve|supprime|retire|vire)\w*\s+(?:le |un )?module (?:le )?(plus|moins) cher/);
  if (pricey) return { kind: 'remove', target: { what: pricey[1] === 'plus' ? '$max' : '$min', label: `module le ${pricey[1]} cher` }, count: 1 };
  // ---- retirer « enlève les toboggans », « supprime 2 tours de garde », « retire ceci »
  const rem = t.match(/(?:enleve|enlever|supprime|supprimer|retire|retirer|vire|efface|moins de|pas de|sans)\s+(.+)/);
  if (rem && !/\b(budget|cher|chere|grand|petit|difficile|facile|boucle|chrono|course)\b/.test(rem[1])) {
    const target = findTarget(rem[1], selected);
    if (target) return { kind: 'remove', target, count: /moins de/.test(t) ? countIn(rem[1]) ?? 1 : countIn(rem[1]) ?? 999 };
  }
  // ---- corriger
  if (/(corrige|repare|resous|regle|enleve|supprime) (les |toutes les )?(erreurs?|problemes?|alertes?)|rends?[- ]le conforme|mets?[- ]le en conformite/.test(t)) return { kind: 'fix' };
  // ---- marches de remontée
  if (/(ajoute|place|mets|pose|installe|optimise|repartis|manque)\w* .*\b(marches?|remontees?|echelles?)\b/.test(t) && !/toboggan|glisse/.test(t)) return { kind: 'steps' };
  // ---- vues
  if (/vue (de )?dessus|vu du ciel|plan (vu )?d'en haut|vue aerienne/.test(t)) return { kind: 'view', view: 'top' };
  if (/vue (3d|en perspective)|en 3d/.test(t) && /montre|passe|affiche|vue/.test(t)) return { kind: 'view', view: '3d' };
  if (/mode play|(lance|montre|regarde)\w* (la |en )?(simulation|animation|video)|fais[- ](les )?(vivre|jouer)|montre[- ]moi (les )?baigneurs|en action|visite/.test(t)) return { kind: 'view', view: 'play' };
  if (/arrete (le mode play|la simulation|l'animation)|stop/.test(t)) return { kind: 'view', view: 'stop' };
  if (/(centre|cadre|recentre|zoom) (la vue|le parc|sur le parc)|montre[- ]moi (tout )?le parc/.test(t)) return { kind: 'view', view: 'frame' };
  // ---- exports
  if (/\b(pdf|devis imprimable|imprime(r)? le (devis|dossier|parc)|dossier( du parc)?)\b/.test(t)) return { kind: 'export', format: 'report' };
  if (/\b(csv|excel|tableur|nomenclature|liste des prix)\b/.test(t)) return { kind: 'export', format: 'csv' };
  if (/capture|screenshot|image du parc|photo du parc/.test(t)) return { kind: 'export', format: 'png' };
  if (/lien de partage|partage(r)? (le|mon) parc|envoie(r)? le lien/.test(t)) return { kind: 'export', format: 'share' };
  if (/\bgpx\b|garmin/.test(t)) return { kind: 'export', format: 'anchors-gpx' };
  if (/\bkml\b|google earth/.test(t)) return { kind: 'export', format: 'anchors-kml' };
  if (/plan d'ancrage|ancrages? gps|coordonnees? des ancrages/.test(t) && /export|telecharge|donne|imprime|fais/.test(t)) return { kind: 'export', format: 'anchors-print' };
  if (/fichier (projet|json)|\bjson\b/.test(t)) return { kind: 'export', format: 'json' };
  // ---- enregistrer, renommer, devis
  if (/^(enregistre|sauvegarde|sauve)\b|enregistre[- ](le|mon) (parc|projet)|sauvegarde[- ](le|mon) (parc|projet)/.test(t)) return { kind: 'save' };
  const nm = text.match(/(?:appelle|nomme|renomme)[- ](?:le parc|mon parc|le projet|le)?\s*(?:en\s+)?[«"']?\s*([^»"']{2,60}?)\s*[»"']?\s*$/i);
  if (nm) return { kind: 'rename', name: nm[1].trim() };
  // ---- questions
  const q = /\?|combien|quel|quelle|quels|quelles|est[- ]ce|c'est quoi|qu'est[- ]ce|explique|dis[- ]moi|montre[- ]moi la liste|liste/.test(t);
  if (q) {
    const mod = findTarget(t, selected);
    if (mod && mod.what && !['watch', 'slide', 'standalone', 'tower', 'access'].includes(mod.what) && /c'est quoi|qu'est[- ]ce|explique|dimensions?|taille|profondeur|prix|combien coute|parle[- ]moi|a quoi sert/.test(t))
      return { kind: 'question', topic: 'module', module: mod.what.replace(/^=/, '') };
    if (/combien (ca|cela|il) (coute|vaut)|prix|cout|budget actuel|montant|tarif/.test(t)) return { kind: 'question', topic: 'price' };
    if (/combien de (personnes|baigneurs|places|enfants)|capacite|accueill/.test(t)) return { kind: 'question', topic: 'capacity' };
    if (/combien de modules|nombre de modules/.test(t)) return { kind: 'question', topic: 'count' };
    if (/erreur|probleme|conforme|regle|securite|alerte|norme/.test(t)) return { kind: 'question', topic: 'rules' };
    if (/taille|dimension|emprise|surface|place (prend|occupe)|encombrement/.test(t)) return { kind: 'question', topic: 'size' };
    if (/profondeur|profond|fond/.test(t)) return { kind: 'question', topic: 'depth' };
    if (/\bmarches?\b|remont(er|e|ee|ees)\b|echelle|sortir de l'eau|tombe a l'eau/.test(t)) return { kind: 'question', topic: 'steps' };
    if (/surveill|sauveteur|maitre[- ]nageur|tour de garde/.test(t)) return { kind: 'question', topic: 'watch' };
    if (/ancrage|lest|chaine|bouee/.test(t)) return { kind: 'question', topic: 'anchors' };
    if (/liste|quels modules|composition|de quoi est compose|inventaire/.test(t)) return { kind: 'question', topic: 'list' };
    if (/plus cher/.test(t)) return { kind: 'question', topic: 'expensive' };
    if (/moins cher/.test(t) && /module/.test(t)) return { kind: 'question', topic: 'cheap' };
    if (/public|age|pour qui|enfants peuvent/.test(t)) return { kind: 'question', topic: 'audience' };
    if (/delai|temps d'installation|combien de temps|installer|montage/.test(t)) return { kind: 'question', topic: 'time' };
  }
  return null;
}

/** Réponse factuelle à une question sur le parc affiché. */
export function answer(topic: Topic, project: Project, module?: string): string[] {
  const mods = project.modules;
  if (topic === 'module' && module) {
    const s = spec(module);
    const n = mods.filter((m) => m.type === module).length;
    return [
      `${s.name} : ${s.desc}`,
      `${dec(s.L)} × ${dec(s.W)} m, hauteur ${dec(s.H)} m, profondeur minimale ${dec(s.depth)} m, ${s.role === 'watch' ? `poste de surveillance (portée ${watchRange(s)} m)` : `${s.cap} personnes`}, difficulté ${s.diff}/5, ${eurFmt(s.price)} HT.`,
      n ? `Il y en a ${n} dans votre parc.` : 'Il n’y en a pas dans votre parc : « ajoute un ' + s.name + ' » pour l’ajouter.',
    ];
  }
  if (!mods.length) return ['Il n’y a pas encore de parc affiché : décrivez votre projet ou cliquez « Proposer un parc ».'];
  const st = computeStats(project);
  const issues = validate(project);
  const errs = issues.filter((i) => i.level === 'error');
  const warns = issues.filter((i) => i.level === 'warning');
  const counts = new Map<string, number>();
  for (const m of mods) counts.set(m.type, (counts.get(m.type) ?? 0) + 1);
  switch (topic) {
    case 'price':
      return [`Le parc est estimé à ${eurFmt(st.total)} HT : ${eurFmt(st.price)} de modules et ${eurFmt(st.accessoriesPrice)} de produits à prévoir (${st.anchors} ancrages, ${st.buoys} bouées, ${st.lifejackets} gilets).`, 'C’est une estimation, produits à prévoir compris.'];
    case 'capacity':
      return [`Le parc accueille ${st.capacity} personnes en même temps, sur ${st.modules} modules.`];
    case 'count':
      return [`${st.modules} modules, dont ${st.watchPosts} poste${st.watchPosts > 1 ? 's' : ''} de surveillance et ${st.accesses} accès.`];
    case 'rules':
      if (!errs.length && !warns.length) return ['Le parc est conforme : aucune erreur ni alerte.'];
      return [
        `${errs.length} erreur${errs.length > 1 ? 's' : ''} et ${warns.length} alerte${warns.length > 1 ? 's' : ''} :`,
        ...[...errs, ...warns].slice(0, 5).map((i) => `• ${i.message}`),
        ...(errs.length ? ['Dites « corrige les erreurs » et je m’en occupe.'] : []),
      ];
    case 'size':
      return [`Le parc occupe ${Math.round(st.footprint.w)} × ${Math.round(st.footprint.d)} m (${Math.round(st.area)} m² de modules), sur un plan d’eau de ${dec(project.site.length)} × ${dec(project.site.width)} m.`];
    case 'depth': {
      const deepest = [...mods].sort((a, b) => spec(b.type).depth - spec(a.type).depth)[0];
      return [`Le module le plus exigeant demande ${dec(spec(deepest.type).depth)} m de profondeur (${spec(deepest.type).name}) ; votre plan d’eau fait ${dec(project.site.depth)} m.`];
    }
    case 'steps': {
      const r = reboard(mods, project.site);
      return [
        `${st.steps} marche${st.steps > 1 ? 's' : ''} de remontée : depuis l’eau, on en rejoint une en ${Math.round(r.mean)} m de nage en moyenne, ${Math.round(r.worst)} m au plus.`,
        ...(r.closed.length ? [`${r.closed.length} eau${r.closed.length > 1 ? 'x' : ''} fermée${r.closed.length > 1 ? 's' : ''} par une boucle n’en ${r.closed.length > 1 ? 'ont' : 'a'} aucune : dites « place des marches » et je m’en occupe.`] : []),
        'Elles sont sous l’eau : les repères turquoise montrent où elles se trouvent.',
      ];
    }
    case 'watch': {
      if (project.site.kind === 'pool') return ['En piscine, pas de tour de garde : le sauveteur surveille depuis la plage du bassin.'];
      const cov = coverage(mods);
      const need = Math.ceil(st.capacity / 50);
      return [`${st.watchPosts} poste${st.watchPosts > 1 ? 's' : ''} de surveillance pour ${st.capacity} baigneurs (${need} recommandé${need > 1 ? 's' : ''}, un pour 50), qui voient ${Math.round(cov.ratio * 100)} % du parc (objectif 90 %).`, 'Sélectionnez un poste pour voir sa zone et ses angles morts.'];
    }
    case 'anchors':
      return [`${st.anchors} ancrages (lest et chaîne) et ${st.buoys} bouées de balisage.`, project.site.geo ? 'Le plan d’ancrage GPS est disponible dans le menu Exporter.' : 'Pour le plan d’ancrage GPS, placez le parc sur votre vrai lac (carte) ou saisissez sa position.'];
    case 'list':
      return [`Composition (${st.modules} modules) :`, ...[...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `• ${n} × ${spec(id).name}`)];
    case 'expensive': {
      const m = [...counts.keys()].sort((a, b) => spec(b).price - spec(a).price)[0];
      return [`Le module le plus cher est le ${spec(m).name} (${eurFmt(spec(m).price)} HT${counts.get(m)! > 1 ? `, × ${counts.get(m)}` : ''}).`];
    }
    case 'cheap': {
      const m = [...counts.keys()].sort((a, b) => spec(a).price - spec(b).price)[0];
      return [`Le module le moins cher est le ${spec(m).name} (${eurFmt(spec(m).price)} HT).`];
    }
    case 'audience': {
      const maxH = Math.max(...mods.map((m) => spec(m.type).H));
      const maxD = Math.max(...mods.map((m) => spec(m.type).diff));
      return [`Parc réglé pour le public « ${AUDIENCE_LIMITS[project.audience].label} » : module le plus haut ${dec(maxH)} m, difficulté maximale ${maxD}/5.`, project.audience === 'kids' ? 'Le profil « Enfants » correspond à des 6 à 12 ans : 2 m de haut et difficulté 2/5 au plus.' : 'Pour des enfants de 6 à 12 ans, limitez-vous à 2 m de haut et à la difficulté 2/5 : dites « pour des enfants » et j’adapte le parc.', 'L’âge et la taille minimum sont fixés par l’exploitant, selon la notice du fabricant et la réglementation locale. Dites « pour des enfants » ou « pour des familles » pour l’adapter.'];
    }
    case 'time':
      return ['Je n’ai pas cette information : livraison et montage dépendent du site, de la saison et du stock. Votre interlocuteur CDLD vous donnera un planning.'];
  }
  return [];
}
