// 文書一覧の絞り込み。条件は URL のクエリにも反映して共有できるようにする。
const form = document.querySelector('.filters');
const items = [...document.querySelectorAll('#docs .doc')];
const count = document.getElementById('count');
const empty = document.getElementById('empty');

function readState() {
  const fd = new FormData(form);
  return {
    q: String(fd.get('q') || '').trim().toLowerCase(),
    committee: String(fd.get('committee') || ''),
    lang: String(fd.get('lang') || ''),
    tags: fd.getAll('tag').map(String),
  };
}

function apply() {
  const s = readState();
  const words = s.q.split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const li of items) {
    const tags = li.dataset.tags ? li.dataset.tags.split('\n') : [];
    const ok =
      words.every((w) => li.dataset.search.includes(w)) &&
      (!s.committee || li.dataset.committee === s.committee) &&
      (!s.lang || li.dataset.lang === s.lang) &&
      s.tags.every((t) => tags.includes(t));
    li.hidden = !ok;
    if (ok) shown += 1;
  }
  count.textContent = String(shown);
  if (empty) empty.hidden = shown !== 0;

  const params = new URLSearchParams();
  if (s.q) params.set('q', s.q);
  if (s.committee) params.set('committee', s.committee);
  if (s.lang) params.set('lang', s.lang);
  for (const t of s.tags) params.append('tag', t);
  const qs = params.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

function restore() {
  const params = new URLSearchParams(location.search);
  form.q.value = params.get('q') || '';
  const committee = params.get('committee');
  if (committee && [...form.committee.options].some((o) => o.value === committee)) form.committee.value = committee;
  const lang = params.get('lang') || '';
  for (const r of form.querySelectorAll('input[name="lang"]')) r.checked = r.value === lang;
  const tags = params.getAll('tag');
  for (const c of form.querySelectorAll('input[name="tag"]')) c.checked = tags.includes(c.value);
}

if (form && items.length) {
  restore();
  apply();
  form.addEventListener('input', apply);
  form.addEventListener('change', apply);
  form.addEventListener('submit', (e) => e.preventDefault());
}
