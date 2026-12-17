(function () {
  var menu = document.getElementById('menu'), openB = document.getElementById('open'), closeB = document.getElementById('close');
  function setOpen(v) {
    menu.hidden = !v; openB.setAttribute('aria-expanded', String(v));
    document.body.style.overflow = v ? 'hidden' : '';
    if (v) closeB.focus(); else openB.focus();
  }
  openB.addEventListener('click', function () { setOpen(true); });
  closeB.addEventListener('click', function () { setOpen(false); });
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) { menu.hidden = true; openB.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) setOpen(false); });
})();
