import { spec } from '../catalog/modules';
import { turnPath } from '../core/turns';
import type { Audience, Placed, Site } from '../core/types';
import { MESSAGE_MAX, writeMessage, type Message, type Style } from '../generator/letters';
import { computeStats } from '../rules/validate';
import { num } from '../io/export';
import { priceText } from './access';
import { icon } from './icons';
import { esc } from './panels';
import './message.css';

/*
 * « Un mot sur l'eau », dans le panneau « Écrire » : on tape un mot, il se compose en modules, vu du ciel. L'aperçu est le plan exact
 * de ce qui sera posé ; le prix et les places suivent à chaque lettre.
 */

export interface MessageHost {
  site: () => Site;
  audience: () => Audience;
  /** Parc déjà en place. */
  modules: () => Placed[];
  write: (m: Message, mode: 'new' | 'add', text: string) => void;
}

/** Ce qu'est un module pour qui joue : une glissade, un jeu, un poste de surveillance ou un passage. */
export type Fun = 'slide' | 'game' | 'watch' | 'way';
const RACES = new Set(['curve', 'cornerswing']); // virages de course : relevés, ou à cordes
const SLIDES = new Set(['slide', 'slope', 'wave', 'mountain', 'actionloop', 'endrise', 'actiontower-xl', 'actiontower-xxl', 'quarterpipe', 'speedslide', 'stepslide']);
export function funOf(type: string): Fun {
  const s = spec(type);
  if (s.role === 'watch') return 'watch';
  if (SLIDES.has(type)) return 'slide';
  return RACES.has(type) || s.role === 'obstacle' || s.role === 'tower' || s.role === 'terminal' ? 'game' : 'way';
}
/** Couleurs du plan : on repère d'un coup d'œil où l'on glisse et où l'on joue. */
const INK: Record<Fun, string> = { slide: '#ff5fa2', game: '#ff9d2e', watch: '#e4383b', way: '#ffe04a' };

/** Plan des modules, vu du ciel (le large en haut). */
export function messagePlan(mods: Placed[], keep: Placed[] = []): string {
  const all = [...mods, ...keep];
  if (!all.length) return '';
  const r = (m: Placed) => Math.hypot(spec(m.type).L, spec(m.type).W) / 2;
  const x0 = Math.min(...all.map((m) => m.x - r(m))) - 2,
    x1 = Math.max(...all.map((m) => m.x + r(m))) + 2,
    z0 = Math.min(...all.map((m) => m.z - r(m))) - 2,
    z1 = Math.max(...all.map((m) => m.z + r(m))) + 2;
  const shape = (m: Placed, fill: string) => {
    const s = spec(m.type);
    const at = `transform="translate(${m.x.toFixed(2)} ${m.z.toFixed(2)}) rotate(${((-m.rot * 180) / Math.PI).toFixed(1)})"`;
    const arc = turnPath(s);
    if (arc) return `<path ${at} d="${arc}" fill="none" stroke="${fill}" stroke-width="2"/>`;
    return `<rect ${at} x="${-s.L / 2}" y="${-s.W / 2}" width="${s.L}" height="${s.W}" rx=".5" fill="${fill}"/>`;
  };
  return `<svg viewBox="${x0.toFixed(1)} ${z0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(z1 - z0).toFixed(1)}" role="img" aria-label="Aperçu du message vu du ciel">${keep.map((m) => shape(m, 'rgba(255,255,255,.28)')).join('')}${mods.map((m) => shape(m, INK[funOf(m.type)])).join('')}</svg>`;
}

const STYLES: [Style, string][] = [
  ['play', 'Toboggans et jeux'],
  ['grand', 'Sensations fortes'],
  ['plain', 'Modules plats'],
];
const IDEAS = ['BONJOUR', 'I ♥ LAC', 'ÉTÉ 2027', 'MERCI', 'SOS'];

