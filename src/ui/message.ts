import { spec } from '../catalog/modules';
import { turnPath } from '../core/turns';
import type { Placed, Site } from '../core/types';
import { MESSAGE_MAX, writeMessage, type Message } from '../generator/letters';
import { computeStats } from '../rules/validate';
import { num } from '../io/export';
import { priceText } from './access';
import { icon } from './icons';
import { esc } from './panels';
import './message.css';

/*
 * « Écrire un message » : on tape un mot, il se compose en modules, vu du ciel. L'aperçu est le plan exact
 * de ce qui sera posé ; le prix et les places suivent à chaque lettre.
 */

export interface MessageHost {
  site: Site;
  /** Parc déjà en place. */
  modules: Placed[];
  write: (m: Message, mode: 'new' | 'add', text: string) => void;
}

/** Couleur d'un module sur le plan. */
const INK: Record<string, string> = { junction: '#fff', base: '#c8d400', 'base-sus': '#ffd21f', 'turn-sus': '#c8d400', 'y-connect': '#fff', watchspot: '#ff7a3d', watchraft: '#ff7a3d' };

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
  return `<svg viewBox="${x0.toFixed(1)} ${z0.toFixed(1)} ${(x1 - x0).toFixed(1)} ${(z1 - z0).toFixed(1)}" role="img" aria-label="Aperçu du message vu du ciel">${keep.map((m) => shape(m, 'rgba(255,255,255,.28)')).join('')}${mods.map((m) => shape(m, INK[m.type] ?? '#ff9fc7')).join('')}</svg>`;
}

const IDEAS = ['BONJOUR', 'I ♥ LAC', 'ÉTÉ 2027', 'MERCI', 'SOS'];

export function openMessageDialog(dlg: HTMLDialogElement, host: MessageHost, start = '') {
  let text = start;
  let play = false;
  let guards = true;
  let mode: 'new' | 'add' = 'new';
  let now: Message | null = null;
  const pool = host.site.kind === 'pool';
  dlg.innerHTML = `
    <div class="dlg-head"><h2>Écrire un message</h2><p>Votre mot se compose en modules, tous reliés, et se lit vu du ciel.</p></div>
    <div class="dlg-body msg">
      <div class="msg-sky"><div data-a="plan"></div><p data-a="empty">Tapez un mot pour le voir sur l’eau.</p></div>
      <label class="field full">Votre message<textarea rows="2" maxlength="60" data-a="text" placeholder="BONJOUR" autocapitalize="characters" spellcheck="false">${esc(text)}</textarea></label>
      <div class="msg-ideas">${IDEAS.map((i) => `<button type="button" data-idea="${esc(i)}">${esc(i)}</button>`).join('')}<button type="button" data-heart aria-label="Ajouter un cœur">+ ♥</button></div>
      <p class="msg-note" data-a="note" role="status"></p>
      <div class="msg-options">
        <label class="check-pill"><input type="checkbox" data-o="play"> Glisser de petits obstacles dans les traits</label>
        ${pool ? '' : '<label class="check-pill"><input type="checkbox" data-o="guards" checked> Ajouter les postes de surveillance</label>'}
      </div>
      ${host.modules.length ? `<div class="seg" data-a="mode"><button type="button" class="on" data-v="new">À la place du parc</button><button type="button" data-v="add">À côté du parc</button></div>` : ''}
    </div>
    <div class="dlg-foot"><span class="where" data-a="sum"></span><button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="go">${icon('type', 16)} Écrire sur l’eau</button></div>`;
  const q = <T extends HTMLElement>(a: string) => dlg.querySelector<T>(`[data-a=${a}]`)!;
  const area = q<HTMLTextAreaElement>('text');
  const draw = () => {
    text = area.value;
    const empty = !text.trim();
    const keep = mode === 'add' ? host.modules : [];
    now = empty ? null : writeMessage(text, host.site, { play, guards, keep });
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
    if (ok) {
      const st = computeStats({ version: 1, name: '', site: now!.site, audience: 'mixed', modules: now!.modules });
      q('sum').innerHTML = `<b>${priceText(st.total)}</b> HT · ${st.modules} modules · ${st.capacity} places · ${num(now!.width, 0)} × ${num(now!.height, 0)} m`;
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
        if (c.dataset.o === 'play') play = c.checked;
        else guards = c.checked;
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
  q('cancel').onclick = () => dlg.close();
  q('go').onclick = () => {
    clearTimeout(timer);
    draw(); // la dernière frappe compte, même si l'aperçu n'a pas eu le temps de suivre
    if (!now || now.error) return;
    dlg.close();
    host.write(now, mode, text);
  };
  draw();
  dlg.showModal();
  area.focus();
  area.select();
}
