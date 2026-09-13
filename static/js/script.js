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

  music.volume = 0.6;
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

// Auth submit popup loader: show an overlay immediately on the login/register
// submit click / Enter path, then let the Flask backend continue handling
// the auth request.
function ensureAuthLoadingOverlay() {
  const existingOverlay = document.getElementById('authLoadingOverlay');
  if (existingOverlay) return existingOverlay;

  const overlay = document.createElement('div');
  overlay.id = 'authLoadingOverlay';
  overlay.className = 'auth-overlay-loader';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = '' +
    '<div class="auth-loader-card">' +
    '  <img src="/static/img/loading.gif" alt="" />' +
    '  <div class="auth-loader-title">Loading...</div>' +
    '  <div class="auth-loader-subtitle">Please wait</div>' +
    '</div>';
  document.body.appendChild(overlay);
  return overlay;
}

function showAuthLoadingOverlay() {
  const overlay = ensureAuthLoadingOverlay();
  overlay.classList.add('visible');
}

function bindAuthSubmitLoading() {
  ensureAuthLoadingOverlay();

  document.querySelectorAll('form').forEach(function (form) {
    if (!form.querySelector('button.auth-submit-button')) return;
    if (form.dataset.authLoaderBound === '1') return;
    form.dataset.authLoaderBound = '1';

    form.addEventListener('submit', function () {
      showAuthLoadingOverlay();
    });
  });

  document.querySelectorAll('button.auth-submit-button').forEach(function (button) {
    if (button.dataset.authLoaderBound === '1') return;
    button.dataset.authLoaderBound = '1';

    button.addEventListener('click', function () {
      showAuthLoadingOverlay();
    });
  });
}
runWhenAllReady(bindAuthSubmitLoading);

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