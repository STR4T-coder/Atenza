// ============================================================
// DIGITS base scripts — runs on every page.
// Page-specific scripts live in {% block extra_js %} (below).
// ============================================================

// runWhenReady(fn): run fn now if the DOM is already interactive/complete
// (i.e. after a fragment swap re-injected the page scripts), otherwise wait
// for the real DOMContentLoaded event. Page scripts should use this instead
// of a raw DOMContentLoaded listener so they also fire after a swap.
function runWhenReady(fn) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn);
  } else {
    fn();
  }
}
window.runWhenReady = runWhenReady;

// runWhenAllReady(fn): like runWhenReady but runs fn twice — once now (or on
// DOMContentLoaded) AND once more after every fragment navigation, so
// document-level bindings (flash auto-hide, password validation) are re-applied
// to freshly swapped-in content. Keeps its own guard so we never double-bind
// the exact same element twice.
function runWhenAllReady(fn) {
  runWhenReady(fn);
  document.addEventListener('fragment:navigated', fn);
}
window.runWhenAllReady = runWhenAllReady;

// Convert any remaining visible emoji glyphs into the shared pixel icon style.
function replaceEmojiIcons() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement && !node.parentElement.closest('script, style, .pixel-icon')) {
      textNodes.push(node);
    }
  }
  const emojiPattern = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]\uFE0F?/gu;
  textNodes.forEach(function (textNode) {
    if (!emojiPattern.test(textNode.nodeValue)) return;
    emojiPattern.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    textNode.nodeValue.replace(emojiPattern, function (match, offset) {
      fragment.appendChild(document.createTextNode(textNode.nodeValue.slice(lastIndex, offset)));
      const icon = document.createElement('span');
      icon.className = 'pixel-icon pixel-icon-generic';
      icon.setAttribute('aria-hidden', 'true');
      fragment.appendChild(icon);
      lastIndex = offset + match.length;
      return match;
    });
    fragment.appendChild(document.createTextNode(textNode.nodeValue.slice(lastIndex)));
    textNode.parentNode.replaceChild(fragment, textNode);
  });
}
runWhenAllReady(replaceEmojiIcons);

// Shared page loader for full loads and fragment navigation.
(function setupPageLoader() {
  const loader = document.getElementById('pageLoadingScreen');
  if (!loader) return;
  let fallbackTimer;

  window.showPageLoader = function () {
    window.clearTimeout(fallbackTimer);
    loader.classList.add('is-active');
    document.body.classList.add('page-is-loading');
    fallbackTimer = window.setTimeout(window.hidePageLoader, 10000);
  };

  window.hidePageLoader = function () {
    window.clearTimeout(fallbackTimer);
    loader.classList.remove('is-active');
    document.body.classList.remove('page-is-loading');
  };

  window.showPageLoader();
  window.addEventListener('load', function () {
    window.setTimeout(window.hidePageLoader, 350);
  }, { once: true });
})();

// Play the shared click effect for buttons, including dynamically rendered ones.
document.addEventListener('click', function (event) {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;

  const soundUrl = document.body.dataset.buttonClickSound;
  if (!soundUrl) return;

  const clickSound = new Audio(soundUrl);
  clickSound.volume = 0.7;
  clickSound.play().catch(function () {
    // Browsers may reject playback when audio has not been unlocked yet.
  });
});

// Start the looping background music and retry after the first user gesture
// when the browser blocks autoplay until interaction.
(function setupBackgroundMusic() {
  const music = document.getElementById('backgroundMusic');
  if (!music) return;

  music.volume = 0.2;
  music.loop = true;

  try {
    const savedTime = Number(localStorage.getItem('digits-background-music-time'));
    if (Number.isFinite(savedTime) && savedTime > 0) {
      music.addEventListener('loadedmetadata', function restorePosition() {
        music.currentTime = Math.min(savedTime, music.duration || savedTime);
        music.removeEventListener('loadedmetadata', restorePosition);
      });
    }
  } catch (error) {
    // Storage may be unavailable in private browsing modes.
  }

  function startMusic() {
    music.play().then(function () {
      document.removeEventListener('pointerdown', startMusic);
      document.removeEventListener('keydown', startMusic);
    }).catch(function () {
      // Autoplay will be retried after the next user gesture.
    });
  }

  function savePosition() {
    try {
      localStorage.setItem('digits-background-music-time', String(music.currentTime));
    } catch (error) {
      // Storage may be unavailable in private browsing modes.
    }
  }

  document.addEventListener('pointerdown', startMusic);
  document.addEventListener('keydown', startMusic);
  window.addEventListener('pagehide', savePosition);
  startMusic();
})();

