/* Cotizador de renta de Molino. Corre en el navegador y lee catalogo_renta.json.
   Si cambia una tarifa, solo se reemplaza el JSON. */
(function () {
  'use strict';

  /* ===== CONSTANTES FÁCILES DE CAMBIAR ===== */
  var MULT = { 1: 1, 2: 1.7, 3: 2.2, 4: 2.65, 5: 3.1, 6: 3.55, 7: 4.0 };
  var SEMANA_EXTRA = 3.75;               // cada semana completa adicional (propuesta a validar)
  var MAX_DIAS = 30;                    // más de 30 días: cotizar por WhatsApp
  var DIAS_PROVISIONALES = [];          // días con tarifa provisional (hoy ninguno)
  var REDONDEO_DEPOSITO = 500;          // PENDIENTE: redondeo del depósito
  var REDONDEO_TOTAL = 10;              // PENDIENTE: redondeo de los totales
  var WHATSAPP = '524794822386';
  var CLAVE = 'molino-renta-v1';
  var NIVELES = ['estudiante', 'independiente', 'comercial'];
  var NOMBRE = { estudiante: 'Estudiante', independiente: 'Cine independiente', comercial: 'Comercial' };

  var data = null, K = {}, P = {};
  var st = { nivel: 'independiente', dias: 1, kits: {}, piezas: {} };
  var abiertas = {};

  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  var mx = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  function fmt(n) { return mx.format(n); }
  function mult(d) {
    if (d <= 7) return MULT[d];
    var w = Math.floor(d / 7), r = d % 7;
    return MULT[7] + SEMANA_EXTRA * (w - 1) + (r ? MULT[r] : 0);
  }
  function redondea(n, paso) { return Math.round(n / paso) * paso; }

  /* ---------- persistencia ---------- */
  function guarda() { try { localStorage.setItem(CLAVE, JSON.stringify(st)); } catch (e) {} }
  function carga() {
    try {
      var s = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (!s) return;
      if (NIVELES.indexOf(s.nivel) >= 0) st.nivel = s.nivel;
      if (+s.dias >= 1 && +s.dias <= MAX_DIAS) st.dias = Math.floor(+s.dias);
      Object.keys(s.kits || {}).forEach(function (id) { if (K[id] && s.kits[id] > 0) st.kits[id] = s.kits[id]; });
      Object.keys(s.piezas || {}).forEach(function (id) { if (P[id] && P[id].se_renta === 'suelto' && s.piezas[id] > 0) st.piezas[id] = s.piezas[id]; });
    } catch (e) {}
  }

  /* ---------- estado y disponibilidad ---------- */
  function uso(s) {
    var u = {};
    Object.keys(s.kits).forEach(function (kid) {
      K[kid].piezas.forEach(function (pp) { u[pp.id] = (u[pp.id] || 0) + pp.cantidad * s.kits[kid]; });
    });
    Object.keys(s.piezas).forEach(function (id) { u[id] = (u[id] || 0) + s.piezas[id]; });
    return u;
  }
  function conflicto(s) {
    var u = uso(s), ids = Object.keys(u);
    for (var i = 0; i < ids.length; i++) {
      if (u[ids[i]] > P[ids[i]].cantidad) return ids[i];
    }
    return null;
  }
  function mensajeConflicto(pid, tipo, id) {
    var p = P[pid];
    return '«' + p.nombre + '»: ' + (p.cantidad === 1 ? 'solo hay 1 disponible.' : 'solo hay ' + p.cantidad + ' disponibles.');
  }
  function intenta(tipo, id) {
    var copia = { kits: Object.assign({}, st.kits), piezas: Object.assign({}, st.piezas) };
    copia[tipo === 'kit' ? 'kits' : 'piezas'][id] = (copia[tipo === 'kit' ? 'kits' : 'piezas'][id] || 0) + 1;
    var c = conflicto(copia);
    if (c) { aviso(mensajeConflicto(c, tipo, id)); return false; }
    st[tipo === 'kit' ? 'kits' : 'piezas'] = copia[tipo === 'kit' ? 'kits' : 'piezas'];
    return true;
  }

  /* ---------- cálculo ---------- */
  function calcula(nivel) {
    var porDia = 0, base = 0;
    Object.keys(st.kits).forEach(function (id) { porDia += K[id].tarifa_dia[nivel] * st.kits[id]; });
    Object.keys(st.piezas).forEach(function (id) { porDia += P[id].tarifa_dia[nivel] * st.piezas[id]; });
    // Depósito: los depósitos del JSON ya vienen por nivel. Se suman, se redondea y se aplica el tope.
    Object.keys(st.kits).forEach(function (id) { base += K[id].deposito[nivel] * st.kits[id]; });
    Object.keys(st.piezas).forEach(function (id) { base += P[id].deposito_base[nivel] * st.piezas[id]; });
    var tope = data.niveles[nivel].deposito_tope;
    var dep = base ? Math.min(tope, redondea(base, REDONDEO_DEPOSITO)) : 0;
    var m = mult(st.dias);
    return { porDia: porDia, total: redondea(porDia * m, REDONDEO_TOTAL), deposito: dep };
  }
  function cuenta() {
    var n = 0;
    Object.keys(st.kits).forEach(function (i) { n += st.kits[i]; });
    Object.keys(st.piezas).forEach(function (i) { n += st.piezas[i]; });
    return n;
  }

  /* ---------- aviso (toast) ---------- */
  var toastT;
  function aviso(txt) {
    var t = $('#toast'); t.textContent = txt; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 5000);
  }

  /* ---------- imágenes ---------- */
  var ICONO = '<svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="14" width="36" height="24" rx="3"/><circle cx="24" cy="26" r="7"/><path d="M16 14l3-5h10l3 5"/></svg>';
  function foto(item) {
    var box = el('div', 'thumb');
    function placeholder() {
      box.innerHTML = '';
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', 'Foto pendiente: ' + item.nombre);
      var i = el('span', 'ph'); i.innerHTML = ICONO; box.appendChild(i);
    }
    if (!item.imagen) { placeholder(); return box; }
    var img = new Image();
    img.alt = 'Foto de ' + item.nombre;
    img.loading = 'lazy';
    img.onerror = placeholder;
    img.src = item.imagen.replace(/^\//, '');
    box.appendChild(img);
    return box;
  }

  /* ---------- selector de nivel (se repite en catálogo y cotizador) ---------- */
  function montaNiveles() {
    document.querySelectorAll('.nivel-group').forEach(function (fs) {
      var grp = fs.getAttribute('data-grp');
      NIVELES.forEach(function (n) {
        var lab = el('label', 'pill');
        var inp = document.createElement('input');
        inp.type = 'radio'; inp.name = 'nivel-' + grp; inp.value = n; inp.checked = st.nivel === n;
        inp.addEventListener('change', function () { st.nivel = n; sincronizaNivel(); actualizaPrecios(); renderCarrito(); guarda(); });
        lab.appendChild(inp); lab.appendChild(el('span', null, NOMBRE[n]));
        fs.appendChild(lab);
      });
    });
  }
  function sincronizaNivel() {
    document.querySelectorAll('.nivel-group input').forEach(function (i) { i.checked = i.value === st.nivel; });
  }

  /* ---------- catálogo ---------- */
  function montaKits() {
    var cont = $('#kits'); cont.innerHTML = '';
    data.kits.forEach(function (k) {
      var row = el('article', 'kit');
      row.appendChild(foto(k));
      var info = el('div', 'kit-info');
      info.appendChild(el('h4', null, k.nombre));
      info.appendChild(el('p', 'para', k.para_que));
      info.appendChild(el('p', 'small', 'Incluye: ' + k.incluye));
      row.appendChild(info);
      var pr = el('div', 'kit-precios');
      NIVELES.forEach(function (n) {
        var b = el('div', 'precio'); b.setAttribute('data-nivel', n);
        b.appendChild(el('span', 'small', NOMBRE[n]));
        b.appendChild(el('b', null, fmt(k.tarifa_dia[n]) + ' / día'));
        b.appendChild(el('span', 'small', '3 días: ' + fmt(k.tarifa_3_dias[n])));
        pr.appendChild(b);
      });
      row.appendChild(pr);
      var acc = el('div', 'kit-acc');
      var btn = el('button', 'btn', 'Agregar al cotizador'); btn.type = 'button'; btn.setAttribute('data-add-kit', k.id);
      btn.addEventListener('click', function () { agrega('kit', k.id); });
      acc.appendChild(btn);
      acc.appendChild(el('span', 'small en-cot', '')).setAttribute('data-cuenta', 'k-' + k.id);
      row.appendChild(acc);
      cont.appendChild(row);
    });
  }

  function montaPiezas() {
    var cont = $('#piezas'); cont.innerHTML = '';
    var cats = {}, orden = [];
    data.piezas.forEach(function (p) {
      if (p.se_renta !== 'suelto') return;
      if (!cats[p.categoria]) { cats[p.categoria] = []; orden.push(p.categoria); }
      cats[p.categoria].push(p);
    });
    orden.forEach(function (c, idx) {
      var d = document.createElement('details'); d.className = 'cat';
      if (abiertas[c] === undefined) abiertas[c] = idx === 0;
      d.open = abiertas[c];
      d.addEventListener('toggle', function () { abiertas[c] = d.open; });
      var s = document.createElement('summary');
      s.appendChild(el('span', null, c)); s.appendChild(el('span', 'small', cats[c].length + ' piezas'));
      d.appendChild(s);
      cats[c].forEach(function (p) {
        var r = el('div', 'pieza');
        r.appendChild(foto(p));
        var info = el('div', 'pieza-info');
        info.appendChild(el('b', null, p.nombre));
        var meta = el('div', 'meta');
        if (p.cantidad > 1) meta.appendChild(el('span', 'small', p.cantidad + ' disponibles'));
        info.appendChild(meta);
        r.appendChild(info);
        var pr = el('div', 'pieza-precio'); pr.setAttribute('data-precio-pieza', p.id);
        r.appendChild(pr);
        var acc = el('div', 'kit-acc');
        if (!p.tarifa_dia) {
          var wa = el('a', 'btn ghost', 'Preguntar tarifa');
          wa.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hola, me interesa rentar: ' + p.nombre + '. ¿Cuál es la tarifa?');
          wa.setAttribute('aria-label', 'Preguntar la tarifa por WhatsApp: ' + p.nombre);
          acc.appendChild(wa);
        } else {
          var btn = el('button', 'btn', 'Agregar'); btn.type = 'button';
          btn.setAttribute('aria-label', 'Agregar al cotizador: ' + p.nombre);
          btn.addEventListener('click', function () { agrega('pieza', p.id); });
          acc.appendChild(btn);
          acc.appendChild(el('span', 'small en-cot', '')).setAttribute('data-cuenta', 'p-' + p.id);
        }
        r.appendChild(acc);
        d.appendChild(r);
      });
      cont.appendChild(d);
    });
  }

  function actualizaPrecios() {
    document.querySelectorAll('.kit .precio').forEach(function (b) { b.classList.toggle('activo', b.getAttribute('data-nivel') === st.nivel); });
    document.querySelectorAll('[data-precio-pieza]').forEach(function (e) {
      var p = P[e.getAttribute('data-precio-pieza')];
      e.textContent = p.tarifa_dia ? fmt(p.tarifa_dia[st.nivel]) + ' / día' : 'Tarifa por confirmar';
    });
  }
  function actualizaCuentas() {
    document.querySelectorAll('[data-cuenta]').forEach(function (e) {
      var v = e.getAttribute('data-cuenta'), t = v.charAt(0), id = v.slice(2);
      var n = (t === 'k' ? st.kits[id] : st.piezas[id]) || 0;
      e.textContent = n ? 'En tu cotización: ' + n : '';
    });
  }

  /* ---------- acciones ---------- */
  function agrega(tipo, id) {
    if (!intenta(tipo, id)) return;
    var nombre = tipo === 'kit' ? K[id].nombre : P[id].nombre;
    aviso('Agregado: ' + nombre);
    cambia();
  }
  function quita(tipo, id) {
    var o = tipo === 'kit' ? st.kits : st.piezas;
    if (o[id] > 1) o[id]--; else delete o[id];
    cambia();
  }
  function elimina(tipo, id) { delete (tipo === 'kit' ? st.kits : st.piezas)[id]; cambia(); }
  function cambia() { actualizaCuentas(); renderCarrito(); guarda(); }

  /* ---------- cotizador ---------- */
  function renderCarrito(enfoca) {
    var ul = $('#carrito'); ul.innerHTML = '';
    var items = [];
    Object.keys(st.kits).forEach(function (id) { items.push({ tipo: 'kit', id: id, q: st.kits[id], obj: K[id] }); });
    Object.keys(st.piezas).forEach(function (id) { items.push({ tipo: 'pieza', id: id, q: st.piezas[id], obj: P[id] }); });
    if (!items.length) {
      var v = el('li', 'vacio');
      v.appendChild(el('p', null, 'Tu cotización está vacía.'));
      var a = el('a', 'link', 'Elegir kits o piezas'); a.href = '#catalogo'; v.appendChild(a);
      ul.appendChild(v);
    }
    items.forEach(function (it) {
      var li = el('li', 'item');
      var t = el('div', 'item-t');
      t.appendChild(el('b', null, it.obj.nombre));
      t.appendChild(el('span', 'small', (it.tipo === 'kit' ? 'Kit' : 'Pieza suelta') + ', ' + fmt(it.obj.tarifa_dia[st.nivel]) + ' / día'));
      li.appendChild(t);
      var q = el('div', 'qty');
      var menos = el('button', 'qb', '−'); menos.type = 'button'; menos.setAttribute('aria-label', 'Quitar una unidad de ' + it.obj.nombre); menos.setAttribute('data-k', it.tipo + it.id + '-');
      menos.addEventListener('click', function () { quita(it.tipo, it.id); enfocaClave(it.tipo + it.id + '-'); });
      var num = el('span', 'qn', String(it.q)); num.setAttribute('aria-label', it.q + ' unidades');
      var mas = el('button', 'qb', '+'); mas.type = 'button'; mas.setAttribute('aria-label', 'Agregar una unidad de ' + it.obj.nombre); mas.setAttribute('data-k', it.tipo + it.id + '+');
      mas.addEventListener('click', function () { agrega(it.tipo, it.id); enfocaClave(it.tipo + it.id + '+'); });
      q.appendChild(menos); q.appendChild(num); q.appendChild(mas);
      li.appendChild(q);
      var x = el('button', 'qx', 'Quitar'); x.type = 'button'; x.setAttribute('aria-label', 'Quitar de la cotización: ' + it.obj.nombre);
      x.addEventListener('click', function () { elimina(it.tipo, it.id); });
      li.appendChild(x);
      ul.appendChild(li);
    });
    renderTotales(items.length > 0);
    renderSugerencias();
    renderBarra();
  }
  function enfocaClave(k) { var b = document.querySelector('[data-k="' + k + '"]'); if (b) b.focus(); }

  function renderTotales(hay) {
    var box = $('#totales'); box.innerHTML = '';
    var enviar = $('#enviar');
    if (!hay) {
      box.appendChild(el('p', 'small', 'Agrega un kit o una pieza para ver tu total.'));
      enviar.setAttribute('aria-disabled', 'true'); enviar.href = 'https://wa.me/' + WHATSAPP;
      return;
    }
    var c = calcula(st.nivel), com = calcula('comercial');
    var m = mult(st.dias);
    function fila(label, valor, grande) {
      var r = el('div', 'tot' + (grande ? ' grande' : ''));
      r.appendChild(el('span', null, label)); r.appendChild(el('b', null, valor)); box.appendChild(r);
    }
    fila('Total por día', fmt(c.porDia));
    fila('Total por ' + st.dias + (st.dias === 1 ? ' día' : ' días') + (DIAS_PROVISIONALES.indexOf(st.dias) >= 0 ? ' (provisional)' : ''), fmt(c.total), true);
    fila('Depósito estimado', fmt(c.deposito));
    if (st.nivel !== 'comercial') {
      var ahorro = com.total - c.total;
      if (ahorro > 0) fila('Ahorras frente a la tarifa comercial', fmt(ahorro));
    }
    box.appendChild(el('p', 'small', 'Nivel: ' + NOMBRE[st.nivel] + '. Sin IVA. El depósito es un estimado y se reembolsa al devolver el equipo completo y sin daños.'));
    enviar.removeAttribute('aria-disabled');
    enviar.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(resumen());
  }

  function renderBarra() {
    var n = cuenta(), bar = $('#cartbar');
    if (!n) { bar.hidden = true; return; }
    var c = calcula(st.nivel);
    $('#cartbar-txt').textContent = n + (n === 1 ? ' elemento' : ' elementos') + ' en tu cotización, ' + fmt(c.total) + ' por ' + st.dias + (st.dias === 1 ? ' día' : ' días');
    bar.hidden = false;
  }

  function renderSugerencias() {
    var box = $('#sugerencias'); box.innerHTML = '';
    data.kits.forEach(function (k) {
      if (st.kits[k.id]) return;
      var coin = [], suelto = 0;
      k.piezas.forEach(function (kp) {
        var q = st.piezas[kp.id];
        if (q && P[kp.id].se_renta === 'suelto') { coin.push(P[kp.id].nombre); suelto += P[kp.id].tarifa_dia[st.nivel] * Math.min(q, kp.cantidad); }
      });
      if (coin.length < 2 || coin.length * 2 < k.piezas.length) return;
      var precio = k.tarifa_dia[st.nivel], dif = suelto - precio;
      var d = el('div', 'sugerencia');
      var txt = '«' + coin.join(', ') + '» forman parte del kit «' + k.nombre + '». ';
      txt += dif > 0 ? 'Con el kit pagas ' + fmt(precio) + ' al día y ahorras ' + fmt(dif) + ' al día.' : 'Por ' + fmt(-dif) + ' más al día, el kit incluye también el resto de sus piezas.';
      d.appendChild(el('p', null, txt));
      var b = el('button', 'btn ghost', 'Cambiar por el kit'); b.type = 'button';
      b.addEventListener('click', function () {
        var antes = JSON.stringify(st.piezas);
        k.piezas.forEach(function (kp) {
          if (st.piezas[kp.id] && P[kp.id].se_renta === 'suelto') { var q = st.piezas[kp.id] - kp.cantidad; if (q > 0) st.piezas[kp.id] = q; else delete st.piezas[kp.id]; }
        });
        if (!intenta('kit', k.id)) { st.piezas = JSON.parse(antes); return; }
        aviso('Cambiaste por el kit: ' + k.nombre); cambia();
      });
      d.appendChild(b);
      box.appendChild(d);
    });
  }

  /* ---------- resumen ---------- */
  function resumen() {
    var l = ['Hola, me interesa rentar equipo de Molino Productora.', '', 'Nivel: ' + NOMBRE[st.nivel], 'Duración: ' + st.dias + (st.dias === 1 ? ' día' : ' días'), 'Equipo:'];
    Object.keys(st.kits).forEach(function (id) { l.push('- ' + st.kits[id] + ' × ' + K[id].nombre + ' (kit)'); });
    Object.keys(st.piezas).forEach(function (id) { l.push('- ' + st.piezas[id] + ' × ' + P[id].nombre); });
    var c = calcula(st.nivel);
    l.push('', 'Total estimado: ' + fmt(c.total) + ' (sin IVA)', 'Depósito estimado: ' + fmt(c.deposito), '', 'Fechas: __', 'Proyecto: __', 'Origen: sitio de Molino, cotizador');
    return l.join('\n');
  }

  /* ---------- tabla de días ---------- */
  function montaDias() {
    var ul = $('#dias-lista'), sel = $('#dias');
    for (var d = 1; d <= MAX_DIAS; d++) {
      if (d <= 7) {
        var li = el('li', DIAS_PROVISIONALES.indexOf(d) >= 0 ? 'prov' : null);
        li.appendChild(el('b', null, d + (d === 1 ? ' día' : ' días')));
        li.appendChild(el('span', null, '× ' + String(MULT[d]).replace('.', ',')));
        ul.appendChild(li);
      }
      var o = document.createElement('option'); o.value = d;
      o.textContent = d + (d === 1 ? ' día' : ' días') + (d >= 7 && d % 7 === 0 ? ' (' + (d / 7) + (d === 7 ? ' semana)' : ' semanas)') : '');
      sel.appendChild(o);
    }
    var lw = el('li', null); lw.appendChild(el('b', null, 'Semana extra')); lw.appendChild(el('span', null, '× ' + String(SEMANA_EXTRA).replace('.', ','))); ul.appendChild(lw);
    sel.value = String(st.dias);
    sel.addEventListener('change', function () { st.dias = +sel.value; notaDias(); renderCarrito(); guarda(); });
    notaDias();
  }
  function notaDias() {
    $('#dias-nota').textContent = DIAS_PROVISIONALES.indexOf(st.dias) >= 0 ? 'La tarifa de ' + st.dias + ' días es provisional.' : '';
  }

  /* ---------- botones ---------- */
  function conecta() {
    $('#vaciar').addEventListener('click', function () { st.kits = {}; st.piezas = {}; cambia(); aviso('Vaciaste tu cotización.'); });
    $('#copiar').addEventListener('click', function () {
      if (!cuenta()) { aviso('Agrega algo a tu cotización primero.'); return; }
      var t = resumen();
      function respaldo() {
        var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); aviso('Resumen copiado.'); } catch (e) { aviso('No se pudo copiar. Usa el botón de WhatsApp.'); }
        document.body.removeChild(ta);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { aviso('Resumen copiado.'); }, respaldo);
      else respaldo();
    });
    $('#enviar').addEventListener('click', function (e) { if (this.getAttribute('aria-disabled') === 'true') { e.preventDefault(); aviso('Agrega algo a tu cotización para enviarla.'); } });
    var cop = $('#wa-cop');
    if (cop) cop.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hola, tengo un proyecto y me interesa coproducir con Molino Productora.\nProyecto: __\nOrigen: sitio de Molino, coproducción');
  }

  /* ---------- arranque ---------- */
  function arranca(json) {
    data = json;
    data.kits.forEach(function (k) { K[k.id] = k; });
    data.piezas.forEach(function (p) { P[p.id] = p; });
    carga();
    montaNiveles(); montaDias(); montaKits(); montaPiezas();
    actualizaPrecios(); actualizaCuentas(); renderCarrito(); conecta();
  }
  fetch('catalogo_renta.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(arranca).catch(function () {
    var e = $('#cat-error'); e.hidden = false;
    e.textContent = 'No pudimos cargar el catálogo. Recarga la página o escríbenos por WhatsApp.';
    var k = $('#kits'); if (k) k.innerHTML = '';
  });
})();
