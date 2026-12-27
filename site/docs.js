/* The documentation pages: search, copying a command, where you are. Everything reads fine without it. */
(() => {
  const he = document.documentElement.lang === 'he';
  const say = he ? { copy: 'העתקה', copied: 'הועתק', search: 'חיפוש בתיעוד', hint: 'פקודה, הגדרה, שאלה', results: 'תוצאות', none: 'לא נמצא כלום. נסו מילה אחת, למשל "צוות", או פקודה.', failed: 'החיפוש לא נטען. בדקו את החיבור ונסו שוב.' }
    : { copy: 'Copy', copied: 'Copied', search: 'Search the docs', hint: 'A command, a setting, a question', results: 'Results', none: 'Nothing found. Try one word, like “undo”, “team” or a command.', failed: 'Search could not load. Check your connection and try again.' };
  // Links to the one long page that the docs used to be.
  if (location.pathname.replace(/\.html$/, '') === '/docs' && location.hash) {
    const moved = { 'quick-start': 'start', install: 'start', initialize: 'start', update: 'start#update', uninstall: 'start#remove', 'first-query': 'start', reload: 'start', windows: 'start', synthesis: 'settings', env: 'settings', mcp: 'assistant-help', private: 'private-work', 'memory-home': 'team', team: 'team', 'shared-state': 'state-server', 'project-dna': 'dna-and-footprint', 'task-reports': 'tasks', graph: 'memory', languages: 'ask-hunch', provenance: 'memory', 'time-travel': 'ask-hunch', grounding: 'designs-and-documents', wiki: 'designs-and-documents', 'memory-verbs': 'memory', 'mcp-tools': 'reference#tools-for-assistants', slash: 'assistant-help', firmness: 'settings', 'memory-loop': 'quiet-git', verify: 'smart-testing', 'never-twice': 'memory', 'derive-rules': 'designs-and-documents', 'merge-verdict': 'hunch-guard', veto: 'veto', regression: 'hunch-guard', redundancy: 'hunch-guard', ci: 'hunch-guard', cli: 'reference', recipes: 'start', storage: 'memory', doctor: 'health-and-care', maintenance: 'health-and-care' };
    const to = moved[location.hash.slice(1)];
    if (to) { location.replace(`/docs/${to}`); return; }
  }

  const menu = document.querySelector('.menu');
  const wide = matchMedia('(min-width:901px)');
  const fit = () => { if (menu) menu.open = wide.matches; };
  fit(); wide.addEventListener('change', fit);
  const here = document.querySelector('.side [aria-current]'), side = document.querySelector('.side');
  if (here && side && wide.matches) side.scrollTop = Math.max(0, here.offsetTop - side.clientHeight / 2);

  document.querySelectorAll('.copy').forEach((button) => button.addEventListener('click', async () => {
    const code = button.parentElement.querySelector('code');
    try { await navigator.clipboard.writeText(button.dataset.copy || code.textContent); button.textContent = say.copied; button.classList.add('done'); }
    catch { getSelection().selectAllChildren(code); }
    setTimeout(() => { button.textContent = say.copy; button.classList.remove('done'); }, 1500);
  }));

  const toc = [...document.querySelectorAll('.toc a')], heads = toc.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  let waiting = false;
  const mark = () => { waiting = false; let now = -1; heads.forEach((h, i) => { if (h && h.getBoundingClientRect().top < 140) now = i; }); toc.forEach((a, i) => a.classList.toggle('on', i === now)); };
  if (toc.length) { addEventListener('scroll', () => { if (!waiting) { waiting = true; requestAnimationFrame(mark); } }, { passive: true }); mark(); }

  // Search over every page. The list is fetched the first time somebody searches.
  const dialog = document.createElement('dialog');
  dialog.className = 'search'; dialog.setAttribute('aria-label', say.search);
  dialog.innerHTML = `<input type="search" role="combobox" aria-expanded="true" aria-controls="hits" aria-label="${say.search}" placeholder="${say.hint}" autocomplete="off" spellcheck="false" /><div class="hits" id="hits" role="listbox" aria-label="${say.results}"></div>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input'), hits = dialog.querySelector('.hits');
  let list = null, at = 0;
  const safe = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const noise = new Set('a an and are can do does for how i in is it my of on or the to what where why with'.split(' '));
  const choose = (n) => { const all = [...hits.querySelectorAll('a')]; if (!all.length) return; at = (n + all.length) % all.length; all.forEach((a, i) => a.setAttribute('aria-selected', i === at)); all[at].scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', all[at].id); };
  // The words around the first one that was asked for.
  const snippet = (text, words) => { const low = text.toLowerCase(), first = Math.min(...words.map((w) => low.indexOf(w)).filter((n) => n >= 0), text.length), from = first < 110 || first === text.length ? 0 : text.lastIndexOf(' ', first - 40) + 1; const cut = text.length > from + 130 ? text.lastIndexOf(' ', from + 130) : text.length; return (from ? '… ' : '') + text.slice(from, cut) + (cut < text.length ? ' …' : ''); };
  const show = () => {
    if (!list) return;
    const asked = input.value.toLowerCase().trim(), all = asked.split(/[^\p{L}\p{N}_-]+/u).filter(Boolean), words = all.filter((w) => !noise.has(w)).length ? all.filter((w) => !noise.has(w)) : all;
    if (!words.length) { hits.innerHTML = ''; input.removeAttribute('aria-activedescendant'); return; }
    const found = list.map((item) => {
      const title = item.t.toLowerCase(), page = item.p.toLowerCase(), text = item.x.toLowerCase();
      let points = title === asked ? 14 : title.startsWith(asked) ? 5 : 0, matched = 0;
      for (const w of words) { const p = (title.includes(w) ? 6 : 0) + (page.includes(w) ? 2 : 0) + (text.includes(w) ? 1 : 0); if (p) matched++; points += p; }
      return { item, points: matched * 2 >= words.length || words.length === 1 && matched ? points * matched / words.length : 0 };
    }).filter((f) => f.points).sort((a, b) => b.points - a.points).slice(0, 9);
    const light = (text) => safe(text).replace(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'), '<mark>$1</mark>');
    hits.innerHTML = found.map(({ item }, i) => `<a id="hit${i}" role="option" href="${safe(item.u)}"><strong>${light(item.t)}${item.p === item.t ? '' : `<small>${safe(item.p)}</small>`}</strong>${light(snippet(item.x, words))}</a>`).join('') || `<p>${say.none}</p>`;
    choose(0);
  };
  const open = async () => {
    if (dialog.open) return;
    dialog.showModal(); input.select();
    if (!list) { try { list = await (await fetch(he ? '/he/docs/index.json' : '/docs/index.json')).json(); show(); } catch { hits.innerHTML = `<p>${say.failed}</p>`; } }
  };
  document.querySelectorAll('.find').forEach((b) => b.addEventListener('click', open));
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); choose(at + (e.key === 'ArrowDown' ? 1 : -1)); }
    if (e.key === 'Enter') { e.preventDefault(); hits.querySelectorAll('a')[at]?.click(); }
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('a')) dialog.close(); });
  addEventListener('keydown', (e) => {
    const typing = /^(input|textarea|select)$/i.test(document.activeElement?.tagName ?? '');
    if ((e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); open(); }
  });
})();
