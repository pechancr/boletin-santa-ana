/* ============================================================
   ¡Diay! Santa Ana — comportamiento comun a todas las paginas.
   Todo es opcional: si el JS no carga, la pagina se lee igual.
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;

  /* --- Modo oscuro ------------------------------------------------
     Sin eleccion guardada sigue al sistema (el <head> ya lo aplico) y
     cambia con el si la persona lo cambia. El boton manda y se recuerda. */
  var toggle = document.getElementById('themeToggle');
  if (window.matchMedia) {
    var sistema = window.matchMedia('(prefers-color-scheme: dark)');
    var seguir = function (e) {
      var elegido = null;
      try { elegido = localStorage.getItem('diay-theme'); } catch (x) {}
      if (elegido !== 'dark' && elegido !== 'light') root.dataset.theme = e.matches ? 'dark' : 'light';
    };
    if (sistema.addEventListener) sistema.addEventListener('change', seguir);
    else if (sistema.addListener) sistema.addListener(seguir);
  }

  if (toggle) {
    toggle.addEventListener('click', function () {
      var actual = root.dataset.theme || 'light';
      var siguiente = actual === 'dark' ? 'light' : 'dark';
      function cambiar() {
        root.dataset.theme = siguiente;
        try { localStorage.setItem('diay-theme', siguiente); } catch (e) {}
      }
      /* La onda (pedido del equipo, 5 dic 2026): el tema nuevo crece en un circulo
         desde el boton. Sin View Transitions o con «menos movimiento», cambia de una. */
      if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        cambiar();
        return;
      }
      var caja = toggle.getBoundingClientRect();
      var x = caja.left + caja.width / 2, y = caja.top + caja.height / 2;
      var radio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.classList.add('tema-onda');
      var t = document.startViewTransition(cambiar);
      t.ready.then(function () {
        root.animate(
          { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + radio + 'px at ' + x + 'px ' + y + 'px)'] },
          { duration: 620, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' });
      }).catch(function () {});
      t.finished.finally(function () { root.classList.remove('tema-onda'); });
    });
  }

  /* --- Nieve en la portada (zona «nieve» de la campana) -------------
     Unos copos que bajan despacio detras del logo. Solo si la campana del
     dia la tiene, nunca con «menos movimiento», menos copos en celular, y
     quietos cuando la portada no esta a la vista (no gasta bateria).      */
  var hero = document.querySelector('.hero');
  if (hero && (' ' + (root.dataset.zonas || '') + ' ').indexOf(' nieve ') >= 0 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var nieve = document.createElement('div');
    nieve.className = 'nieve';
    nieve.setAttribute('aria-hidden', 'true');
    var cuantos = innerWidth < 700 ? 18 : 40;
    for (var k = 0; k < cuantos; k++) {
      var copo = document.createElement('span');
      copo.className = 'nieve__copo';
      var tam = 3 + Math.random() * 5;
      var dura = 9 + Math.random() * 9;
      copo.style.cssText = '--x:' + (Math.random() * 100).toFixed(2) + '%;--t:' + tam.toFixed(1) + 'px;' +
        '--o:' + (0.55 + Math.random() * 0.4).toFixed(2) + ';--d:' + dura.toFixed(1) + 's;' +
        '--r:-' + (Math.random() * dura).toFixed(1) + 's;--deriva:' + ((Math.random() - 0.5) * 80).toFixed(0) + 'px';
      nieve.appendChild(copo);
    }
    hero.insertBefore(nieve, hero.firstChild);
    var medir = function () { nieve.style.setProperty('--alto', (hero.offsetHeight + 28) + 'px'); };
    medir();
    window.addEventListener('resize', medir);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) {
        nieve.classList.toggle('nieve--quieta', !e[0].isIntersecting);
      }).observe(hero);
    }
  }

  /* --- Desplegable de secciones -----------------------------------
     El <details> ya abre y cierra solo. Aqui solo agregamos cerrar
     al hacer clic afuera y con la tecla Escape.                     */
  var menu = document.querySelector('.menu');

  if (menu) {
    document.addEventListener('click', function (e) {
      if (menu.open && !menu.contains(e.target)) menu.open = false;
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.open) {
        menu.open = false;
        var resumen = menu.querySelector('summary');
        if (resumen) resumen.focus();
      }
    });
  }

  /* --- Lo que miden las barras de arriba -------------------------
     La fila de accesos se pega justo debajo de la barra (--alto-barra)
     y la portada ocupa la pantalla menos las dos (--alto-arriba).    */
  var barra = document.querySelector('.masthead');
  var filaAccesos = document.querySelector('.accesos-fila');
  var hero = document.querySelector('.hero');

  var medirBarras = function () {
    if (!barra) return;
    var alto = barra.offsetHeight;
    root.style.setProperty('--alto-barra', alto + 'px');
    root.style.setProperty('--alto-arriba', (alto + (filaAccesos ? filaAccesos.offsetHeight : 0)) + 'px');
  };
  medirBarras();
  window.addEventListener('resize', medirBarras);

  /* --- Portada: el logo chico de la barra entra cuando sale el grande */
  var barraPortada = document.querySelector('.masthead--portada');

  if (barraPortada) {
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (entradas) {
        barraPortada.classList.toggle('hero-fuera', !entradas[0].isIntersecting);
      }, { rootMargin: '-70% 0px 0px 0px' }).observe(hero);
    } else {
      barraPortada.classList.add('hero-fuera');
    }
  }

  /* --- Fila de accesos (celular): se esconde al bajar, vuelve al subir
     Mientras se lee hacia abajo le deja la pantalla a la nota; en cuanto
     se sube un poco, vuelve. Arriba de todo y con el Menu abierto, se
     queda. En computadora no se ve (los accesos van en la barra).     */
  if (filaAccesos) {
    var ultimoY = window.scrollY;
    var menuAbierto = function () {
      var m = document.querySelector('.menu');
      return m && m.open;
    };
    window.addEventListener('scroll', function () {
      var y = window.scrollY;
      var paso = y - ultimoY;
      if (Math.abs(paso) < 6) return;
      var esconder = paso > 0 && y > filaAccesos.offsetHeight + 80 && !menuAbierto();
      filaAccesos.classList.toggle('accesos-fila--oculta', esconder);
      ultimoY = y;
    }, { passive: true });
  }

  /* --- Fichas plegables (notas largas): en el celular, cerradas ---
     Vienen abiertas en el HTML (sin JS se lee todo); en el celular se
     cierran para que la nota no sea una lista eterna, y se abren con
     un toque. En computadora quedan abiertas. */
  if (window.matchMedia('(max-width: 760px)').matches) {
    var fichas = document.querySelectorAll('.fichas--plegables > details[open]');
    for (var f = 0; f < fichas.length; f++) fichas[f].open = false;
  }

  /* --- Portada con paisaje: si no se ve, no se anima --------------
     Las animaciones del paisaje no paran solas; fuera de pantalla solo
     gastan batería. El CSS las pausa cuando el hero lleva .fuera.   */
  if (hero && hero.querySelector('.campana-paisaje') && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entradas) {
      hero.classList.toggle('fuera', !entradas[0].isIntersecting);
    }).observe(hero);
  }

  /* --- Revelado escalonado de las tarjetas ------------------------ */
  var porRevelar = document.querySelectorAll('.reveal');

  if (porRevelar.length) {
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (entrada) {
          if (entrada.isIntersecting) {
            entrada.target.classList.add('is-in');
            io.unobserve(entrada.target);
          }
        });
      }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });

      porRevelar.forEach(function (el) { io.observe(el); });
    } else {
      porRevelar.forEach(function (el) { el.classList.add('is-in'); });
    }
  }

  /* --- Barra de progreso de lectura -------------------------------
     Solo hace falta donde el navegador no soporta scroll timelines. */
  var barra = document.getElementById('progress');
  var nativo = window.CSS && CSS.supports && CSS.supports('animation-timeline', 'scroll()');

  if (barra && !nativo) {
    var pendiente = false;

    var actualizar = function () {
      var doc = document.documentElement;
      var max = doc.scrollHeight - doc.clientHeight;
      barra.style.setProperty('--p', max > 0 ? (doc.scrollTop / max).toFixed(4) : 0);
      pendiente = false;
    };

    window.addEventListener('scroll', function () {
      if (!pendiente) { pendiente = true; requestAnimationFrame(actualizar); }
    }, { passive: true });

    window.addEventListener('resize', actualizar, { passive: true });
    actualizar();
  }

  /* --- Compartir --------------------------------------------------
     WhatsApp es como circula de verdad un boletin comunal aqui.
     Cada boton comparte el enlace con su etiqueta de Analytics
     (utm_source), para saber por donde llega la gente. El canonical
     de la pagina evita que Google indexe esas variantes.            */
  var enlaceCon = function (fuente) {
    return location.origin + location.pathname + '?utm_source=' + fuente + '&utm_medium=compartir';
  };
  var btnCompartir = document.getElementById('btnCompartir');

  if (btnCompartir) {
    if (navigator.share) {
      btnCompartir.addEventListener('click', function () {
        navigator.share({
          title: document.title,
          url: enlaceCon('compartir')
        }).catch(function () { /* el usuario cancelo: no es un error */ });
      });
    } else {
      btnCompartir.hidden = true;
    }
  }

  var btnCopiar = document.getElementById('btnCopiar');

  if (btnCopiar) {
    var etiqueta = btnCopiar.querySelector('.rotulo');
    var textoOriginal = etiqueta ? etiqueta.textContent : '';

    btnCopiar.addEventListener('click', function () {
      var listo = function () {
        if (!etiqueta) return;
        etiqueta.textContent = '¡Copiado!';
        setTimeout(function () { etiqueta.textContent = textoOriginal; }, 2000);
      };

      if (navigator.clipboard) {
        navigator.clipboard.writeText(enlaceCon('enlace')).then(listo, function () {});
      } else {
        var campo = document.createElement('input');
        campo.value = enlaceCon('enlace');
        document.body.appendChild(campo);
        campo.select();
        try { document.execCommand('copy'); listo(); } catch (e) {}
        document.body.removeChild(campo);
      }
    });
  }

  /* --- Agenda: lo que ya paso se atenua ----------------------------
     La pagina es estatica y se lee semanas despues de publicada: la
     fecha de hoy la sabe el navegador, no el generador. Sin JS la
     agenda se lee completa, igual que el dia que salio.              */
  var eventos = document.querySelectorAll('.evento[data-fecha]');

  if (eventos.length) {
    var hoy = new Date();
    var hoyIso = hoy.getFullYear() + '-' +
      ('0' + (hoy.getMonth() + 1)).slice(-2) + '-' +
      ('0' + hoy.getDate()).slice(-2);

    eventos.forEach(function (evento) {
      // Un evento de varios dias pasa cuando pasa el ultimo.
      if ((evento.getAttribute('data-hasta') || evento.getAttribute('data-fecha')) < hoyIso) {
        evento.classList.add('evento--pasado');
        var marca = document.createElement('span');
        marca.className = 'evento__pasado';
        marca.textContent = 'Ya pasó';
        var titulo = evento.querySelector('.evento__titulo');
        if (titulo) titulo.appendChild(marca);
      }
    });

    /* En el celular, solo el mes de quien lee queda abierto: los demas se
       pliegan y se abren con un toque. Si ese mes no esta en la agenda, el
       proximo que si; si ya paso toda, el ultimo. En computadora, todos. */
    var grupos = document.querySelectorAll('.agenda__grupo[data-mes]');
    if (grupos.length > 1 && window.matchMedia('(max-width: 760px)').matches) {
      var mesHoy = hoyIso.slice(0, 7);
      var abierto = null;
      for (var g = 0; g < grupos.length && !abierto; g++) {
        if (grupos[g].getAttribute('data-mes') >= mesHoy) abierto = grupos[g];
      }
      if (!abierto) abierto = grupos[grupos.length - 1];
      for (var k = 0; k < grupos.length; k++) grupos[k].open = grupos[k] === abierto;
    }
  }

  /* --- Agenda en la portada: hoy y los cuatro dias que siguen -----
     Los eventos vienen como datos en la pagina; los dias se cuentan
     desde hoy, asi la franja sigue al dia sin volver a publicar. Si
     en esos cinco dias no hay nada, la franja se queda escondida.
     Antes iba con hoy al centro: dos de las cinco columnas eran dias
     que ya habian pasado (noviembre 2026).                          */
  var semana = document.getElementById('semana');

  if (semana) {
    var datos = [];
    try { datos = JSON.parse(semana.querySelector('.semana__datos').textContent); } catch (e) {}
    var enlace = semana.querySelector('.semana__todo').getAttribute('href');
    var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
    var iso = function (d) {
      return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    };
    var lista = semana.querySelector('.semana__dias');
    var base = new Date();
    var total = 0;

    /* Una tarjeta: el dia (Hoy, o su nombre), y sus eventos o el texto de vacio.
       `falta` = cuantos dias faltan, para «Lo que viene». */
    function tarjeta(dia, delDia, esHoy, falta, vacio) {
      var li = document.createElement('li');
      li.className = 'semana__dia' + (esHoy ? ' es-hoy' : '') + (falta ? ' semana__dia--despues' : '');
      if (esHoy) li.setAttribute('aria-current', 'date');

      var fecha = document.createElement('div');
      fecha.className = 'semana__fecha';
      var nombre = document.createElement('span');
      nombre.textContent = esHoy ? 'Hoy' : DIAS[dia.getDay()];
      var numero = document.createElement('b');
      numero.textContent = dia.getDate();
      var mes = document.createElement('span');
      mes.textContent = MESES[dia.getMonth()];
      fecha.appendChild(nombre); fecha.appendChild(numero); fecha.appendChild(mes);
      li.appendChild(fecha);
      /* Lo que no es la fecha va junto: en el celular queda a la derecha de la fecha. */
      var cosas = document.createElement('div');
      cosas.className = 'semana__cosas';
      li.appendChild(cosas);
      if (falta) {
        var cuanto = document.createElement('p');
        cuanto.className = 'semana__falta';
        cuanto.textContent = 'En ' + falta + ' días';
        cosas.appendChild(cuanto);
      }

      if (delDia.length) {
        delDia.forEach(function (ev) {
          var a = document.createElement('a');
          a.className = 'semana__evento';
          /* Un evento nuestro lleva a su propia nota y con el color de su seccion. */
          a.href = ev.enlace || enlace;
          if (ev.seccion) a.setAttribute('data-seccion', ev.seccion);
          [['strong', ev.actividad], ['span', ev.hora], ['span', ev.lugar]].forEach(function (par) {
            if (!par[1]) return;
            var el = document.createElement(par[0]);
            el.textContent = par[1];
            a.appendChild(el);
          });
          cosas.appendChild(a);
        });
      } else {
        var nada = document.createElement('p');
        nada.className = 'semana__vacio';
        nada.textContent = vacio || 'Sin actividades';
        cosas.appendChild(nada);
      }
      return li;
    }

    var cinco = [];
    for (var i = 0; i <= 4; i++) {
      var dia = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      var delDia = datos.filter(function (ev) {
        return ev.fecha <= iso(dia) && iso(dia) <= (ev.hasta || ev.fecha);
      });
      total += delDia.length;
      cinco.push([dia, delDia]);
    }

    /* La franja se ve siempre (pedido del equipo, 5 dic 2026: un dia se escondio y
       parecio borrada). Si en los cinco dias no hay nada, «Hoy» lo dice y al lado van
       las proximas actividades, hasta cuatro fechas, con cuantos dias faltan. */
    var ultimo = iso(cinco[4][0]);
    var despues = datos.filter(function (ev) { return ev.fecha > ultimo; });
    if (!total && despues.length) {
      lista.appendChild(tarjeta(cinco[0][0], [], true, 0, 'Nada esta semana. Esto es lo que viene:'));
      var fechas = [];
      despues.forEach(function (ev) { if (fechas.indexOf(ev.fecha) < 0) fechas.push(ev.fecha); });
      fechas.slice(0, 4).forEach(function (f) {
        var p = f.split('-');
        var d = new Date(+p[0], +p[1] - 1, +p[2]);
        var falta = Math.round((d - new Date(base.getFullYear(), base.getMonth(), base.getDate())) / 864e5);
        lista.appendChild(tarjeta(d, despues.filter(function (ev) { return ev.fecha === f; }), false, falta));
      });
    } else {
      cinco.forEach(function (par, n) { lista.appendChild(tarjeta(par[0], par[1], n === 0, 0)); });
    }
    semana.hidden = false;
  }

  /* --- Laminas de una guia: pasar hacia adelante o hacia atras ----
     Sin JS se pasan igual con el dedo (scroll-snap). Aqui solo se agregan
     las flechas, el contador y las teclas de flecha.               */
  document.querySelectorAll('.laminas').forEach(function (carrusel) {
    var pista = carrusel.querySelector('.laminas__pista');
    var hojas = pista ? pista.querySelectorAll('.lamina') : [];
    var control = carrusel.querySelector('.laminas__control');
    if (hojas.length < 2 || !control) return;
    var cuenta = carrusel.querySelector('.laminas__cuenta');
    var botones = carrusel.querySelectorAll('.laminas__boton');
    var suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var actual = 0;

    function ancho() { return hojas[1].offsetLeft - hojas[0].offsetLeft || pista.clientWidth; }
    function pintar() {
      actual = Math.max(0, Math.min(hojas.length - 1, Math.round(pista.scrollLeft / ancho())));
      cuenta.textContent = (actual + 1) + ' de ' + hojas.length;
      botones[0].disabled = actual === 0;
      botones[1].disabled = actual === hojas.length - 1;
    }
    function ir(i) {
      i = Math.max(0, Math.min(hojas.length - 1, i));
      pista.scrollTo({ left: i * ancho(), behavior: suave ? 'smooth' : 'auto' });
    }

    control.hidden = false;
    botones.forEach(function (b) {
      b.addEventListener('click', function () { ir(actual + Number(b.getAttribute('data-paso'))); });
    });
    var pendiente = false;
    pista.addEventListener('scroll', function () {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(function () { pendiente = false; pintar(); });
    }, { passive: true });
    pista.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(actual + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); ir(actual - 1); }
    });
    pintar();
  });

  /* --- Aviso para instalar la app ---------------------------------
     Tres casos, y en ninguno el boton puede quedar sin hacer nada:
       - Chrome/Android avisa con beforeinstallprompt (lo guarda el <head>
         en window.diayInstalar): el boton abre la instalacion de Chrome,
         y si algo falla abre la guia paso a paso.
       - iPhone/iPad: Apple no deja instalar desde la pagina; el boton
         «Cómo» abre la guia de Compartir → Agregar a inicio.
       - El navegador de adentro de WhatsApp, Instagram, Facebook o TikTok
         no deja instalar: la guia explica abrirla en Chrome o Safari.
     Solo en celular, nunca dentro de la app ya instalada, y si se cierra
     no vuelve en 30 dias. ?instalar=1 lo fuerza para probar.          */
  var ua = navigator.userAgent;
  var enApp = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  var esIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var enAppAjena = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|TikTok|musical_ly|Twitter/i.test(ua);
  var esCelular = window.matchMedia('(pointer: coarse)').matches;
  var forzado = /[?&]instalar=1/.test(location.search);
  var cerradoHasta = 0;
  try { cerradoHasta = +localStorage.getItem('diay-instalar') || 0; } catch (e) {}
  var noVolver = function (dias) {
    try { localStorage.setItem('diay-instalar', Date.now() + dias * 864e5); } catch (e) {}
  };

  var svg = function (trazo) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + trazo + '</svg>';
  };
  var ICONOS = {
    menu: svg('<circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/>'),
    compartir: svg('<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
    agregar: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>'),
    listo: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    abrir: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    copiar: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>')
  };
  var PASOS = {
    android: {
      titulo: 'Instalar en Android',
      pasos: [['menu', 'Tocá el menú <strong>⋮</strong> de Chrome, arriba a la derecha.'],
              ['agregar', 'Elegí <strong>«Instalar app»</strong> o <strong>«Agregar a pantalla principal»</strong>.'],
              ['listo', 'Confirmá. El ícono de ¡Diay! queda junto a tus apps.']]
    },
    ios: {
      titulo: 'Instalar en iPhone',
      pasos: [['compartir', 'Tocá el botón <strong>Compartir</strong>: el cuadrado con la flecha hacia arriba, abajo en Safari.'],
              ['agregar', 'Bajá y elegí <strong>«Agregar a inicio»</strong>.'],
              ['listo', 'Tocá <strong>«Agregar»</strong>. ¡Diay! queda en tu pantalla de inicio.']]
    },
    ajena: {
      titulo: 'Abrilo en tu navegador',
      pasos: [['abrir', 'Esta app abre las páginas en su propio navegador, y ahí no se puede instalar.'],
              ['copiar', 'Copiá el enlace y pegalo en <strong>Chrome</strong> o <strong>Safari</strong>.'],
              ['listo', 'Desde ahí, tocá <strong>«Instalar»</strong> en el aviso de abajo.']]
    }
  };

  var guia = function (tipo) {
    var datos = PASOS[tipo];
    var fondo = document.createElement('div');
    fondo.className = 'instalar-guia';
    var hoja = document.createElement('div');
    hoja.className = 'instalar-guia__hoja';
    hoja.setAttribute('role', 'dialog');
    hoja.setAttribute('aria-modal', 'true');
    hoja.setAttribute('aria-label', datos.titulo);
    var html = '<h2>' + datos.titulo + '</h2><ol>';
    datos.pasos.forEach(function (p) {
      html += '<li><span class="instalar-guia__icono">' + ICONOS[p[0]] + '</span><span>' + p[1] + '</span></li>';
    });
    html += '</ol>';
    hoja.innerHTML = html;
    if (tipo === 'ajena') {
      var copiar = document.createElement('button');
      copiar.type = 'button';
      copiar.className = 'instalar__si';
      copiar.textContent = 'Copiar el enlace';
      copiar.addEventListener('click', function () {
        var enlace = location.origin + location.pathname;
        var hecho = function () { copiar.textContent = '¡Copiado!'; };
        if (navigator.clipboard) navigator.clipboard.writeText(enlace).then(hecho, function () {});
        else hecho();
      });
      hoja.appendChild(copiar);
    }
    var listo = document.createElement('button');
    listo.type = 'button';
    listo.className = 'instalar-guia__cerrar';
    listo.textContent = 'Entendido';
    hoja.appendChild(listo);
    fondo.appendChild(hoja);
    var cerrar = function () { fondo.remove(); document.removeEventListener('keydown', alEscape); };
    var alEscape = function (e) { if (e.key === 'Escape') cerrar(); };
    listo.addEventListener('click', cerrar);
    fondo.addEventListener('click', function (e) { if (e.target === fondo) cerrar(); });
    document.addEventListener('keydown', alEscape);
    document.body.appendChild(fondo);
    listo.focus();
  };

  var instalar = function () {
    var evento = window.diayInstalar;
    if (!evento) { guia(esIOS ? 'ios' : 'android'); return; }
    window.diayInstalar = null;  // Chrome deja usarlo una sola vez
    var caja = document.querySelector('.instalar');
    try {
      Promise.resolve(evento.prompt()).then(function () {
        return evento.userChoice;
      }).then(function (eleccion) {
        if (caja) caja.remove();
        if (eleccion && eleccion.outcome === 'accepted') noVolver(3650);
      }).catch(function () { guia('android'); });
    } catch (e) {
      guia('android');
    }
  };

  // Un solo aviso: si ya esta, se actualiza (de «Cómo» a «Instalar» cuando Chrome avisa).
  var avisoInstalar = function () {
    var caja = document.querySelector('.instalar');
    if (!caja) {
      caja = document.createElement('div');
      caja.className = 'instalar';
      caja.setAttribute('role', 'dialog');
      caja.setAttribute('aria-label', 'Instalar ¡Diay! Santa Ana');
      document.body.appendChild(caja);
    }
    var tipo = window.diayInstalar ? 'chrome' : (enAppAjena ? 'ajena' : (esIOS ? 'ios' : 'android'));
    var textos = {
      chrome: 'Instalalo como app: abre al toque y se lee sin internet.',
      ios: 'Se instala desde Safari en dos toques.',
      ajena: 'Abrilo en Chrome o Safari para instalarlo.',
      android: 'Se instala desde el menú de Chrome.'
    };
    caja.innerHTML = '';
    var icono = document.createElement('img');
    icono.src = '/assets/icono-192.png';
    icono.alt = '';
    var p = document.createElement('p');
    var t = document.createElement('strong');
    t.textContent = 'Llevá ¡Diay! en tu celular';
    p.appendChild(t);
    p.appendChild(document.createTextNode(textos[tipo]));
    var si = document.createElement('button');
    si.type = 'button';
    si.className = 'instalar__si';
    si.textContent = tipo === 'chrome' ? 'Instalar' : 'Cómo';
    si.addEventListener('click', function () { tipo === 'chrome' ? instalar() : guia(tipo); });
    var no = document.createElement('button');
    no.type = 'button';
    no.className = 'instalar__no';
    no.setAttribute('aria-label', 'Cerrar');
    no.textContent = '×';
    no.addEventListener('click', function () { caja.remove(); noVolver(30); });
    caja.appendChild(icono);
    caja.appendChild(p);
    caja.appendChild(si);
    caja.appendChild(no);
  };

  if (!enApp && (forzado || (esCelular && Date.now() > cerradoHasta))) {
    if (window.diayInstalar) avisoInstalar();
    document.addEventListener('diay:instalable', avisoInstalar);
    if (esIOS || enAppAjena || forzado) setTimeout(avisoInstalar, forzado ? 300 : 4000);
  }
  window.addEventListener('appinstalled', function () {
    var caja = document.querySelector('.instalar');
    if (caja) caja.remove();
    noVolver(3650);
  });

  /* --- App en el celular (PWA) ----------------------------------
     El service worker deja instalar el boletin y leerlo sin conexion.
     Lo genera plantilla/generar.py; solo se registra servido por http(s). */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  /* --- 404: la maquina de escribir --------------------------------
     El texto ya esta en el HTML (generar_404()): aqui solo se borra y se
     vuelve a escribir, letra por letra, y al final cae el sello. La
     direccion pedida entra como texto, nunca como HTML. Con «reducir
     movimiento» queda quieta y completa. */
  var maquina = document.querySelector('.maquina[data-escribir]');
  if (maquina) {
    var pedida = maquina.querySelector('[data-ruta]');
    if (pedida) {
      var ruta = location.pathname || '/';
      try { ruta = decodeURIComponent(ruta); } catch (e) {}
      ruta = ruta.slice(0, 80);
      pedida.textContent = ruta === '/404.html' ? '/esta-pagina' : ruta;
    }
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var lineas = Array.prototype.slice.call(maquina.querySelectorAll('.m-tecleo'));
      /* Cada linea guarda desde ya el alto que va a tener escrita: asi la hoja
         no se encoge y crece mientras se teclea. */
      lineas.forEach(function (l) { l.style.minHeight = l.offsetHeight + 'px'; });
      maquina.classList.add('escribiendo');
      lineas.forEach(function (l) { l.classList.add('m-espera'); });
      var teclear = function (linea, listo) {
        var nodos = [];
        (function juntar(n) {
          for (var i = 0; i < n.childNodes.length; i++) {
            var h = n.childNodes[i];
            if (h.nodeType === 3) nodos.push({ nodo: h, texto: h.textContent });
            else juntar(h);
          }
        })(linea);
        nodos.forEach(function (x) { x.nodo.textContent = ''; });
        linea.classList.remove('m-espera');
        var k = 0, pos = 0;
        (function paso() {
          if (k >= nodos.length) { listo(); return; }
          var x = nodos[k];
          if (pos < x.texto.length) {
            pos += 1;
            x.nodo.textContent = x.texto.slice(0, pos);
            var letra = x.texto.charAt(pos - 1);
            setTimeout(paso, (letra === ' ' ? 30 : 14) + Math.random() * 30);
          } else { k += 1; pos = 0; paso(); }
        })();
      };
      var i = 0;
      setTimeout(function siguiente() {
        if (i >= lineas.length) {
          setTimeout(function () {
            maquina.classList.remove('escribiendo');
            lineas.forEach(function (l) { l.style.minHeight = ''; });
          }, 300);
          return;
        }
        teclear(lineas[i++], function () { setTimeout(siguiente, 320); });
      }, 650);
    }
  }

  /* --- «Salir rapido» de /ayuda/ -----------------------------------
     Cambia la pagina por Google sin dejarla en el historial: el boton
     Atras no vuelve aqui. Sin JS, el enlace igual lleva a Google. */
  var salir = document.querySelector('[data-salir-rapido]');
  if (salir) {
    salir.addEventListener('click', function (e) {
      e.preventDefault();
      location.replace(salir.href);
    });
  }

  /* --- Enlace de WhatsApp: se arma con la URL real de la pagina --- */
  var waLink = document.getElementById('btnWhatsApp');

  if (waLink) {
    var titulo = document.querySelector('.article-head h1');
    var texto = (titulo ? titulo.textContent.trim() + ' — ' : '') + enlaceCon('whatsapp');
    waLink.href = 'https://wa.me/?text=' + encodeURIComponent(texto);
  }
})();
