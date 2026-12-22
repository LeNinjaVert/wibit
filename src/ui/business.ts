import { DEFAULT_BUSINESS, DEFAULT_COSTS, profitability, revenue, type BusinessCosts, type BusinessInput } from '../core/business';
import { eur, num } from '../io/export';
import { isMax, openUpgrade, priceText } from './edition';
import { icon } from './icons';
import { h } from './panels';

/*
 * Simulateur de rentabilité. Little : recettes d'une saison. Max : charges, marge et amortissement.
 */

const KEY = 'parkcraft:business';
let saved: Partial<BusinessInput & BusinessCosts> = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
} catch {
  /* valeurs de départ */
}

export function openBusiness(park: { name: string; capacity: number; total: number; watchPosts: number }) {
  document.querySelector('.biz')?.remove();
  const max = isMax();
  const v = { ...DEFAULT_BUSINESS, ...DEFAULT_COSTS, staff: park.watchPosts + 2, ...saved, capacity: park.capacity, investment: park.total } as BusinessInput & BusinessCosts;
  const range = (k: keyof typeof v, label: string, lo: number, hi: number, step: number, fmt: (n: number) => string, scale = 1) =>
    `<label class="field"><span class="biz-l">${label}<output data-o="${k}">${fmt(v[k])}</output></span><input type="range" data-k="${k}" data-s="${scale}" min="${lo}" max="${hi}" step="${step}" value="${v[k] * scale}"></label>`;
  const FMT: Record<string, (n: number) => string> = {
    ticket: (n) => `${num(n)} €`,
    days: (n) => `${n} jours`,
    hours: (n) => `${n} h`,
    fill: (n) => `${Math.round(n * 100)} %`,
    staff: (n) => `${n} pers.`,
    hourly: (n) => `${num(n)} €/h`,
    upkeep: (n) => `${num(n * 100)} %`,
    other: (n) => `${Math.round(n * 100)} %`,
  };
  const dlg = h(`<dialog class="dialog biz">
    <div class="dlg-head"><h2>Combien peut-il rapporter ?</h2><p>« ${park.name.replace(/[<>&"]/g, '')} » : ${park.capacity} places. Réglez les hypothèses de votre site.</p></div>
    <div class="dlg-body">
      <div class="biz-grid">
        <div class="biz-in">
          ${range('ticket', 'Billet d’une heure, HT', 4, 30, 0.5, FMT.ticket)}
          ${range('days', 'Ouverture', 20, 180, 5, FMT.days)}
          ${range('hours', 'Heures par jour', 2, 12, 1, FMT.hours)}
          ${range('fill', 'Remplissage moyen', 5, 95, 5, FMT.fill, 100)}
          ${
            max
              ? `<h3>Charges</h3>${range('staff', 'Équipe présente', 1, 20, 1, FMT.staff)}${range('hourly', 'Coût horaire chargé', 12, 40, 1, FMT.hourly)}${range('upkeep', 'Entretien et assurance (part de l’investissement)', 1, 20, 0.5, FMT.upkeep, 100)}${range('other', 'Autres charges (part des recettes)', 0, 40, 1, FMT.other, 100)}`
              : ''
          }
        </div>
        <div class="biz-out" aria-live="polite"></div>
      </div>
      <p class="note">Calcul simple à partir de vos réglages : les valeurs de départ sont des ordres de grandeur, pas une prévision. Hors impôts, financement et météo.</p>
    </div>
    <div class="dlg-foot"><button class="btn primary" data-a="close">Fermer</button></div>
  </dialog>`) as HTMLDialogElement;
  document.body.appendChild(dlg);
  const out = dlg.querySelector<HTMLElement>('.biz-out')!;
  const draw = () => {
    const r = revenue(v);
    const nf = (n: number) => n.toLocaleString('fr-FR');
    const head = `<div class="biz-big"><span>Recettes par saison, HT</span><b>${eur(r.revenue)}</b><small>${nf(r.visitors)} entrées, soit ${nf(r.perDay)} par jour</small></div>`;
    if (!max) {
      out.innerHTML = `${head}
        <div class="biz-lock"><b>Et après les charges ?</b><p>Max calcule la marge de la saison, le remplissage à partir duquel vous gagnez de l’argent, et le nombre d’années pour rembourser les ${priceText(park.total)} d’investissement.</p>
        <button class="btn">${icon('lock', 15)} Voir la rentabilité complète</button></div>`;
      out.querySelector('button')!.onclick = () => (dlg.close(), openUpgrade('business'));
      return;
    }
    const p = profitability(v, v);
    const row = (l: string, n: number, cls = '') => `<div class="row ${cls}"><span>${l}</span><span>${n < 0 ? '−' : ''}${eur(Math.abs(n))}</span></div>`;
    out.innerHTML = `${head}
      <div class="details">${row('Recettes', p.revenue)}${row('Équipe', -p.staff)}${row('Entretien et assurance', -p.upkeep)}${row('Autres charges', -p.other)}${row('Marge de la saison', p.margin, 'sum')}</div>
      <div class="biz-kpis">
        <div><span>Investissement</span><b>${eur(v.investment)}</b></div>
        <div><span>Remboursé en</span><b>${p.payback === null ? 'jamais à ce rythme' : `${num(p.payback, 1)} saison${p.payback >= 2 ? 's' : ''}`}</b></div>
        <div><span>Équilibre à</span><b>${p.breakEven === null || p.breakEven > 1 ? 'plus de 100 %' : `${Math.round(p.breakEven * 100)} %`}</b><small>de remplissage</small></div>
      </div>`;
  };
  dlg.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((i) => {
    i.oninput = () => {
      const k = i.dataset.k as keyof typeof v;
      v[k] = Number(i.value) / Number(i.dataset.s);
      dlg.querySelector<HTMLOutputElement>(`[data-o=${k}]`)!.value = FMT[k](v[k]);
      draw();
      const { capacity: _c, investment: _i, ...rest } = v;
      try {
        localStorage.setItem(KEY, JSON.stringify(rest));
      } catch {
        /* stockage indisponible */
      }
    };
  });
  dlg.querySelector<HTMLElement>('[data-a=close]')!.onclick = () => dlg.close();
  dlg.onclose = () => dlg.remove();
  draw();
  dlg.showModal();
}
