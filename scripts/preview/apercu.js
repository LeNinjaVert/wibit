/*
 * Aperçu hors ligne : l'éditeur tourne sans serveur. Les appels /api reçoivent une réponse locale,
 * rien ne quitte le navigateur. Le compte de démonstration ouvre My Park Max.
 */
(() => {
  const user = { id: 1, email: 'demo@apercu', name: 'Compte de démonstration', company: '', phone: '', role: 'user', access: { edition: 'max', missions: [], trialUsed: true, trialDays: 7 } };
  const parks = new Map();
  let next = 1;
  const online = 'Aperçu : cette action se fait sur le site en ligne.';
  const answer = (method, path, body) => {
    if (path === '/catalog') return { overrides: null };
    if (path === '/events') return {};
    if (path.startsWith('/auth/')) return { token: 'apercu', user };
    if (path === '/me' || path === '/missions') return { user, trial: false };
    if (path === '/parks' && method === 'GET') return { parks: [...parks.values()].map(({ project, ...p }) => p).reverse() };
    const id = Number(/^\/parks\/(\d+)$/.exec(path)?.[1]);
    if (path === '/parks' || (id && method === 'PUT')) {
      const p = { id: id || next++, name: body.project.name, project: body.project, stats: body.stats, modules: body.project.modules.length, updated_at: new Date().toISOString(), created_at: new Date().toISOString() };
      parks.set(p.id, p);
      return { park: p };
    }
    if (id && parks.has(id)) {
      const park = parks.get(id);
      if (method === 'DELETE') parks.delete(id);
      return { park };
    }
    return null;
  };
  const network = window.fetch.bind(window);
  // version en un seul fichier : modèles et personnages sont dans la page
  const real = async (input, init) => {
    const name = /^https:\/\/apercu\.invalid\/([^?]+)/.exec(typeof input === 'string' ? input : input.url)?.[1];
    if (!name) return network(input, init);
    const file = window.__fichiers?.[name];
    return new Response(JSON.stringify(file ?? {}), { status: file ? 200 : 404, headers: { 'content-type': 'application/json' } });
  };
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const at = url.startsWith('/api/') ? url.slice(4) : null;
    if (at === null) {
      if (!/\.(glb|bin)$/.test(url)) return real(input, init);
      // modèles et personnages : livrés en base64, certains hébergements refusent ces formats
      const r = await real(`${url}.json`);
      if (!r.ok) return r;
      const text = atob((await r.json()).data);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return new Response(bytes);
    }
    const r = answer(init.method ?? 'GET', at.split('?')[0], init.body ? JSON.parse(init.body) : null);
    return new Response(JSON.stringify(r ?? { error: online }), { status: r ? 200 : 503, headers: { 'content-type': 'application/json' } });
  };
  // les autres pages du site (galerie, compte, catalogue) ne font pas partie de l'aperçu
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a[href^="/"]');
      if (!a) return;
      e.preventDefault();
      const t = document.getElementById('toast');
      t.textContent = 'Aperçu : cette page est disponible sur le site en ligne.';
      t.hidden = false;
      setTimeout(() => (t.hidden = true), 3500);
    },
    true,
  );
})();
