// Sign-in page. Kept in a file so the page needs no inline script.
const f = document.getElementById('f');
const next = new URLSearchParams(location.search).get('next') || '/';
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = f.querySelector('button');
  btn.disabled = true;
  document.getElementById('err').textContent = '';
  try {
    const res = await fetch('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: f.username.value, password: f.password.value }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Sign-in failed.');
    location.replace(next.startsWith('/') && !next.startsWith('//') ? next : '/');
  } catch (err) {
    document.getElementById('err').textContent = err.message;
    btn.disabled = false;
  }
});

fetch('/auth/me').then((r) => r.json()).then(({ app }) => {
  if (!app) return;
  document.getElementById('name').textContent = app.name;
  document.title = `Sign in · ${app.name}`;
}).catch(() => {});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
