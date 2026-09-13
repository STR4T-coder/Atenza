// ============================================================
// fragment-nav.js — lightweight SPA-style navigation.
//
// Intercepts same-origin link clicks, fetches the page as HTML,
// swaps only <main id="main"> and re-executes the fetched page's
// scripts (the {% block extra_js %} content inside #page-scripts),
// then updates the URL via history.pushState. CSS/JS assets are
// already loaded once, so swaps feel instant after the first visit.
//
// Design notes:
//  - Page scripts MUST use runWhenReady() instead of a raw
//    DOMContentLoaded listener (it re-fires immediately after a swap).
//  - Top-level `let`/`const`/`class` in a page script would throw on
//    re-execution ("already declared"), so those were converted to `var`.
//  - Stateful resources (camera, polling intervals, window listeners)
//    are cleaned up per-page via the optional `__pageCleanup` hook.
// ============================================================
(function () {
  'use strict';

  var loadedSrcs = new Set(); // CDN/libraries we've already appended once

  function sameOrigin(url) {
    try {
      return new URL(url.href || url, location.href).origin === location.origin;
    } catch (e) {
      return false;
    }
  }

  function isSwapableLink(a) {
    if (!a || !a.href) return false;
    if (a.target && a.target !== '_self') return false;          // new tab / blank
    if (a.hasAttribute('download')) return false;                // file download
    if (a.getAttribute('rel') === 'fragment') return true;       // explicit opt-in
    var href = a.getAttribute('href') || '';
    var url;
    try { url = new URL(a.href, location.href); } catch (e) { return false; }
    if (url.origin !== location.origin) return false;
    if (/^#/.test(href) || href === '') return false;            // in-page anchor
    if (url.pathname === '/logout') return false;                // session teardown
    if (url.pathname.indexOf('/api/') === 0) return false;       // JSON / file endpoints
    if (url.pathname.indexOf('/static/') === 0) return false;    // assets
    return true;
  }

  var pageScriptsHost;
  function ensurePageScriptsHost() {
    pageScriptsHost = document.getElementById('page-scripts') || document.body;
  }
  // Run fetched page scripts in order: each <script src> is appended and awaited
  // so subsequent inline code sees the library (chart.js / xlsx / html5-qrcode).
  function reexecScripts(scripts, done) {
    ensurePageScriptsHost();
    // Drop previously injected inline scripts; already-executed globals persist.
    pageScriptsHost.querySelectorAll('script[data-swap]').forEach(function (s) { s.remove(); });
    var i = 0;
    (function next() {
      if (i >= scripts.length) { done(); return; }
      var old = scripts[i++];
      if (old.src) {
        if (loadedSrcs.has(old.src)) { next(); return; }
        loadedSrcs.add(old.src);
        var s = document.createElement('script');
        s.src = old.src;
        s.async = false;
        s.onload = next;
        s.onerror = next; // non-critical (CDN), keep going
        s.setAttribute('data-fragment', '1');
        pageScriptsHost.appendChild(s);
      } else {
        var el = document.createElement('script');
        el.textContent = old.textContent;
        el.setAttribute('data-swap', '1');
        pageScriptsHost.appendChild(el);
        next();
      }
    })();
  }

  function applyPage(html, url, push) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var newMain = doc.getElementById('main');
    if (!newMain) {
      // Fallback: not a page we can swap (e.g. redirect target) → full load.
      window.location.href = url;
      return;
    }
    var main = document.getElementById('main');
    main.innerHTML = newMain.innerHTML;
    main.setAttribute('aria-busy', 'false');

    // Release any modal scroll-lock from the previous page (a user can
    // click away while a modal is open, leaving body overflow stuck).
    document.body.style.overflow = '';
    document.querySelectorAll('.modal.open').forEach(function (m) {
      if (!m.contains(main)) { m.classList.remove('open'); m.style.display = 'none'; }
    });

    // Carry over the page's own <style> blocks ({% block extra_css %}) —
    // remove ones from the previous fragment, then append the new page's.
    document.querySelectorAll('style[data-fragment-style]').forEach(function (s) { s.remove(); });
    doc.head.querySelectorAll('style').forEach(function (s) {
      var st = document.createElement('style');
      st.setAttribute('data-fragment-style', '1');
      st.textContent = s.textContent;
      document.head.appendChild(st);
    });

    // Refreshed flash messages, if the fetched page has any.
    var flashBoxCurrent = document.querySelector('.flash-container');
    var flashBoxNew = doc.querySelector('.flash-container');
    if (flashBoxNew && flashBoxCurrent) {
      flashBoxCurrent.innerHTML = flashBoxNew.innerHTML;
    } else if (flashBoxNew && !flashBoxCurrent) {
      var fb = document.createElement('div');
      fb.className = 'flash-container';
      fb.innerHTML = flashBoxNew.innerHTML;
      document.body.insertBefore(fb, document.body.firstChild);
    }

    var title = doc.querySelector('title');
    if (title) document.title = title.textContent;

    // Update the URL BEFORE page scripts run so inline code that reads
    // location.search (e.g. /generate-qr?event_id=...) sees the new address.
    if (push) window.history.pushState({ fragment: true, url: url }, '', url);

    // Re-run the new page's scripts from its #page-scripts block.
    var pageScripts = doc.getElementById('page-scripts');
    reexecScripts(pageScripts ? pageScripts.querySelectorAll('script') : [], function () {
      // Let runWhenAllReady() re-bind flash auto-hide / validation on new content.
      document.dispatchEvent(new CustomEvent('fragment:navigated'));
      if (window.hidePageLoader) window.hidePageLoader();
      window.scrollTo(0, 0);
    });
  }

  function beforeLeave() {
    try {
      if (window.__pageCleanup) window.__pageCleanup();
    } catch (e) {
      console.error('[fragment-nav] cleanup error', e);
    }
    window.__pageCleanup = null;
  }

  function go(url, push) {
    if (!sameOrigin(url)) { window.location.href = url; return; }
    if (window.showPageLoader) window.showPageLoader();
    beforeLeave();
    var main = document.getElementById('main');
    if (main) main.setAttribute('aria-busy', 'true');
    fetch(url, { credentials: 'same-origin', headers: { 'X-Fragment': '1', 'Accept': 'text/html' } })
      .then(function (res) {
        if (res.redirected) { window.location.href = res.url; return null; } // e.g. login redirect
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (html) {
        if (html) applyPage(html, url, push);
      })
      .catch(function () {
        // Offline or server error → let the SW / server handle a full navigation.
        if (window.hidePageLoader) window.hidePageLoader();
        window.location.href = url;
      });
  }

  function onDocumentClick(e) {
    // Left click only, no modifier keys.
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || !isSwapableLink(a)) return;
    e.preventDefault();
    go(a.href, true);
  }

  document.addEventListener('click', onDocumentClick);

  // Mark the initially-loaded page's <style> blocks as fragment-controlled so
  // the first swap removes them (they come from {% block extra_css %} and would
  // otherwise linger in <head> forever, colliding with other pages' rules).
  document.querySelectorAll('head style').forEach(function (s) {
    s.setAttribute('data-fragment-style', '1');
  });

  window.addEventListener('popstate', function () {
    // Back/forward: swap to the restored URL without pushing history again.
    go(location.href, false);
  });

  // Expose for debugging / opt-out.
  window.fragmentNav = { go: go, isSwapableLink: isSwapableLink };
})();