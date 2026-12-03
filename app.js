(function () {
  'use strict';

  // Most bytes a single QR code (version 40, byte mode) holds at each error-correction level.
  const CAPACITY = { L: 2953, M: 2331, Q: 1663, H: 1273 };
  const LEVEL_NAMES = { L: 'Low', M: 'Medium', Q: 'Quartile', H: 'High' };
  // The QR spec asks for a 4-module light border; scanners rely on it to find the code.
  const QUIET_ZONE = 4;
  // Past this version, modules get small enough that reading off a screen gets fiddly.
  const DENSE_VERSION = 15;
  const ECC_STORAGE_KEY = 'to-qr:ecc';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const utf8 = new TextEncoder();
  // The library defaults to Latin-1; encode as UTF-8 so emoji and non-Latin text survive.
  qrcode.stringToBytes = (s) => Array.from(utf8.encode(s));

  const $ = (id) => document.getElementById(id);
  const els = {
    text: $('text'),
    ecc: $('ecc'),
    counter: $('counter'),
    pasteBtn: $('paste-btn'),
    clearBtn: $('clear-btn'),
    frame: $('qr-frame'),
    qr: $('qr'),
    message: $('qr-message'),
    status: $('status'),
    fullscreenBtn: $('fullscreen-btn'),
    downloadBtn: $('download-btn'),
    overlay: $('overlay'),
    overlayQr: $('overlay-qr'),
  };

  const fmt = (n) => n.toLocaleString('en-US');

  let current = null; // last successfully encoded QR code
  let pending = 0;
  let wakeLock = null;

  // ---- Encoding & rendering ----

  function encode(text, level) {
    const qr = qrcode(0, level); // 0 = pick the smallest version that fits
    qr.addData(text, 'Byte');
    qr.make();
    return qr;
  }

  // One <path> with a sub-path per horizontal run of dark modules keeps the SVG small.
  function modulesPath(qr) {
    const n = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (!qr.isDark(row, col)) continue;
        const start = col;
        while (col + 1 < n && qr.isDark(row, col + 1)) col++;
        const run = col - start + 1;
        d += `M${start + QUIET_ZONE} ${row + QUIET_ZONE}h${run}v1h-${run}z`;
      }
    }
    return d;
  }

  function buildSvg(qr) {
    const size = qr.getModuleCount() + QUIET_ZONE * 2;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code');

    const bg = document.createElementNS(SVG_NS, 'rect');
    bg.setAttribute('width', size);
    bg.setAttribute('height', size);
    bg.setAttribute('fill', '#ffffff');

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', modulesPath(qr));
    path.setAttribute('fill', '#000000');

    svg.append(bg, path);
    return svg;
  }

  function setStatus(text, tone) {
    els.status.textContent = text;
    els.status.className = 'status' + (tone ? ` is-${tone}` : '');
  }

  function showPlaceholder(message, isError) {
    current = null;
    els.qr.hidden = true;
    els.qr.replaceChildren();
    els.message.hidden = false;
    els.message.textContent = message;
    els.frame.className = 'qr-frame ' + (isError ? 'is-error' : 'is-empty');
    els.fullscreenBtn.disabled = true;
    els.downloadBtn.disabled = true;
  }

  function showTooLong(bytes, level) {
    showPlaceholder('Too long for one QR code.', true);
    let hint = `It's ${fmt(bytes)} bytes; ${LEVEL_NAMES[level]} error correction fits ${fmt(CAPACITY[level])}.`;
    if (level !== 'L' && bytes <= CAPACITY.L) {
      hint += ` Switch to Low (up to ${fmt(CAPACITY.L)}) to fit it.`;
    } else {
      hint += ' Shorten the text to fit.';
    }
    setStatus(hint, 'error');
  }

  function update() {
    pending = 0;
    const text = els.text.value;
    const level = els.ecc.value;
    const bytes = utf8.encode(text).length;
    const cap = CAPACITY[level];

    els.counter.textContent = `${fmt(bytes)} / ${fmt(cap)} bytes`;
    els.counter.className = 'counter' + (bytes > cap ? ' is-over' : bytes > cap * 0.8 ? ' is-warn' : '');

    if (!text) {
      showPlaceholder('Your QR code will appear here.', false);
      setStatus('');
      return;
    }
    if (bytes > cap) {
      showTooLong(bytes, level);
      return;
    }

    let qr;
    try {
      qr = encode(text, level);
    } catch (err) {
      // Shouldn't happen once the byte check passes, but never leave a stale code on screen.
      showTooLong(bytes, level);
      return;
    }

    current = qr;
    els.qr.replaceChildren(buildSvg(qr));
    els.qr.hidden = false;
    els.message.hidden = true;
    els.frame.className = 'qr-frame has-code';
    els.fullscreenBtn.disabled = false;
    els.downloadBtn.disabled = false;

    const n = qr.getModuleCount();
    const version = (n - 17) / 4;
    if (version > DENSE_VERSION) {
      setStatus(`Dense code (${n}×${n}). Use Fullscreen and turn up the brightness to scan it.`, 'warn');
    } else {
      setStatus(`${n}×${n} modules`);
    }

    if (!els.overlay.hidden) els.overlayQr.replaceChildren(buildSvg(qr));
  }

  function scheduleUpdate() {
    if (!pending) pending = requestAnimationFrame(update);
  }

  // ---- Fullscreen ----

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    } catch (_) {
      // Not supported or refused; the overlay still works, the screen may just dim.
    }
  }

  function releaseWakeLock() {
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
  }

  function openOverlay() {
    if (!current) return;
    els.overlayQr.replaceChildren(buildSvg(current));
    els.overlay.hidden = false;
    document.body.classList.add('overlay-open');
    if (els.overlay.requestFullscreen) {
      els.overlay.requestFullscreen().catch(() => {});
    }
    requestWakeLock();
  }

  function closeOverlay() {
    if (els.overlay.hidden) return;
    els.overlay.hidden = true;
    els.overlayQr.replaceChildren();
    document.body.classList.remove('overlay-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    releaseWakeLock();
    els.fullscreenBtn.focus();
  }

  // ---- PNG download ----

  function downloadPng() {
    if (!current) return;
    const n = current.getModuleCount();
    const size = n + QUIET_ZONE * 2;
    const scale = Math.max(4, Math.ceil(1024 / size)); // aim for ~1024px or more
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (current.isDark(row, col)) {
          ctx.fillRect((col + QUIET_ZONE) * scale, (row + QUIET_ZONE) * scale, scale, scale);
        }
      }
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'qr-code.png';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  // ---- Clipboard ----

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      els.text.focus();
      els.text.setRangeText(clip, els.text.selectionStart, els.text.selectionEnd, 'end');
      update();
    } catch (_) {
      setStatus('Couldn’t read the clipboard. Paste into the box with Ctrl+V or a long-press instead.', 'warn');
    }
  }

  // ---- Wiring ----

  try {
    const saved = localStorage.getItem(ECC_STORAGE_KEY);
    if (saved && CAPACITY[saved]) els.ecc.value = saved;
  } catch (_) { /* storage unavailable; keep the default */ }

  els.text.addEventListener('input', scheduleUpdate);

  els.text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      openOverlay();
    }
  });

  els.ecc.addEventListener('change', () => {
    try { localStorage.setItem(ECC_STORAGE_KEY, els.ecc.value); } catch (_) { /* ignore */ }
    update();
  });

  els.clearBtn.addEventListener('click', () => {
    els.text.value = '';
    els.text.focus();
    update();
  });

  if (navigator.clipboard && navigator.clipboard.readText) {
    els.pasteBtn.hidden = false;
    els.pasteBtn.addEventListener('click', pasteFromClipboard);
  }

  els.fullscreenBtn.addEventListener('click', openOverlay);
  els.downloadBtn.addEventListener('click', downloadPng);
  els.overlay.addEventListener('click', closeOverlay);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOverlay();
  });

  // Leaving native fullscreen (e.g. Esc handled by the browser) should also close the overlay.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) closeOverlay();
  });

  // Browsers drop the wake lock when the tab is hidden; take it back if the code is still up.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !els.overlay.hidden) requestWakeLock();
  });

  update();
})();
