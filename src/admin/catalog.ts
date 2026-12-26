import { CATEGORY_LABELS, DEFAULTS, MODULES, applyOverrides, type CatalogOverride } from '../catalog/modules';
import { num } from '../io/export';
import { api, esc, h, toast } from './util';

// ---------------------------------------------------------------- catalogue

export async function renderCatalog(main: HTMLElement) {
  const { overrides } = await api<{ overrides: Record<string, CatalogOverride> }>('GET', '/admin/catalog');
  const draft: Record<string, CatalogOverride> = JSON.parse(JSON.stringify(overrides));
  let q = '';
  const draw = () => {
    const tb = main.querySelector('tbody')!;
    tb.innerHTML = '';
    for (const s of MODULES.filter((m) => !q || m.name.toLowerCase().includes(q))) {
      const o = draft[s.id] ?? {};
      const d = DEFAULTS[s.id];
      const tr = h(`<tr>
        <td class="who"><b>${esc(s.name)}</b><span>${esc(CATEGORY_LABELS[s.category])}</span></td>
        <td class="num">${s.displaySize ?? `${num(s.L)} × ${num(s.W)} m`} · H ${num(s.H)} m<br><span class="muted">prof. ${num(s.depth, 2)} m</span></td>
        <td class="r"><input data-f="price" type="number" min="0" step="50" placeholder="${d.price}" value="${o.price ?? ''}" style="width:110px;text-align:right"></td>
        <td class="r"><input data-f="cap" type="number" min="0" placeholder="${d.cap}" value="${o.cap ?? ''}" style="width:70px;text-align:right"></td>
        <td class="r"><input data-f="anchors" type="number" min="0" placeholder="${d.anchors}" value="${o.anchors ?? ''}" style="width:70px;text-align:right"></td>
        <td><label class="field" style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-f="visible" ${o.disabled ? '' : 'checked'}> Visible</label></td>
      </tr>`);
      tr.querySelectorAll<HTMLInputElement>('input').forEach((inp) => {
        inp.onchange = () => {
          const f = inp.dataset.f!;
          const cur = { ...(draft[s.id] ?? {}) };
          if (f === 'visible') {
            if (inp.checked) delete cur.disabled;
            else cur.disabled = true;
          } else if (inp.value === '') delete (cur as any)[f];
          else (cur as any)[f] = Number(inp.value);
          if (Object.keys(cur).length) draft[s.id] = cur;
          else delete draft[s.id];
        };
      });
      tb.appendChild(tr);
    }
  };
  main.innerHTML = `<h1>Catalogue</h1><p class="sub">Prix, capacités et ancrages utilisés par l'outil (devis, générateur, plan d'ancrage). Laissez vide pour garder la valeur par défaut affichée en gris. Décochez « Visible » pour retirer un module du catalogue et du générateur. Enregistrez pour l'appliquer à tous.</p>
    <div class="toolbar"><input type="search" placeholder="Rechercher un module"><span style="flex:1"></span><button class="btn primary" data-a="save">Enregistrer le catalogue</button></div>
    <table><thead><tr><th>Module</th><th>Dimensions</th><th class="r">Prix HT (€)</th><th class="r">Capacité</th><th class="r">Ancrages</th><th>Affichage</th></tr></thead><tbody></tbody></table>`;
  const search = main.querySelector<HTMLInputElement>('input[type=search]')!;
  search.oninput = () => {
    q = search.value.trim().toLowerCase();
    draw();
  };
  main.querySelector<HTMLElement>('[data-a=save]')!.onclick = async () => {
    try {
      const r = await api<{ overrides: Record<string, CatalogOverride> }>('PUT', '/admin/catalog', { overrides: draft });
      applyOverrides(r.overrides);
      toast(`Catalogue enregistré (${Object.keys(r.overrides).length} module${Object.keys(r.overrides).length > 1 ? 's' : ''} personnalisé${Object.keys(r.overrides).length > 1 ? 's' : ''})`);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  draw();
}
