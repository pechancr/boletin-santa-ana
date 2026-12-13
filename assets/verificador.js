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
  var MAX_IMAGEN = 5 * 1024 * 1024; // lo que acepta el servidor, ya limpia
  var MAX_ORIGINAL = 25 * 1024 * 1024; // lo que se acepta elegir: al limpiarla se achica
  var LADO_MAX = 2560;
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

  /* El resultado trae, en texto plano: un título («Verificación»), una o más afirmaciones
     (una línea con su calificación ✅ ❌ ⚠️ ❓, su explicación y sus fuentes, una por línea),
     «Respaldo de la evidencia: NN %» y, a veces, solo párrafos (una opinión). Se parte en
     piezas y cada una se pinta aparte; lo que no se reconoce queda como párrafo, sin perderse. */
  var SIMBOLO = { '✅': 'si', '❌': 'no', '⚠': 'ojo', '❓': 'duda' };
  var SELLO = { si: '✓ Cierto', no: '✕ Falso', ojo: '! Con reservas', duda: '? Sin comprobar' };
  var GRAVEDAD = { no: 4, ojo: 3, duda: 2, si: 1 };
  var RE_CALIF = /^\s*\*?\s*(✅|❌|⚠|❓)️?\s*/;
  var RE_RESPALDO = /respaldo de la evidencia\D{0,5}(\d{1,3})\s*%/i;
  var RE_TITULO = /^\s*\*?\s*verificaci[oó]n\s*\*?\s*$/i;
  var RE_SOLO_URL = /^https?:\/\/\S+$/;

  function parsear(texto) {
    var items = [], af = null, parrafo = [];
    function cerrarParrafo() {
      if (parrafo.length) { items.push({ tipo: 'parrafo', texto: parrafo.join('\n') }); parrafo = []; }
    }
    String(texto || '').split('\n').forEach(function (linea) {
      var t = linea.trim(), m;
      if (!t) { af = null; cerrarParrafo(); return; }
      if ((m = RE_RESPALDO.exec(t))) {
        af = null; cerrarParrafo();
        items.push({ tipo: 'respaldo', valor: Math.min(100, parseInt(m[1], 10)) });
        return;
      }
      if ((m = RE_CALIF.exec(t))) {
        cerrarParrafo();
        af = { tipo: 'afirmacion', calif: SIMBOLO[m[1]], titulo: t.slice(m[0].length), texto: [], fuentes: [] };
        items.push(af);
        return;
      }
      if (af) {
        if (RE_SOLO_URL.test(t)) af.fuentes.push(t); else af.texto.push(t);
        return;
      }
      if (!items.length && !parrafo.length && RE_TITULO.test(t)) {
        items.push({ tipo: 'titulo', texto: t.replace(/\*/g, '').trim() });
        return;
      }
      parrafo.push(t);
    });
    cerrarParrafo();
    return items;
  }

  /* La peor calificación manda en la franja de arriba: con un ✅ y un ❌ no puede salir verde. */
  function peorDe(items) {
    var peor = 'sin';
    items.forEach(function (i) {
      if (i.tipo === 'afirmacion' && (peor === 'sin' || GRAVEDAD[i.calif] > GRAVEDAD[peor])) peor = i.calif;
    });
    return peor;
  }

  function titularDe(items) {
    for (var k = 0; k < items.length; k++) {
      if (items[k].tipo === 'afirmacion') return items[k].titulo.replace(/\*/g, '');
      if (items[k].tipo === 'parrafo') return items[k].texto.split('\n')[0];
    }
    return '';
  }

  function enlaceFuente(url) {
    var cola = '', t = url.match(/[.,;:!?)\]]+$/);
    if (t) { cola = t[0]; url = url.slice(0, -cola.length); }
    var u;
    try { u = new URL(url); } catch (e) { return document.createTextNode(url + cola); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return document.createTextNode(url + cola);
    return el('a', {
      href: url, target: '_blank', rel: 'noopener noreferrer nofollow', title: url,
      texto: u.hostname.replace(/^www\./, '')
    });
  }

  function afirmacion(a) {
    var titulo = el('h4', { clase: 'verif__af-titulo' });
    textoRico(titulo, a.titulo);
    var caja = el('article', { clase: 'verif__af', 'data-calif': a.calif }, [
      el('span', { clase: 'verif__sello', texto: SELLO[a.calif] }),
      titulo
    ]);
    if (a.texto.length) {
      var p = el('p', { clase: 'verif__texto' });
      textoRico(p, a.texto.join('\n'));
      caja.appendChild(p);
    }
    if (a.fuentes.length) {
      var ul = el('ul', { clase: 'verif__fuentes', 'aria-label': 'Fuentes' });
      a.fuentes.forEach(function (f) { ul.appendChild(el('li', {}, [enlaceFuente(f)])); });
      caja.appendChild(ul);
    }
    return caja;
  }

  function respaldo(valor) {
    var nivel = valor >= 70 ? 'alto' : valor >= 40 ? 'medio' : 'bajo';
    return el('div', { clase: 'verif__respaldo', 'data-nivel': nivel }, [
      el('span', { clase: 'verif__respaldo-rotulo', texto: 'Respaldo de la evidencia' }),
      el('progress', { max: '100', value: String(valor), 'aria-label': 'Respaldo de la evidencia: ' + valor + ' %' }),
      el('strong', { texto: valor + ' %' })
    ]);
  }

  function pintarResultado(cont, texto) {
    var items = parsear(texto);
    cont.setAttribute('data-calif', peorDe(items));
    items.forEach(function (i) {
      if (i.tipo === 'titulo') {
        cont.appendChild(el('h3', { clase: 'verif__titulo', texto: i.texto }));
      } else if (i.tipo === 'respaldo') {
        cont.appendChild(respaldo(i.valor));
      } else if (i.tipo === 'afirmacion') {
        cont.appendChild(afirmacion(i));
      } else {
        var p = el('p', { clase: 'verif__texto' });
        textoRico(p, i.texto);
        cont.appendChild(p);
      }
    });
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
      pintarResultado(cont, String(j.result));
      if (avisoPruebas) cont.appendChild(el('p', { clase: 'verif__nota', texto: avisoPruebas }));
    } else if (j.status === 'in_review') {
      cont.setAttribute('data-calif', 'espera');
      cont.appendChild(el('h3', { clase: 'verif__titulo', texto: 'Una persona del equipo lo está revisando' }));
      cont.appendChild(el('p', { clase: 'verif__texto', texto:
        'Esta consulta toca un tema que revisamos a mano antes de responder, y puede tardar horas. ' +
        'Podés cerrar la página y volver más tarde: la vas a encontrar en «Mis consultas».' }));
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
    var hecho = j.status === 'done' && j.result ? parsear(String(j.result)) : null;
    var calif = hecho ? peorDe(hecho) : '';
    var resumen = el('summary', {}, [
      el('span', { clase: 'verif__fecha', texto: fecha(j.published_at && !propia ? j.published_at : j.created_at) })
    ]);
    if (propia) resumen.appendChild(el('span', { clase: 'verif__chip', texto: etiqueta(j.status) }));
    if (calif && calif !== 'sin') {
      resumen.appendChild(el('span', { clase: 'verif__sello verif__sello--chico', 'data-calif': calif, texto: SELLO[calif] }));
    }
    var extractoTexto = propia ? extracto(j.text)
      : extracto((hecho && titularDe(hecho)) || String(j.result || '').replace(/[*]/g, ''));
    resumen.appendChild(el('span', { clase: 'verif__extracto', texto: extractoTexto }));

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

  // La imagen sale del aparato sin sus datos (#75): se vuelve a dibujar desde los pixeles, asi que
  // no lleva GPS, modelo del celular ni nada de EXIF/XMP, y el nombre del archivo tampoco sale
  // (puede decir de quien es). Las muy grandes se achican: una captura se sigue leyendo y el
  // celular no se queda sin memoria. Si no se puede limpiar, no se envia.
  function limpiarImagen(archivo) {
    return new Promise(function (listo, fallo) {
      var url = URL.createObjectURL(archivo);
      var img = new Image();
      img.onerror = function () { URL.revokeObjectURL(url); fallo(new Error('no se pudo leer')); };
      img.onload = function () {
        URL.revokeObjectURL(url);
        var k = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        var ancho = Math.max(1, Math.round(img.naturalWidth * k)), alto = Math.max(1, Math.round(img.naturalHeight * k));
        function dibujar(fondo) {
          var c = document.createElement('canvas');
          c.width = ancho; c.height = alto;
          var x = c.getContext('2d');
          if (fondo) { x.fillStyle = '#fff'; x.fillRect(0, 0, ancho, alto); }
          x.drawImage(img, 0, 0, ancho, alto);
          return c;
        }
        function guardar(c, tipo, calidad, siNo) {
          c.toBlob(function (b) {
            if (b && b.size <= MAX_IMAGEN && (b.type === tipo || tipo === 'image/webp')) {
              var ext = b.type === 'image/jpeg' ? 'jpg' : b.type === 'image/webp' ? 'webp' : 'png';
              return listo(new File([b], 'imagen.' + ext, { type: b.type }));
            }
            siNo();
          }, tipo, calidad);
        }
        try {
          var jpg = function () { guardar(dibujar(true), 'image/jpeg', 0.85, function () { fallo(new Error('muy grande')); }); };
          if (archivo.type === 'image/jpeg') guardar(dibujar(true), 'image/jpeg', 0.92, jpg);
          else guardar(dibujar(false), archivo.type === 'image/webp' ? 'image/webp' : 'image/png', 0.92, jpg);
        } catch (e) { fallo(e); }
      };
      img.src = url;
    });
  }

  function enviar(ev) {
    ev.preventDefault();
    error('v-error-envio', '');
    var texto = $('v-texto').value.trim();
    var archivo = $('v-imagen').files[0];
    if (!texto && !archivo) return error('v-error-envio', 'Escribí un mensaje o adjuntá una imagen.');
    if (texto.length > MAX_TEXTO) return error('v-error-envio', 'El texto es muy largo: el máximo es 8 000 caracteres.');
    if (archivo && TIPOS.indexOf(archivo.type) < 0) return error('v-error-envio', 'La imagen tiene que ser jpg, png, gif o webp.');
    if (archivo && archivo.size > MAX_ORIGINAL) return error('v-error-envio', 'La imagen pesa más de 25 MB.');

    var boton = $('v-enviar');
    boton.disabled = true;
    (archivo ? limpiarImagen(archivo) : Promise.resolve(null)).then(function (limpia) {
      var fd = new FormData();
      if (texto) fd.append('text', texto);
      if (limpia) fd.append('image', limpia, limpia.name);
      mandar(fd, boton);
    }, function () {
      boton.disabled = false;
      error('v-error-envio', 'No pudimos preparar la imagen para enviarla sin sus datos (ubicación, celular). Probá con una captura de pantalla.');
    });
  }

  function mandar(fd, boton) {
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
      mostrarArchivo();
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

  function mostrarArchivo() {
    var f = $('v-imagen').files[0];
    $('v-archivo-nombre').textContent = f
      ? f.name + ' (' + (f.size < 1048576 ? Math.max(1, Math.round(f.size / 1024)) + ' KB' : (f.size / 1048576).toFixed(1) + ' MB') + ')'
      : 'Ninguna imagen elegida';
    $('v-archivo-quitar').hidden = !f;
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
      el('p', { clase: 'verif__ayuda', texto: 'Pegá el mensaje dudoso y, si querés, adjuntá una captura. Antes de enviar una foto, fijate que no muestre datos personales: la página le quita la ubicación y los datos del celular, pero lo que se ve en la imagen sí se envía.' }),
      el('label', { 'for': 'v-texto', texto: 'Mensaje' }),
      el('textarea', { id: 'v-texto', name: 'text', rows: '7', maxlength: String(MAX_TEXTO) }),
      el('p', { clase: 'verif__cuenta', id: 'v-cuenta' }),
      el('span', { clase: 'verif__rotulo', texto: 'Imagen (opcional: jpg, png, gif o webp, hasta 25 MB)' }),
      el('div', { clase: 'verif__archivo' }, [
        el('input', { id: 'v-imagen', name: 'image', type: 'file', accept: TIPOS.join(','), clase: 'verif__archivo-input' }),
        el('label', { 'for': 'v-imagen', clase: 'boton boton--suave verif__archivo-boton', texto: 'Adjuntar una imagen' }),
        el('span', { clase: 'verif__archivo-nombre', id: 'v-archivo-nombre', texto: 'Ninguna imagen elegida' }),
        el('button', { clase: 'verif__archivo-quitar', id: 'v-archivo-quitar', type: 'button', texto: 'Quitar', hidden: true })
      ]),
      el('p', { clase: 'verif__error', id: 'v-error-envio', role: 'alert', hidden: true }),
      el('button', { clase: 'boton', id: 'v-enviar', type: 'submit', texto: 'Verificar' }),
      el('p', { clase: 'verif__quedan', id: 'v-quedan', role: 'status' })
    ]);
    form.addEventListener('submit', enviar);
    form.querySelector('#v-texto').addEventListener('input', cuenta);
    form.querySelector('#v-imagen').addEventListener('change', mostrarArchivo);
    form.querySelector('#v-archivo-quitar').addEventListener('click', function () {
      $('v-imagen').value = '';
      mostrarArchivo();
    });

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
