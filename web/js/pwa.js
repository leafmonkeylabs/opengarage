// Installable app: registers the service worker, offers "Install app" where the browser allows it,
// and tells the page when it is showing data saved on this device instead of live data.
import { h, $, icon } from './ui.js';

let deferred = null;           // the browser's install prompt, kept until the owner clicks Install

export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function initPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* app still works without it */ });
  }
  document.documentElement.classList.toggle('standalone', standalone());
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    showInstall(true);
  });
  window.addEventListener('appinstalled', () => { deferred = null; showInstall(false); });
}

function showInstall(on) {
  const foot = $('.nav-foot');
  let btn = $('#install-btn');
  if (!on) { btn?.remove(); return; }
  if (btn || !foot) return;
  btn = h('button', { id: 'install-btn', class: 'install', type: 'button', title: 'Install the garage as an app', onclick: install },
    icon('plus'), h('span', {}, 'Install app'));
  foot.prepend(btn);
}

export async function install() {
  if (!deferred) return false;
  deferred.prompt();
  await deferred.userChoice.catch(() => null);
  deferred = null;
  showInstall(false);
  return true;
}

export const canInstall = () => !!deferred;

/** What to tell someone how to install on this device, or null when it is already installed. */
export function installHint() {
  if (standalone()) return null;
  if (deferred) return 'prompt';
  if (isIOS()) return 'In Safari, tap Share, then "Add to Home Screen".';
  return 'Use your browser\'s "Install app" (or "Add to Home screen") menu item.';
}

/** Forget what was saved on this device about a vehicle that was removed. */
export async function forgetVehicle(vid) {
  try {
    const cache = await caches.open('opengarage-data');
    for (const req of await cache.keys()) if (new URL(req.url).pathname.startsWith(`/api/v/${vid}/`)) await cache.delete(req);
  } catch { /* no Cache API */ }
}

/** Forget the data saved on this device (on sign-out). */
export async function clearSavedData() {
  try { await caches.delete('opengarage-data'); } catch { /* no Cache API */ }
}