export function initMessage(dlg: HTMLElement, host: MessageHost) {
  let text = '';
  let style: Style = 'play';
  let guards = true;
  let mode: 'new' | 'add' = 'new';
  let now: Message | null = null;
  dlg.classList.add('msg');
  dlg.innerHTML = `
    <div class="msg-form">
      <label class="field full">Votre mot<textarea rows="2" maxlength="60" data-a="text" placeholder="BONJOUR" autocapitalize="characters" spellcheck="false"></textarea></label>
      <div class="msg-ideas">${IDEAS.map((i) => `<button type="button" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}<button type="button" data-heart aria-label="Ajouter un cœur">+ ♥</button></div>
      <div class="seg" data-a="style">${STYLES.map(([v, t]) => `<button type="button" aria-pressed="${v === style}" class="${v === style ? 'on' : ''}" data-v="${v}">${t}</button>`).join('')}</div>
      <div class="msg-sky"><div data-a="plan"></div><p data-a="empty">Tapez un mot pour le voir sur l’eau.</p></div>
      <ul class="msg-key" data-a="key" hidden></ul>
      <p class="msg-note" data-a="note" role="status"></p>
      <div class="msg-options">
        <label class="check-pill" data-a="guards"><input type="checkbox" data-o="guards" checked> Ajouter les postes de surveillance</label>
      </div>
      <div class="seg" data-a="mode"><button type="button" class="on" data-v="new">À la place du parc</button><button type="button" data-v="add">À côté du parc</button></div>
    </div>
    <div class="msg-foot"><span class="where" data-a="sum"></span><button class="btn primary" data-a="go">${icon('type', 16)} Écrire sur l’eau</button></div>`;
  const q = <T extends HTMLElement>(a: string) => dlg.querySelector<T>(`[data-a=${a}]`)!;
  const area = q<HTMLTextAreaElement>('text');
  /** Ce dont dépend l'aperçu, en plus du texte : le plan d'eau, le public, la présence d'un parc. */
  let seen = '';
  const around = () => JSON.stringify([host.site(), host.audience(), !!host.modules().length]);
  const draw = () => {
    seen = around();
    const site = host.site(),
      audience = host.audience();
    q('guards').hidden = site.kind === 'pool';
    q('mode').hidden = !host.modules().length;
    text = area.value;
    const empty = !text.trim();
    const keep = mode === 'add' ? host.modules() : [];
    now = empty ? null : writeMessage(text, site, { style, guards, keep, audience });
    const ok = !!now && !now.error;
    q('empty').hidden = !empty;
    q('plan').innerHTML = ok ? messagePlan(now!.modules) : '';
    q<HTMLButtonElement>('go').disabled = !ok;
    const notes: string[] = [];
    if (now?.error) notes.push(now.error);
    if (now?.skipped.length) notes.push(`Signes non disponibles : ${now.skipped.join(' ')}`);
    if (ok && now!.enlarged) notes.push(`Le plan d’eau passe à ${num(now!.site.length)} × ${num(now!.site.width)} m pour accueillir le message.`);
    if (empty) notes.push(`Lettres, chiffres, ! ? . + - et ♥, ${MESSAGE_MAX} signes au plus. Entrée pour passer à la ligne.`);
    q('note').textContent = notes.join(' ');
    q('note').classList.toggle('bad', !!now?.error);
    q('key').hidden = !ok;
    if (ok) {
      const n = (f: Fun) => now!.modules.filter((m) => funOf(m.type) === f).length;
      const some = (k: number, one: string) => `${k} ${one}${k > 1 ? 's' : ''}`;
      q('key').innerHTML = ([['slide', some(n('slide'), 'glissade')], ['game', some(n('game'), 'jeu').replace('jeus', 'jeux')], ['way', 'passages et marches'], ['watch', 'surveillance']] as [Fun, string][])
        .filter(([f]) => n(f))
        .map(([f, t]) => `<li><i style="background:${INK[f]}"></i>${t}</li>`)
        .join('');
      const st = computeStats({ version: 1, name: '', site: now!.site, audience, modules: now!.modules });
      q('sum').innerHTML = `<b>${priceText(st.total)}</b> HT · ${st.modules} modules · ${st.capacity} places · ${num(now!.width, 0)}\u00a0×\u00a0${num(now!.height, 0)}\u00a0m`;
    } else q('sum').textContent = '';
  };
  let timer = 0;
  area.oninput = () => {
    clearTimeout(timer);
    timer = window.setTimeout(draw, 90);
  };
  dlg.querySelectorAll<HTMLElement>('[data-idea]').forEach(
    (b) =>
      (b.onclick = () => {
        area.value = b.dataset.idea!;
        draw();
      }),
  );
  dlg.querySelector<HTMLElement>('[data-heart]')!.onclick = () => {
    area.value = `${area.value.trimEnd()} ♥`.trimStart();
    draw();
    area.focus();
  };
  dlg.querySelectorAll<HTMLInputElement>('[data-o]').forEach(
    (c) =>
      (c.onchange = () => {
        guards = c.checked;
        draw();
      }),
  );
  dlg.querySelectorAll<HTMLElement>('[data-a=style] button').forEach(
    (b) =>
      (b.onclick = () => {
        style = b.dataset.v as Style;
        dlg.querySelectorAll('[data-a=style] button').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        draw();
      }),
  );
  dlg.querySelectorAll<HTMLElement>('[data-a=mode] button').forEach(
    (b) =>
      (b.onclick = () => {
        mode = b.dataset.v as typeof mode;
        dlg.querySelectorAll('[data-a=mode] button').forEach((x) => x.classList.toggle('on', x === b));
        draw();
      }),
  );
  q('go').onclick = () => {
    clearTimeout(timer);
    draw(); // la dernière frappe compte, même si l'aperçu n'a pas eu le temps de suivre
    if (!now || now.error) return;
    host.write(now, mode, text);
  };
  return {
    /** L'onglet s'affiche, avec un texte déjà proposé ou celui de la dernière fois. */
    shown(start?: string) {
      if (start !== undefined) area.value = start;
      draw();
      area.focus();
      area.select();
    },
    /** Le parc ou le plan d'eau a changé pendant que l'onglet est ouvert. */
    refresh: () => void (seen !== around() && draw()),
  };
}
