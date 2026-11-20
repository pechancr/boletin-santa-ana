/* ¡Diay! Santa Ana — «Diay, ¿es cierto?» (beta privada).
   Le habla solo al verificador propio del boletín. El código de acceso lo escribe cada
   persona: nunca va en la URL ni en el repositorio, y solo se guarda en el aparato si
   marca la casilla. Todo lo que llega del servidor se muestra como texto (textContent),
   nunca como HTML. Si el servidor no responde, solo esta página queda sin servicio. */
(function () {
  'use strict';

  var API = 'https://verificador.diaycostarica.com';
  var LLAVE = 'diay-verificador-codigo';
  var MAX_TEXTO = 8000;
  var MAX_IMAGEN = 5 * 1024 * 1024;
  var TIPOS = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  var NO_DISPONIBLE = 'Servicio no disponible por el momento.';
  var VUELTAS_MAX = 200;            // unos 10 minutos a 3 segundos

  var codigo = '';                  // solo en memoria
  var sondeo = null;                // temporizador de la consulta en curso
  var envio = 0;                    // sube con cada envío nuevo: suelta el sondeo anterior
  var avisoPruebas = '';            // el texto del aviso, para ponerlo junto a cada resultado

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, hijos) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === 'texto') n.textContent = v;
      else if (k === 'clase') n.className = v;
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    });
    (hijos || []).forEach(function (h) {
      n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h);
    });
    return n;
  }

  /* ------------------------------------------------------------ aparato */
  function leer() {
    try { return localStorage.getItem(LLAVE) || ''; } catch (e) { return ''; }
  }
  function guardar(v) {
    try { localStorage.setItem(LLAVE, v); } catch (e) {}
  }
  function olvidar() {
    try { localStorage.removeItem(LLAVE); } catch (e) {}
  }

  /* ------------------------------------------------------------ red */
  function pedir(ruta, opciones) {
    opciones = opciones || {};
    return fetch(API + ruta, {
      method: opciones.metodo || 'GET',
      headers: { Authorization: 'Bearer ' + codigo },
      body: opciones.cuerpo,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    }).then(function (r) {
      return r.json().then(null, function () { return {}; }).then(function (datos) {
        return { ok: r.ok, estado: r.status, datos: datos };
      });
    });
  }

  function mensajeError(r) {
    var d = String((r.datos && r.datos.detail) || '').toLowerCase();
    switch (r.estado) {
      case 400: return 'Escribí un mensaje o adjuntá una imagen (jpg, png, gif o webp).';
      case 401: return 'Ese código no es válido. Revisá que esté bien escrito o pedí uno nuevo.';
      case 404: return 'No encontramos esa consulta.';
      case 413: return 'El texto es muy largo (máximo 8 000 caracteres) o la imagen pesa más de 5 MB.';
      case 429:
        return d.indexOf('daily') >= 0
          ? 'Hoy ya usaste todas tus consultas. Probá de nuevo mañana.'
          : 'Demasiados intentos con códigos incorrectos. Esperá unos minutos y volvé a probar.';
      case 503: return 'El servicio se está actualizando. Probá de nuevo en un rato.';
      default: return 'Algo salió mal. Probá de nuevo en un rato.';
    }
  }

  function lista(d) {
    if (Array.isArray(d)) return d;
    if (d && typeof d === 'object') return d.jobs || d.items || d.results || [];
    return [];
  }

  /* ------------------------------------------------------------ texto del resultado */
  /* El resultado es texto plano pensado para chat: *así* es negrita, las direcciones
     http(s) son enlaces y los saltos de línea se conservan (white-space: pre-wrap en el CSS). */
  var PARTES = /\*([^*\n]+)\*|(https?:\/\/[^\s<>"']+)/g;

  function textoRico(cont, texto) {
    /* un regex nuevo por llamada: la negrita se llama a sí misma y no puede compartir lastIndex */
    var re = new RegExp(PARTES, 'g');
    var ultimo = 0, m;
    while ((m = re.exec(texto)) !== null) {
      if (m.index > ultimo) cont.appendChild(document.createTextNode(texto.slice(ultimo, m.index)));
      if (m[1] !== undefined) {
        var fuerte = el('strong');
        textoRico(fuerte, m[1]);
        cont.appendChild(fuerte);
      } else {
        var url = m[2], cola = '', t = url.match(/[.,;:!?)\]]+$/);
        if (t) { cola = t[0]; url = url.slice(0, -cola.length); }
        var valida = true;
        try { new URL(url); } catch (e) { valida = false; }
        if (valida) {
          cont.appendChild(el('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', texto: url }));
        } else {
          cont.appendChild(document.createTextNode(url));
        }
        if (cola) cont.appendChild(document.createTextNode(cola));
      }
      ultimo = re.lastIndex;
    }
    if (ultimo < texto.length) cont.appendChild(document.createTextNode(texto.slice(ultimo)));
  }

  function calificacion(texto) {
    var m = /✅|❌|⚠|❓/.exec(texto || '');
    if (!m) return '';
    return { '✅': 'si', '❌': 'no', '⚠': 'ojo', '❓': 'duda' }[m[0]];
  }

  function fecha(iso) {
    try {
      return new Date(iso).toLocaleString('es-CR', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) {
      return String(iso || '').slice(0, 10);
    }
  }

  function etiqueta(estado) {
    return { processing: 'En proceso', in_review: 'En revisión', done: 'Lista', failed: 'No se pudo completar' }[estado] || '';
  }

  function extracto(texto) {
    var t = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!t) return '(solo imagen)';
    return t.length > 90 ? t.slice(0, 90) + '…' : t;
  }

  /* ------------------------------------------------------------ pintar una consulta */
  function pintarConsulta(cont, j) {
    cont.textContent = '';
    cont.removeAttribute('data-calif');
    if (j.status === 'done' && j.result) {
      var c = calificacion(j.result);
      if (c) cont.setAttribute('data-calif', c);
      var p = el('p', { clase: 'verif__texto' });
      textoRico(p, String(j.result));
      cont.appendChild(p);
      if (avisoPruebas) cont.appendChild(el('p', { clase: 'verif__nota', texto: avisoPruebas }));
    } else if (j.status === 'in_review') {
      cont.appendChild(el('p', { clase: 'verif__texto' }, [
        el('strong', { texto: 'Una persona del equipo lo está revisando. ' }),
        'Esta consulta toca un tema que revisamos a mano antes de responder, y puede tardar horas. ' +
        'Podés cerrar la página y volver más tarde: la vas a encontrar en «Mis consultas».'
      ]));
    } else if (j.status === 'failed') {
      cont.appendChild(el('p', { clase: 'verif__texto', texto: 'No se pudo completar. Intentá de nuevo.' }));
    } else {
      cont.appendChild(el('p', { clase: 'verif__espera' }, [
        el('span', { clase: 'verif__giro', 'aria-hidden': 'true' }),
        'Estamos verificando tu mensaje. Suele tardar uno o dos minutos.'
      ]));
    }
  }

  /* propia: la persona ve lo que mandó. En las publicadas no se muestra el mensaje original
     de otra persona: solo la verificación. */
  function itemConsulta(j, propia) {
    var resumen = el('summary', {}, [
      el('span', { clase: 'verif__fecha', texto: fecha(j.published_at && !propia ? j.published_at : j.created_at) })
    ]);
    if (propia) resumen.appendChild(el('span', { clase: 'verif__chip', texto: etiqueta(j.status) }));
    if (propia) resumen.appendChild(el('span', { clase: 'verif__extracto', texto: extracto(j.text) }));
    else resumen.appendChild(el('span', { clase: 'verif__extracto', texto: extracto(String(j.result || '').replace(/[*]/g, '')) }));

    var detalle = el('div', { clase: 'verif__detalle' });
    if (propia) {
      if (j.text) detalle.appendChild(el('p', { clase: 'verif__enviado', texto: 'Enviaste: ' + j.text }));
      if (j.images) detalle.appendChild(el('p', { clase: 'verif__enviado', texto: 'Con ' + j.images + (j.images === 1 ? ' imagen.' : ' imágenes.') }));
    }
    var res = el('div', { clase: 'verif__resultado' });
    pintarConsulta(res, j);
    detalle.appendChild(res);
    return el('details', { clase: 'verif__item' }, [resumen, detalle]);
  }

  function pintarLista(cont, items, vacio, propia) {
    cont.textContent = '';
    if (!items.length) {
      cont.appendChild(el('p', { clase: 'verif__vacio', texto: vacio }));
      return;
    }
    items.forEach(function (j) { cont.appendChild(itemConsulta(j, propia)); });
  }

  function cargarMis() {
    var cont = $('v-mis');
    if (!cont) return;
    pedir('/v1/jobs?limit=20').then(function (r) {
      if (r.ok) pintarLista(cont, lista(r.datos), 'Todavía no hiciste ninguna consulta.', true);
      else if (r.estado === 401) caduco();
    }, function () {});
  }

  /* ------------------------------------------------------------ envío y seguimiento */
  function seguir(id, mio, vueltas, fallos) {
    clearTimeout(sondeo);
    pedir('/v1/jobs/' + encodeURIComponent(id)).then(function (r) {
      if (mio !== envio) return;
      if (!r.ok) {
        if (r.estado === 401) return caduco();
        return error('v-error-envio', mensajeError(r));
      }
      var j = r.datos;
      pintarConsulta($('v-resultado'), j);
      if (j.status === 'processing') {
        if (vueltas > VUELTAS_MAX) {
          return error('v-error-envio', 'Está tardando más de lo normal. Volvé a mirar en «Mis consultas» en un rato.');
        }
        sondeo = setTimeout(function () { seguir(id, mio, vueltas + 1, 0); }, 3000);
      } else if (j.status === 'in_review') {
        cargarMis();
        sondeo = setTimeout(function () { seguir(id, mio, vueltas + 1, 0); }, 60000);
      } else {
        cargarMis();
      }
    }, function () {
      if (mio !== envio) return;
      if (fallos < 3) {
        sondeo = setTimeout(function () { seguir(id, mio, vueltas, fallos + 1); }, 5000);
      } else {
        error('v-error-envio', 'Perdimos la conexión con el servicio. Tu consulta queda en «Mis consultas»; volvé a mirar en un rato.');
      }
    });
  }

  function error(id, texto) {
    var p = $(id);
    if (!p) return;
    p.textContent = texto || '';
    p.hidden = !texto;
  }

  function enviar(ev) {
    ev.preventDefault();
    error('v-error-envio', '');
    var texto = $('v-texto').value.trim();
    var archivo = $('v-imagen').files[0];
    if (!texto && !archivo) return error('v-error-envio', 'Escribí un mensaje o adjuntá una imagen.');
    if (texto.length > MAX_TEXTO) return error('v-error-envio', 'El texto es muy largo: el máximo es 8 000 caracteres.');
    if (archivo && TIPOS.indexOf(archivo.type) < 0) return error('v-error-envio', 'La imagen tiene que ser jpg, png, gif o webp.');
    if (archivo && archivo.size > MAX_IMAGEN) return error('v-error-envio', 'La imagen pesa más de 5 MB.');

    var boton = $('v-enviar');
    boton.disabled = true;
    var fd = new FormData();
    if (texto) fd.append('text', texto);
    if (archivo) fd.append('image', archivo);

    pedir('/v1/jobs', { metodo: 'POST', cuerpo: fd }).then(function (r) {
      boton.disabled = false;
      if (!r.ok) {
        if (r.estado === 401) return caduco();
        return error('v-error-envio', mensajeError(r));
      }
      var d = r.datos || {};
      if (typeof d.remaining_today === 'number') {
        $('v-quedan').textContent = d.remaining_today === 0 ? 'Ya usaste todas tus consultas de hoy.'
          : d.remaining_today === 1 ? 'Te queda 1 consulta hoy.' : 'Te quedan ' + d.remaining_today + ' consultas hoy.';
      }
      $('v-texto').value = '';
      $('v-imagen').value = '';
      cuenta();
      envio += 1;
      var res = $('v-resultado');
      res.hidden = false;
      pintarConsulta(res, { status: d.status || 'processing' });
      res.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (d.id) seguir(d.id, envio, 0, 0);
      cargarMis();
    }, function () {
      boton.disabled = false;
      error('v-error-envio', NO_DISPONIBLE);
    });
  }

  function cuenta() {
    var n = $('v-texto').value.length;
    $('v-cuenta').textContent = n.toLocaleString('es-CR') + ' de 8 000 caracteres';
  }

  /* ------------------------------------------------------------ entrar y salir */
  function construirApp(publicadas) {
    var app = $('v-app');
    app.textContent = '';

    var form = el('form', { clase: 'verif__panel', id: 'v-form-envio', novalidate: true }, [
      el('h2', { texto: 'Mandá tu mensaje' }),
      el('p', { clase: 'verif__ayuda', texto: 'Pegá el mensaje dudoso y, si querés, adjuntá una captura. Antes de enviar una foto, fijate que no muestre datos personales.' }),
      el('label', { 'for': 'v-texto', texto: 'Mensaje' }),
      el('textarea', { id: 'v-texto', name: 'text', rows: '7', maxlength: String(MAX_TEXTO) }),
      el('p', { clase: 'verif__cuenta', id: 'v-cuenta' }),
      el('label', { 'for': 'v-imagen', texto: 'Imagen (opcional: jpg, png, gif o webp, hasta 5 MB)' }),
      el('input', { id: 'v-imagen', name: 'image', type: 'file', accept: TIPOS.join(',') }),
      el('p', { clase: 'verif__error', id: 'v-error-envio', role: 'alert', hidden: true }),
      el('button', { clase: 'boton', id: 'v-enviar', type: 'submit', texto: 'Verificar' }),
      el('p', { clase: 'verif__quedan', id: 'v-quedan', role: 'status' })
    ]);
    form.addEventListener('submit', enviar);
    form.querySelector('#v-texto').addEventListener('input', cuenta);

    var resultado = el('div', { clase: 'verif__resultado', id: 'v-resultado', 'aria-live': 'polite', hidden: true });

    var salir = el('button', { clase: 'boton boton--suave', type: 'button', texto: 'Salir y olvidar el código en este aparato' });
    salir.addEventListener('click', cerrarSesion);

    app.appendChild(form);
    app.appendChild(resultado);
    app.appendChild(el('h2', { texto: 'Mis consultas' }));
    app.appendChild(el('div', { clase: 'verif__lista', id: 'v-mis' }));
    app.appendChild(el('h2', { texto: 'Verificaciones publicadas' }));
    var pub = el('div', { clase: 'verif__lista', id: 'v-publicadas' });
    pintarLista(pub, lista(publicadas), 'Todavía no hay verificaciones publicadas.', false);
    app.appendChild(pub);
    app.appendChild(salir);

    app.hidden = false;
    $('v-entrada').hidden = true;
    cuenta();
    cargarMis();
  }

  function entrar(valor, recordar, silencioso) {
    codigo = valor;
    return pedir('/v1/published?limit=50').then(function (r) {
      if (r.ok) {
        if (recordar) guardar(valor); else olvidar();
        construirApp(r.datos);
        return true;
      }
      codigo = '';
      if (r.estado === 401) olvidar();
      if (!silencioso) error('v-error-codigo', mensajeError(r));
      return false;
    }, function () {
      codigo = '';
      if (!silencioso) error('v-error-codigo', NO_DISPONIBLE);
      return false;
    });
  }

  function volverAlInicio() {
    clearTimeout(sondeo);
    envio += 1;
    codigo = '';
    var app = $('v-app');
    app.textContent = '';
    app.hidden = true;
    $('v-codigo').value = '';
    $('v-recordar').checked = false;
    $('v-entrada').hidden = false;
  }

  function cerrarSesion() {
    olvidar();
    volverAlInicio();
  }

  function caduco() {
    olvidar();
    volverAlInicio();
    error('v-error-codigo', 'Tu código ya no es válido. Pedí uno nuevo si lo necesitás.');
  }

  /* ------------------------------------------------------------ arranque */
  function sinServicio() {
    var estado = $('v-estado');
    estado.textContent = '';
    estado.appendChild(document.createTextNode(NO_DISPONIBLE + ' '));
    var otra = el('button', { clase: 'boton boton--suave', type: 'button', texto: 'Probar de nuevo' });
    otra.addEventListener('click', arrancar);
    estado.appendChild(otra);
    estado.hidden = false;
    $('v-entrada').hidden = true;
    $('v-app').hidden = true;
  }

  function arrancar() {
    $('v-estado').hidden = true;
    fetch(API + '/v1/status', { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (r) {
        if (!r.ok) throw new Error('estado');
        return r.json();
      })
      .then(function (d) {
        if (d && d.notice) {
          avisoPruebas = String(d.notice);
          $('v-aviso-texto').textContent = avisoPruebas;
        }
        $('v-entrada').hidden = !!codigo;
        var guardado = leer();
        if (guardado && !codigo) {
          $('v-recordar').checked = true;
          entrar(guardado, true, true);
        }
      })
      .then(null, sinServicio);
  }

  function alEnviarCodigo(ev) {
    ev.preventDefault();
    error('v-error-codigo', '');
    var valor = $('v-codigo').value.trim();
    if (!valor) return error('v-error-codigo', 'Escribí tu código de acceso.');
    var boton = $('v-entrar');
    boton.disabled = true;
    entrar(valor, $('v-recordar').checked, false).then(function () { boton.disabled = false; });
  }

  /* El script va con defer: el HTML ya está leído cuando corre. */
  if ($('v-form-codigo')) {
    $('v-form-codigo').addEventListener('submit', alEnviarCodigo);
    arrancar();
  }
})();