// ============================================================
// Flash auto-hide (re-bound on every fragment navigation)
// ============================================================
function autoHideFlashMessages() {
  document.querySelectorAll('.flash-message').forEach(function (msg) {
    if (msg.dataset.flashArmed) return; // already had a timer from a prior swap
    msg.dataset.flashArmed = '1';
    setTimeout(function () {
      msg.style.opacity = '0';
      msg.style.transition = 'opacity 0.5s, transform 0.5s';
      msg.style.transform = 'translateY(-6px)';
      setTimeout(function () {
        if (msg.parentNode) msg.remove();
      }, 500);
    }, 5000);
  });
}
runWhenAllReady(autoHideFlashMessages);

// ============================================================
// Password confirmation validation (re-bound after swaps)
// ============================================================
function bindPasswordValidation() {
  document.querySelectorAll('form').forEach(function (form) {
    if (form.dataset.pwdBound) return;
    const passwordField = form.querySelector('#password, #new_password');
    const confirmField = form.querySelector('#confirm_password');
    if (passwordField && confirmField) {
      form.dataset.pwdBound = '1';
      form.addEventListener('submit', function (e) {
        if (passwordField.value !== confirmField.value) {
          e.preventDefault();
          alert('Passwords do not match!');
          confirmField.focus();
        }
      });
    }
  });
}
runWhenAllReady(bindPasswordValidation);

// Lightweight focus trap for modals with .open
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal.open').forEach(function (m) {
      m.classList.remove('open');
      m.style.display = 'none';
      m.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    });
  }
});

function showToast(message, type) {
  const region = document.getElementById('toastRegion');
  if (!region || !message) return;
  const toast = document.createElement('div');
  const tone = type === 'error' ? 'error' : type === 'success' ? 'success' : 'info';
  toast.className = 'toast toast-' + tone;
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  region.appendChild(toast);
  window.setTimeout(function () {
    toast.remove();
  }, 4200);
}
window.showToast = showToast;

document.addEventListener('submit', function (event) {
  const soundUrl = document.body.dataset.buttonClickSound;
  if (!soundUrl) return;
  const submitSound = new Audio(soundUrl);
  submitSound.volume = 0.7;
  submitSound.play().catch(function () {});
});

(function setupNavigationControls() {
  const menu = document.getElementById('primaryMenu');
  const menuToggle = document.getElementById('navToggle');
  const sidebarClose = document.getElementById('sidebarClose');
  const backdrop = document.getElementById('sidebarBackdrop');
  const audioToggle = document.getElementById('audioToggle');
  const music = document.getElementById('backgroundMusic');

  function setMenuOpen(open) {
    if (!menu || !menuToggle) return;
    menu.classList.toggle('is-open', open);
    if (backdrop) backdrop.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    document.body.classList.toggle('sidebar-open', open);
  }

  if (menu && menuToggle) {
    menuToggle.addEventListener('click', function () {
      setMenuOpen(!menu.classList.contains('is-open'));
    });
    if (sidebarClose) sidebarClose.addEventListener('click', function () { setMenuOpen(false); });
    if (backdrop) backdrop.addEventListener('click', function () { setMenuOpen(false); });
    menu.addEventListener('click', function (event) {
      if (event.target.closest('a')) {
        setMenuOpen(false);
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') setMenuOpen(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 768) setMenuOpen(false);
    });
  }

  if (audioToggle && music) {
    audioToggle.addEventListener('click', function () {
      music.muted = !music.muted;
      audioToggle.setAttribute('aria-pressed', String(music.muted));
      audioToggle.setAttribute('aria-label', music.muted ? 'Unmute background music' : 'Mute background music');
      audioToggle.querySelector('.pixel-note').textContent = music.muted ? '×' : '♪';
      try { localStorage.setItem('digits-background-music-muted', String(music.muted)); } catch (error) {}
      showToast(music.muted ? 'Background music muted' : 'Background music on', 'info');
    });
    try {
      const muted = localStorage.getItem('digits-background-music-muted') === 'true';
      music.muted = muted;
      audioToggle.setAttribute('aria-pressed', String(muted));
      audioToggle.setAttribute('aria-label', muted ? 'Unmute background music' : 'Mute background music');
      audioToggle.querySelector('.pixel-note').textContent = muted ? '×' : '♪';
    } catch (error) {}
  }
})();