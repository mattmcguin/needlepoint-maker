'use strict';

(async function () {
  if (location.origin !== 'https://needlepointmaker.com') {
    location.replace('https://needlepointmaker.com/analytics');
    return;
  }
  const api = 'https://api.needlepointmaker.com/analytics/';
  const form = document.querySelector('form');
  const password = document.getElementById('password');
  const button = form.querySelector('button');
  const status = form.querySelector('[role=alert]');
  const request = (path, init) => fetch(api + path, {
    credentials: 'include', cache: 'no-store', redirect: 'error', ...init
  });
  function script(file) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.crossOrigin = 'use-credentials';
      tag.onload = resolve;
      tag.onerror = reject;
      tag.src = api + file;
      document.head.append(tag);
    });
  }
  async function openDashboard() {
    const res = await request('view');
    if (res.status === 204) return false;
    if (!res.ok || !res.headers.get('content-type')?.startsWith('text/html')) throw Error();
    // This is a fixed, authenticated HTML fragment. Reports are fetched separately.
    const view = new DOMParser().parseFromString(await res.text(), 'text/html');
    await script('chart.js');
    document.body.classList.remove('login');
    document.body.replaceChildren(...view.body.children);
    try { await script('dashboard.js'); }
    catch { document.body.textContent = 'Dashboard unavailable. Reload to sign in again.'; }
    return true;
  }
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  form.onsubmit = async e => {
    e.preventDefault();
    button.disabled = true;
    status.textContent = '';
    try {
      const response = await request('login', {
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:password.value})
      });
      password.value = '';
      if (response.status === 401) status.textContent = 'Check your password and try again.';
      else if (response.status === 429) status.textContent = 'Please wait a minute and try again.';
      else if (!response.ok || !await openDashboard()) throw Error();
    } catch { status.textContent = 'Could not sign in. Check your connection and allow site cookies.'; }
    finally { button.disabled = false; }
  };
  try { await openDashboard(); }
  catch { status.textContent = 'Unable to check your session. Please try again.'; }
  finally { button.disabled = false; }
})();
