// Desktop overlay: fetch the access-checked conversation page into a dialog.
// On narrow viewports the same URL is a full page (CSS media query + link).
(function () {
  var overlay = document.getElementById('conversation-overlay');
  if (!overlay) return;
  if (window.matchMedia('(max-width: 700px)').matches) { overlay.classList.add('full-page'); return; }
  overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
})();
