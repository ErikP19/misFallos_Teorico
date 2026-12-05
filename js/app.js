/*
 * Mis Fallos · Autoescuela
 * ------------------------
 * App para estudiar el teórico de la DGT a partir de tus propios fallos.
 * Todo vive en el navegador: IndexedDB para las preguntas e imágenes y localStorage para
 * ajustes, progreso y cachés. No hay servidor propio; la IA (Gemini, y opcionalmente Groq u
 * OpenRouter) solo se llama cuando hace falta y con la clave que pone cada uno.
 *
 * Este archivo se carga después de js/senales.js y js/preguntas.js, que definen SG
 * (dibujos de señales), BANCO y DGT (preguntas de los juegos).
 *
 * Está todo en un único script clásico (sin módulos ni bundler) para que funcione igual
 * abriéndolo en local, en Koder desde el iPhone o en GitHub Pages. Las funciones son globales
 * a propósito: algunos onclick/onerror del HTML generado las llaman directamente.
 *
 * Índice (busca el título para saltar a cada parte):
 *   - Utilidades
 *   - IndexedDB
 *   - Imágenes y huellas
 *   - Gemini
 *   - Elección automática de modelo
 *   - Flujo de subida
 *   - Modo sin IA: lector de texto + reglas DGT + Wikipedia
 *   - Render
 *   - Eventos
 *   - Juegos
 *   - Imágenes importantes
 *
 * Dentro de cada parte, los apartados empiezan por "// ---- Título ----".
 */

// ============================================================================
// Utilidades
// ============================================================================
const $ = s => document.querySelector(s);
// Envuelve cualquier promesa con un tiempo máximo. Lo añadí después de ver análisis que se
// quedaban "pensando" para siempre porque Tesseract o una petición no respondían nunca.
const conTiempo = (p, ms, msg = 'Tardaba demasiado') =>
  Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error(msg), { tiempo: true })), ms)),
  ]);
// fetch con AbortController: si el servidor no contesta en `ms`, se cancela y salta el error
// en vez de dejar la interfaz bloqueada.
function fetchT(url, opts = {}, ms = 15000) {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opts, signal: c.signal }).finally(() => clearTimeout(t));
}
let estadoIA = null; // si hay una fila de subida, se le cuenta qué modelo se está probando
const sinTags = s => String(s ?? '').replace(/<\/?[a-z][^>]*>/gi, '');
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = s =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const ls = {
  get(k, d = '') {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
// ---- Preferencias de la app ----
const AJ_DEF = {
  imgMin: false,
  imagenesReales: true,
  omitirRepes: false,
  contrastar: true,
  autoIA: true,
  sonido: true,
  avisoCuota: true,
  autoSig: false,
  figuras: true,
  zoom: 1,
  recordarCopia: true,
};
const ajustes = { ...AJ_DEF };
try {
  Object.assign(ajustes, JSON.parse(localStorage.getItem('ajustes') || '{}'));
} catch {}
const guardarAjustes = () => ls.set('ajustes', JSON.stringify(ajustes));
const aplicarZoom = () => {
  try {
    document.documentElement.style.zoom = ajustes.zoom;
  } catch {}
};
aplicarZoom();

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const TEMAS = [
  'Señales',
  'Velocidad',
  'Prioridad',
  'Adelantamientos',
  'Maniobras',
  'Estacionamiento',
  'Alumbrado',
  'Alcohol y drogas',
  'Documentación',
  'Seguridad vial',
  'Mecánica',
  'Primeros auxilios',
  'Otros',
];

// ============================================================================
// IndexedDB
// ============================================================================
let db;
// IndexedDB con dos almacenes: `fallos` (una entrada por pregunta) y `kv` (clave-valor para el
// chat del profesor, las imágenes importantes, etc.). localStorage se queda para cosas pequeñas.
const openDB = () =>
  new Promise((res, rej) => {
    const r = indexedDB.open('fallosAutoescuela', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('fallos')) d.createObjectStore('fallos', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
const store = m => db.transaction('fallos', m).objectStore('fallos');
const req = r =>
  new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
const dbAll = () => req(store('readonly').getAll());
// Ojo con Safari: en iOS (y en el WebView de Koder) los Blob guardados en IndexedDB a veces
// desaparecen al cerrar la app. Guardando la imagen como ArrayBuffer no pasa.
async function dbPut(o) {
  const c = { ...o };
  delete c.img;
  delete c._legacy;
  delete c.imgRota;
  if (o.img) {
    try {
      c.imgBuf = await o.img.arrayBuffer();
    } catch {
      if (o._legacy) c.img = o._legacy;
    }
  } else if (o._legacy) c.img = o._legacy; // conserva la original por si se puede recuperar más tarde
  return req(store('readwrite').put(c));
}
const dbDel = id => req(store('readwrite').delete(id));
const dbClear = () => req(store('readwrite').clear());

// ============================================================================
// Imágenes y huellas
// ============================================================================
// Normaliza cada captura (máx. ~1600 px, JPEG) y saca sus huellas para detectar repetidas.
async function procesarImagen(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 1600,
      s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw new Error('No se pudo procesar la imagen');
    return { blob, hash: dhash(img), sha: fnv(new Uint8Array(await file.arrayBuffer())) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
// Huella perceptual (dHash): la imagen se reduce a 17x16 en grises y cada píxel se compara con
// el de su derecha (1 si es más claro, 0 si no). Dos capturas de la misma pregunta dan huellas
// casi iguales aunque cambie un poco el recorte, el brillo o la compresión.
function dhash(img) {
  const W = 17,
    H = 16,
    c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data;
  let bits = '';
  const g = p => d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114;
  for (let y = 0; y < H; y++)
    for (let i = 0; i < W - 1; i++) {
      const p = (y * W + i) * 4;
      bits += g(p) > g(p + 4) ? '1' : '0';
    }
  return bits;
}
// FNV-1a de 32 bits: rapidísimo y suficiente para saber si es exactamente el mismo archivo.
function fnv(bytes) {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + '-' + bytes.length;
}
// Bits distintos entre dos huellas. Con 256 bits, <= 8 es prácticamente la misma imagen.
function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return 999;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}
// Parecido entre dos textos = palabras en común / palabras totales (índice de Jaccard).
// Sirve para pillar la misma pregunta aunque la captura sea de otro móvil o con otro zoom.
function jaccard(a, b) {
  const A = new Set(
      norm(a)
        .split(' ')
        .filter(w => w.length > 2)
    ),
    B = new Set(
      norm(b)
        .split(' ')
        .filter(w => w.length > 2)
    );
  if (!A.size || !B.size) return 0;
  let i = 0;
  A.forEach(w => B.has(w) && i++);
  return i / (A.size + B.size - i);
}
const textoPregunta = o => (o.pregunta || '') + ' ' + (o.opciones || []).map(x => x.texto).join(' ');
const blobToB64 = b =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(b);
  });

const urls = new Map();
const imgURL = it => {
  if (!it.img) return '';
  if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(it.img));
  return urls.get(it.id);
};
const olvidarURL = id => {
  if (urls.has(id)) {
    URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
  }
};
function probarImagen(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob),
      im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(u);
      res();
    };
    im.onerror = () => {
      URL.revokeObjectURL(u);
      rej(new Error('imagen dañada'));
    };
    im.src = u;
  });
}
// Se llama cuando una imagen no se puede pintar: primero intenta recuperarla sola
const reintentadas = new Set();
async function imgFallo(id) {
  const it = items.find(i => i.id === id);
  if (!it || it.imgRota) return;
  if (!reintentadas.has(id)) {
    reintentadas.add(id);
    if (await recuperarImagen(it, true)) return;
  }
  it.imgRota = true;
  render();
}
async function recuperarImagen(it, silencioso) {
  olvidarURL(it.id);
  try {
    let fuente = it._legacy || it.img;
    if (!fuente) {
      const r = await req(store('readonly').get(it.id));
      fuente = r?.imgBuf ? new Blob([r.imgBuf], { type: 'image/jpeg' }) : r?.img;
    }
    if (!fuente) throw 0;
    const b = new Blob([await fuente.arrayBuffer()], { type: 'image/jpeg' });
    await probarImagen(b);
    it.img = b;
    it.imgRota = false;
    delete it._legacy;
    await dbPut(it);
    if (!silencioso) toast('✓ Imagen recuperada');
    render();
    return true;
  } catch {
    it.imgRota = true;
    if (!silencioso) toast('No se pudo recuperar. Súbela de nuevo 📷', 3500);
    render();
    return false;
  }
}
let reemplazarId = null;
function pedirImagenNueva(id) {
  reemplazarId = id;
  $('#fileReemplazo').click();
}

// ============================================================================
// Gemini
// ============================================================================
const PROMPT = `Eres un profesor de autoescuela en España, experto en el examen teórico de la DGT y muy bueno explicando a principiantes.
La imagen es una pregunta de test que el alumno ha FALLADO. Puede verse la opción que marcó el alumno y/o la correcta.
Tareas:
1. Transcribe la pregunta y todas sus opciones tal cual.
2. Lee qué opción marca la captura como correcta. Las capturas suelen venir de la app AEOL Cloud: las opciones van en orden A, B, C (de arriba abajo) y la letra puede estar tapada por un icono. El círculo con ✓ VERDE es la correcta según AEOL; el círculo con ✗ ROJA es la que marcó el alumno (incorrecta); un círculo con solo la letra es una opción no elegida. Fíjate bien en los iconos antes de responder y pon esa letra en "correcta_captura" (null si la captura no marca ninguna).
3. Usa la respuesta de la captura como BASE, pero compruébala con la normativa española vigente hoy (ver NORMATIVA VIGENTE), porque AEOL puede no estar actualizado con la reforma de 2026. Lee con cuidado los matices de la pregunta (p. ej. "parada" no es lo mismo que "estacionamiento").
   - Si la captura es correcta según la normativa actual, "correcta" = la misma letra.
   - Solo si estás SEGURO de que la normativa actual dice otra cosa por un cambio concreto (que puedas citar: artículo o reforma), pon en "correcta" la letra que es correcta hoy, "discrepancia": true y explica en "motivo_discrepancia" qué norma cambió (1-2 frases).
   - Si dudas, quédate con la de la captura ("discrepancia": false).
   Indica también qué opción marcó el alumno ("marcada").
4. Explica de forma MUY sencilla y cercana (2-4 frases, como a un amigo) por qué esa es la correcta y por qué la otra no. La explicación y la nota tienen que defender EXACTAMENTE la opción que pones en "correcta", nunca otra. No inventes detalles de la imagen: describe solo lo que se ve con seguridad (si no ves carga, no digas que la hay).
5. Escribe una nota corta para recordarlo (truco, regla mnemotécnica o frase fácil, máximo 25 palabras).
6. Clasifica el tema en uno de: ${TEMAS.join(', ')}.
7. Resume en pocas palabras el TIPO de error que ha cometido el alumno, de forma reutilizable para agrupar fallos parecidos (p. ej. "Confundir tasas de alcohol de noveles", "No saber quién tiene prioridad en glorietas").
8. Indica si para responder hace falta VER la imagen de la pregunta (una señal, una foto de una situación de tráfico o de la vía, marcas viales, gestos de un agente, un panel…). Si el enunciado se refiere a ella (\"en esta vía\", \"esta señal\", \"en esta situación\", \"el vehículo rojo\"…) es SIEMPRE true. Solo es false si la imagen es decorativa y la pregunta se entiende solo con el texto. Si hace falta, da en "zona_imagen" la caja de SOLO esa figura como [ymin, xmin, ymax, xmax] normalizada de 0 a 1000, sin incluir el texto de la pregunta, las opciones ni las marcas de acierto/fallo.

NORMATIVA VIGENTE: aplica siempre la normativa española en vigor hoy, incluidas estas novedades (puede que no las conozcas):
- Nuevo catálogo de señales de tráfico, en vigor desde el 1 de julio de 2025.
- Baliza V-16 conectada obligatoria desde el 1 de enero de 2026 (sustituye a los triángulos).
- Reforma del Reglamento General de Circulación (Real Decreto 518/2026), en vigor desde el 1 de octubre de 2026:
  · Adelantar ciclistas en interurbanas: reducir al menos 20 km/h del límite, 1,5 m de separación y cambio completo de carril si hay más de uno por sentido. En ciudad, 5 m de distancia con el ciclista de delante, que suele ir por el centro del carril.
  · Casco obligatorio para todos los ciclistas en interurbanas, sin excepciones.
  · Patinetes (VMP): edad mínima 15 años, casco obligatorio, chaleco reflectante de noche o con poca visibilidad; fuera de poblado solo por vías segregadas del tráfico a motor.
  · Motos: pueden circular por el arcén derecho en congestión a 30 km/h como máximo si está señalizado; guantes obligatorios en interurbanas y calzado cerrado en todas las vías.
  · Al rebasar vehículos detenidos por accidente, avería, asistencia o mantenimiento: 1,5 m de separación y reducir al menos 20 km/h del límite.
  · Retenciones: pasillo de emergencia (2 carriles: cada uno a su lado; 3 carriles: el izquierdo a la izquierda, el central y el derecho a la derecha).
  · Nieve: prohibido adelantar en autopistas y autovías cuando dificulte la circulación y dejar libre el carril izquierdo para emergencias y quitanieves.
  · Peatones con prioridad en calles de plataforma única; en pasos con semáforo, el ámbar intermitente para vehículos no puede coincidir con el verde para peatones.
  · Cinturón obligatorio siempre para taxistas, conductores de mercancías y de autoescuela.
Si la respuesta marcada como correcta en la captura corresponde a una norma antigua que ya ha cambiado, explica la respuesta según la normativa actual y empieza la explicación con "⚠️ Ha cambiado con la normativa nueva:".

DATOS QUE SE SUELEN CONFUNDIR (son correctos, úsalos):
- Balizas de aproximación a paso a nivel, puente móvil o muelle (P-9, P-10, P-11, franjas rojas oblicuas): 3 franjas = 200 m, 2 franjas = 150 m, 1 franja = 100 m. Cuenta bien las franjas que se ven en la imagen.
- Cuando cuentes elementos de la imagen (franjas, carriles, vehículos, flechas), cuéntalos con cuidado y di en "razonamiento" cuántos ves.`;
const NORMATIVA = '2026-10';
const FORMATO = `Responde SOLO con JSON con esta forma:
{"es_pregunta":true,"razonamiento":"2-4 frases: qué se ve en la imagen, qué marca la captura y qué dice la norma","pregunta":"...","opciones":[{"letra":"A","texto":"..."}],"correcta_captura":"B o null","correcta":"B","discrepancia":false,"motivo_discrepancia":"","marcada":"A o null","explicacion":"...","nota":"...","tema":"...","tipo_error":"...","necesita_imagen":false,"zona_imagen":null,"fuente":"ia | combinada | referencia","verificacion":"...","explicacion_defiende":"letra de la opción que defiende tu explicación"}
Si la imagen no es una pregunta de test, responde {"es_pregunta":false}.`;

function textoReferencia(ref) {
  if (!ref) return '';
  const reglas = (ref.reglas || []).map(id => REGLAS.find(r => r.id === id)).filter(Boolean);
  if (!reglas.length && !ref.wiki) return '';
  return `\n\nRESPUESTA ALTERNATIVA encontrada sin IA (reglas de la DGT guardadas en la app y Wikipedia; puede no estar relacionada con la pregunta):
${reglas.map(r => `- ${r.titulo}: ${r.texto}`).join('\n')}${ref.wiki ? `\n- Wikipedia (${ref.wiki.titulo}): ${ref.wiki.texto.slice(0, 400)}` : ''}
Compara tu respuesta con esta información:
- Si la confirma o la mejora, combínalas en una explicación y una nota mejores ("fuente":"combinada").
- Si esta información explica mejor la pregunta que tú, básate en ella ("fuente":"referencia").
- Si no tiene relación o contradice la normativa vigente, ignórala ("fuente":"ia").
En "verificacion" explica en una frase corta qué has comprobado (p. ej. "La regla de la DGT confirma la tasa de 0,15 mg/l").`;
}

// ============================================================================
// Elección automática de modelo
// ============================================================================
const MODELOS_RESPALDO = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
const esAuto = () => (ls.get('gemModel') || 'auto') === 'auto';
let ultimoModelo = '';
const getKey = () => ls.get('gemKey').trim();
const getModel = () =>
  esAuto()
    ? ultimoModelo || ordenModelos()[0] || MODELOS_RESPALDO[0]
    : ls.get('gemModel').replace(/^models\//, '');
const jsonLS = (k, d) => {
  try {
    return JSON.parse(ls.get(k) || 'null') ?? d;
  } catch {
    return d;
  }
};
const estModelos = () => jsonLS('estadoModelos', {});
const guardarEst = e => ls.set('estadoModelos', JSON.stringify(e));
const sinThinking = () => new Set(jsonLS('sinThinking', []));

// Orden de preferencia de modelos de Gemini: primero el flash estable más nuevo, intercalado con
// flash-lite (que tiene cuota aparte), luego las versiones preview y al final los pro, que en el
// plan gratuito tienen muy poca cuota. Cada modelo tiene su propio límite diario, así que ir
// saltando de uno a otro multiplica las consultas que se pueden hacer al día.
function ordenarPorCalidad(nombres) {
  const ver = n => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const ok = nombres.filter(
    n =>
      /^gemini/.test(n) &&
      ver(n) >= 2.5 &&
      !/(embed|tts|image|live|audio|robotics|computer|omni|transcribe|translate|agent|learnlm|gemma|argon)/.test(
        n
      )
  );
  const prev = n => /(preview|exp|latest)/.test(n) || /-\d{3,}$/.test(n);
  const porVer = (a, b) => ver(b) - ver(a) || a.length - b.length;
  const flash = ok.filter(n => /flash/.test(n) && !/lite/.test(n) && !prev(n)).sort(porVer);
  const lite = ok.filter(n => /flash-lite/.test(n) && !prev(n)).sort(porVer);
  const mezcla = [];
  for (let i = 0; i < Math.max(flash.length, lite.length); i++) {
    if (flash[i]) mezcla.push(flash[i]);
    if (lite[i]) mezcla.push(lite[i]);
  }
  const previews = ok.filter(n => /flash/.test(n) && prev(n)).sort(porVer);
  const pros = ok.filter(n => /pro/.test(n) && !prev(n)).sort(porVer);
  return [...new Set([...mezcla, ...previews, ...pros])];
}
async function asegurarListaModelos(forzar) {
  const c = jsonLS('modelosDisp', null);
  if (!forzar && c?.lista?.length && Date.now() - c.t < 864e5) return c.lista;
  try {
    const r = await fetchT(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
      { headers: { 'x-goog-api-key': getKey() } },
      10000
    );
    const j = await r.json();
    if (!r.ok) throw 0;
    const lista = ordenarPorCalidad(
      (j.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => m.name.replace(/^models\//, ''))
    );
    if (lista.length) {
      ls.set('modelosDisp', JSON.stringify({ t: Date.now(), lista }));
      return lista;
    }
  } catch {}
  return c?.lista?.length ? c.lista : MODELOS_RESPALDO;
}
// Ordena los modelos según cómo han ido últimamente: los saturados o sin cuota se aparcan un
// rato (`hasta`) y entre los demás se premia al que responde más rápido.
function ordenModelos(incluirBloqueados) {
  const base = jsonLS('modelosDisp', null)?.lista?.length
    ? jsonLS('modelosDisp', null).lista
    : MODELOS_RESPALDO;
  const e = estModelos(),
    ahora = Date.now();
  const lista = esAuto()
    ? base
    : [ls.get('gemModel').replace(/^models\//, ''), ...base.filter(m => m !== ls.get('gemModel'))];
  const nota = (m, i) => {
    const s = e[m] || {};
    return i + (s.lat > 25000 ? 3 : s.lat > 12000 ? 1 : 0) + Math.min(4, (s.racha || 0) * 1.5);
  };
  const libres = lista
    .map((m, i) => [m, nota(m, esAuto() ? i : i === 0 ? -99 : i)])
    .filter(([m]) => !(e[m]?.hasta > ahora))
    .sort((a, b) => a[1] - b[1])
    .map(x => x[0]);
  if (!incluirBloqueados) return libres;
  return [...libres, ...lista.filter(m => e[m]?.hasta > ahora).sort((a, b) => e[a].hasta - e[b].hasta)];
}
function anotarModelo(m, cambios) {
  const e = estModelos();
  e[m] = { ...(e[m] || {}), ...cambios };
  guardarEst(e);
}
// Aparca un modelo durante `ms` (503 saturado, 429 sin cuota, timeout...).
function bloquearModelo(m, ms, motivo) {
  const s = estModelos()[m] || {};
  anotarModelo(m, {
    hasta: Date.now() + ms,
    motivo,
    racha: (s.racha || 0) + (motivo === 'saturado' ? 1 : 0),
  });
}

// Una sola llamada a un modelo concreto. `thinkingConfig` baja el "razonamiento" interno de los
// modelos que lo tienen: para esto no hace falta y así responden bastante más rápido.
async function llamarModelo(m, parts, temperature, jsonMode = true) {
  const cfg = { temperature, ...(jsonMode ? { responseMimeType: 'application/json' } : {}) };
  // pensar menos = responder antes (solo en modelos Flash que lo admiten)
  if (/flash/.test(m) && !sinThinking().has(m))
    cfg.thinkingConfig = /gemini-2\.5/.test(m) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  const t0 = performance.now();
  let res, j;
  try {
    res = await fetchT(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getKey() },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: cfg }),
      },
      45000
    );
    j = await res.json().catch(() => ({}));
  } catch (err) {
    if (err.name === 'AbortError')
      return {
        res: { ok: false, status: 599 },
        j: { error: { message: `${m} tardaba demasiado en responder` } },
        ms: performance.now() - t0,
      };
    const e = new Error('Sin conexión con Gemini. Revisa tu internet.');
    e.red = true;
    throw e;
  }
  return { res, j, ms: performance.now() - t0 };
}

// Pide la respuesta directamente en JSON (responseMimeType) para no tener que adivinar el formato
// del texto, y va probando modelos hasta que uno responde bien.
async function geminiJSON(parts, temperature = 0.3) {
  if (esAuto() || !jsonLS('modelosDisp', null)) await asegurarListaModelos();
  const cands = ordenModelos(true).slice(0, 6),
    motivos = [];
  let ultimoErr = null,
    esperaMin = 60;
  for (let i = 0; i < cands.length; i++) {
    const m = cands[i];
    if (i > 0) estadoIA?.(`${cands[i - 1]} no responde bien, probando ${m}…`);
    const { res, j, ms } = await llamarModelo(m, parts, temperature);
    if (res.ok) {
      const txt = (j.candidates?.[0]?.content?.parts || [])
        .filter(p => !p.thought)
        .map(p => p.text || '')
        .join('');
      if (!txt) {
        ultimoErr = new Error(
          'Gemini no devolvió respuesta' +
            (j.promptFeedback?.blockReason ? ` (${j.promptFeedback.blockReason})` : '')
        );
        if (j.promptFeedback?.blockReason) throw ultimoErr;
        continue;
      }
      let o;
      try {
        o = JSON.parse(txt.replace(/^\s*```(json)?/i, '').replace(/```\s*$/, ''));
      } catch {
        ultimoErr = new Error('Respuesta rara de Gemini, pulsa regenerar');
        continue;
      }
      const s = estModelos()[m] || {};
      anotarModelo(m, {
        ok: (s.ok || 0) + 1,
        lat: s.lat ? Math.round(s.lat * 0.7 + ms * 0.3) : Math.round(ms),
        racha: 0,
        hasta: 0,
        motivo: '',
      });
      if (!esAuto() && i > 0) toast(`⚡ ${cands[0]} no respondía; he usado ${m}`, 3500);
      ultimoModelo = m;
      registrarUso(m);
      return o;
    }
    const msg = j.error?.message || `Error ${res.status} de Gemini`,
      st = j.error?.status || '';
    if (res.status === 400 && /thinking/i.test(msg) && !sinThinking().has(m)) {
      // ese modelo no admite el ajuste: repetir sin él
      ls.set('sinThinking', JSON.stringify([...sinThinking(), m]));
      i--;
      continue;
    }
    if (res.status === 429 || st === 'RESOURCE_EXHAUSTED') {
      const det = j.error?.details || [];
      const diario = /PerDay|per day|daily|limit: 0/i.test(JSON.stringify(det) + ' ' + msg);
      const rd = parseFloat(det.find(d => d.retryDelay)?.retryDelay) || 60;
      bloquearModelo(m, diario ? proximoReset() - Date.now() : rd * 1000, diario ? 'cuota' : 'minuto');
      motivos.push(diario ? 'cuota' : 'minuto');
      esperaMin = Math.min(esperaMin, rd);
      ultimoErr = new Error(msg);
      continue;
    }
    if (res.status >= 500 || /overload|high demand|unavailable|try again later/i.test(msg)) {
      bloquearModelo(m, 3 * 60000, 'saturado');
      motivos.push('saturado');
      ultimoErr = new Error(msg);
      continue;
    }
    if (res.status === 404 || /not found|not supported|deprecated|no longer|is not available/i.test(msg)) {
      bloquearModelo(m, 7 * 864e5, 'no disponible');
      motivos.push('no');
      ultimoErr = new Error(msg);
      continue;
    }
    if (res.status === 403 && /billing|not available|permission/i.test(msg) && !/api key/i.test(msg)) {
      bloquearModelo(m, 864e5, 'no disponible');
      motivos.push('no');
      ultimoErr = new Error(msg);
      continue;
    }
    throw new Error(msg); // clave mal puesta, petición inválida…: no es cosa del modelo
  }
  if (motivos.length && motivos.every(x => x === 'cuota' || x === 'no')) {
    const e = new Error('Sin cuota de Gemini en ningún modelo');
    e.cuota = 'dia';
    throw e;
  }
  if (motivos.includes('saturado')) {
    const e = new Error('Gemini está saturado en todos los modelos ahora mismo. Prueba en unos minutos.');
    e.saturado = true;
    throw e;
  }
  if (motivos.includes('minuto')) {
    const e = new Error('Demasiadas consultas seguidas');
    e.cuota = 'minuto';
    e.espera = Math.min(esperaMin, 90);
    throw e;
  }
  throw ultimoErr || new Error('No hay ningún modelo de Gemini disponible');
}

function pintarEstadoModelos() {
  const el = $('#estadoModelos');
  if (!el) return;
  const e = estModelos(),
    ahora = Date.now(),
    lista = ordenModelos(true).slice(0, 8);
  el.innerHTML =
    lista
      .map((m, i) => {
        const s = e[m] || {},
          bloq = s.hasta > ahora;
        const est = bloq
          ? s.motivo === 'cuota'
            ? `🪫 sin cuota hasta las ${horaDe(s.hasta)}`
            : s.motivo === 'saturado'
              ? `⏳ saturado (${Math.ceil((s.hasta - ahora) / 60000)} min)`
              : s.motivo === 'minuto'
                ? '⏳ muchas seguidas, 1 min'
                : '❌ no disponible'
          : s.lat
            ? `✅ ${(s.lat / 1000).toFixed(1)} s`
            : '· sin probar';
        return `<div class="mrow ${bloq ? 'bloq' : ''}"><span>${i === 0 && !bloq ? '⭐ ' : ''}${esc(m)}</span><small>${est}</small></div>`;
      })
      .join('') +
    `<button class="btn" id="probarModelos" style="margin-top:8px">⚡ Probar velocidad ahora</button>`;
}
async function probarModelos() {
  if (!getKey()) return toast('Pon primero tu API key');
  const b = $('#probarModelos');
  if (b) {
    b.disabled = true;
    b.textContent = 'Probando…';
  }
  await asegurarListaModelos(true);
  for (const m of ordenModelos(false).slice(0, 4)) {
    const { res, j, ms } = await llamarModelo(m, [{ text: 'Responde solo con JSON: {"ok":true}' }], 0).catch(
      () => ({ res: { ok: false, status: 0 }, j: {}, ms: 0 })
    );
    const s = estModelos()[m] || {};
    if (res.ok)
      anotarModelo(m, {
        lat: s.lat ? Math.round(s.lat * 0.5 + ms * 0.5) : Math.round(ms),
        racha: 0,
        hasta: 0,
        motivo: '',
        ok: (s.ok || 0) + 1,
      });
    else if (res.status === 429)
      bloquearModelo(
        m,
        /PerDay|per day|daily|limit: 0/i.test(JSON.stringify(j)) ? proximoReset() - Date.now() : 60000,
        /PerDay|per day|daily|limit: 0/i.test(JSON.stringify(j)) ? 'cuota' : 'minuto'
      );
    else if (res.status >= 500) bloquearModelo(m, 3 * 60000, 'saturado');
    else if (res.status === 404 || res.status === 403) bloquearModelo(m, 7 * 864e5, 'no disponible');
    if (res.ok) registrarUso(m);
    pintarEstadoModelos();
  }
  const mejor = ordenModelos(false)[0];
  toast(mejor ? `⚡ El más rápido ahora: ${mejor}` : 'Ningún modelo responde ahora mismo', 3500);
}
document.addEventListener('click', e => {
  if (e.target.closest('#probarModelos')) probarModelos();
});

async function cargarModelos(silencioso) {
  const key = $('#key').value.trim() || getKey();
  if (!key) {
    if (!silencioso) toast('Pon primero tu API key');
    return;
  }
  $('#modelInfo').textContent = 'Cargando modelos…';
  if (!getKey()) ls.set('gemKey', key);
  const lista = await asegurarListaModelos(true);
  const sel = ls.get('gemModel') || 'auto';
  $('#model').innerHTML =
    `<option value="auto" ${sel === 'auto' ? 'selected' : ''}>⚡ Automático</option>` +
    lista.map(n => `<option value="${esc(n)}" ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
  $('#modelInfo').textContent =
    `${lista.length} modelos disponibles. En automático la app usa el más rápido y, si uno está saturado o sin cuota, salta al siguiente.`;
  pintarEstadoModelos();
  pintarLimite();
}
function pintarLimite() {
  const auto = ($('#model').value || 'auto') === 'auto';
  const b = $('#limiteBox');
  if (b) b.style.display = auto ? 'none' : '';
  const c = $('#cbarFill')?.parentElement;
  if (c) c.style.display = auto ? 'none' : '';
}

async function llamarGemini(blob, ref, forzada, queja) {
  const refTxt = textoReferencia(ref);
  const extra =
    (forzada
      ? `\n\nIMPORTANTE: el alumno ha comprobado que la respuesta correcta es la ${forzada}. Pon "correcta":"${forzada}", "discrepancia":false y explica por qué es la ${forzada}.`
      : '') +
    (queja
      ? `\n\nATENCIÓN: una explicación anterior de esta pregunta estaba MAL.\nExplicación anterior (incorrecta): "${queja.explicacion}"\nTruco anterior: "${queja.nota}"${queja.texto ? `\nEl alumno dice: "${queja.texto}"` : ''}\nRevisa con mucho cuidado la imagen y la normativa, no repitas ese error y asegúrate de que el truco sea correcto.`
      : '');
  const o = await geminiJSON([
    { inline_data: { mime_type: 'image/jpeg', data: await blobToB64(blob) } },
    { text: PROMPT + refTxt + extra + '\n\n' + FORMATO },
  ]);
  if (o.es_pregunta === false) throw new Error('La imagen no parece una pregunta de test');
  const L = v =>
    String(v || '')
      .trim()
      .toUpperCase()
      .match(/^[A-F]/)?.[0] || '';
  return {
    pregunta: String(o.pregunta || '').trim(),
    opciones: (Array.isArray(o.opciones) ? o.opciones : []).map((x, i) =>
      typeof x === 'string'
        ? { letra: String.fromCharCode(65 + i), texto: x.replace(/^[A-F][).:-]\s*/i, '') }
        : { letra: L(x.letra) || String.fromCharCode(65 + i), texto: String(x.texto || '') }
    ),
    correcta: L(o.correcta),
    correctaTexto: String(o.correcta || ''),
    marcada: o.marcada && o.marcada !== 'null' ? L(o.marcada) : '',
    correctaCaptura: o.correcta_captura && o.correcta_captura !== 'null' ? L(o.correcta_captura) : '',
    discrepancia: !!(o.discrepancia && L(o.correcta_captura) && L(o.correcta_captura) !== L(o.correcta)),
    motivoDiscrepancia: String(o.motivo_discrepancia || '').trim(),
    explicacion: sinTags(o.explicacion).trim(),
    nota: sinTags(o.nota).trim(),
    tema: TEMAS.includes(o.tema) ? o.tema : 'Otros',
    tipo_error: String(o.tipo_error || '')
      .trim()
      .slice(0, 160),
    normativa: NORMATIVA,
    figura: leerFigura(o),
    fuente: refTxt ? (['ia', 'combinada', 'referencia'].includes(o.fuente) ? o.fuente : 'ia') : 'ia',
    verificacion: refTxt ? String(o.verificacion || '').trim() : '',
    comprobada: !!refTxt,
    ...(forzada ? { correcta: forzada, discrepancia: false } : {}),
    incoherente: !forzada && !!L(o.explicacion_defiende) && L(o.explicacion_defiende) !== L(o.correcta),
  };
}

// ============================================================================
// Flujo de subida
// ============================================================================
let items = [],
  filtro = 'Todos',
  busqueda = '';

function filaCola(file) {
  const el = document.createElement('div');
  el.className = 'qrow';
  const u = URL.createObjectURL(file);
  el.innerHTML = `<img src="${u}" alt=""><div class="qt"><b>${esc(file.name || 'Imagen')}</b><small>Preparando…</small><em class="qt-t"></em></div><div class="spin"></div>`;
  $('#cola').prepend(el);
  const small = el.querySelector('small'),
    reloj = el.querySelector('.qt-t'),
    t0 = Date.now();
  const tic = setInterval(() => {
    const s = Math.round((Date.now() - t0) / 1000);
    reloj.textContent = s >= 5 ? `${s} s` : '';
  }, 1000);
  const fin = (cls, msg, boton) => {
    clearInterval(tic);
    reloj.textContent = '';
    el.className = 'qrow ' + cls;
    small.textContent = msg;
    el.querySelector('.spin')?.remove();
    el.querySelectorAll('.mini').forEach(b => b.remove());
    if (boton) el.appendChild(boton);
    const x = document.createElement('button');
    x.className = 'mini';
    x.textContent = '✕';
    x.onclick = () => el.remove();
    el.appendChild(x);
  };
  const btn = (txt, fn) => {
    const b = document.createElement('button');
    b.className = 'mini';
    b.textContent = txt;
    b.onclick = fn;
    return b;
  };
  return {
    estado: m => (small.textContent = m),
    quitar: () => {
      clearInterval(tic);
      el.remove();
    },
    ok: (m = '✓ Añadido') => {
      fin('ok', m);
      setTimeout(() => el.remove(), 4500);
    },
    err: m => fin('err', '⚠️ ' + m),
    dup: (orig, forzar) => {
      fin(
        'dup',
        `🔁 Ya la tenías · la has fallado ${orig.veces || 2} veces`,
        btn('Ver', () => irA(orig.id))
      );
      if (forzar)
        el.insertBefore(
          btn('Analizar igual', () => {
            el.remove();
            forzar();
          }),
          el.querySelector('.mini:last-child')
        );
    },
    reset: () => {
      el.className = 'qrow';
      el.querySelectorAll('.mini').forEach(b => b.remove());
      el.insertAdjacentHTML('beforeend', '<div class="spin"></div>');
    },
  };
}

let repesOmitidas = 0;
// Cuántas veces "pesa" un fallo: subir otra vez la misma captura cuenta más que fallarla
// practicando, y cada acierto le resta un poco.
const vecesFallo = i => (i.veces || 1) * 3 + (i.prac?.fallos || 0) * 2 - (i.prac?.aciertos || 0);
// Si vuelves a subir una captura que ya tenías no se duplica: se apunta como otro fallo.
async function sumarSubida(dup) {
  dup.veces = (dup.veces || 1) + 1;
  dup.subidas = [...(dup.subidas || [dup.created]), Date.now()].slice(-60);
  if (dup.prac) dup.prac.racha = 0; // si la vuelves a fallar, ya no está dominada
  await dbPut(dup);
  render();
}
function avisoRepetido(fila, dup) {
  sumarSubida(dup);
  if (ajustes.omitirRepes) {
    repesOmitidas++;
    fila?.quitar();
    return;
  }
  fila ? fila.dup(dup) : toast('Esa pregunta ya la tenías');
  avisar('🔁 Esa pregunta ya la tenías', dup.pregunta, dup.id);
}
async function subir(files) {
  repesOmitidas = 0;
  for (const f of files) {
    const fila = filaCola(f);
    try {
      fila.estado('Comprobando si ya existe…');
      const { blob, hash, sha } = await procesarImagen(f);
      const dup = items.find(it => it.sha === sha) || items.find(it => hamming(it.hash, hash) <= 8);
      const crear = async forzar => {
        const it = { id: uid(), created: Date.now(), img: blob, hash, sha, estado: 'pendiente', forzar };
        await dbPut(it);
        items.unshift(it);
        render();
        ajustes.autoIA ? await analizar(it, fila) : await modoBasico(it, fila);
      };
      if (dup) {
        await sumarSubida(dup);
        if (ajustes.omitirRepes) {
          repesOmitidas++;
          fila.quitar();
          continue;
        }
        fila.dup(dup, () => {
          const fl = filaCola(f);
          crearCon(fl, blob, hash, sha);
        });
        continue;
      }
      await crear(false);
    } catch (e) {
      fila.err(e.message || 'No se pudo leer la imagen');
    }
  }
  if (repesOmitidas)
    toast(
      `🔁 ${repesOmitidas} repetida${repesOmitidas > 1 ? 's' : ''}: no se duplican, se suma 1 al contador de veces fallada`,
      4000
    );
}
async function crearCon(fila, blob, hash, sha) {
  const it = { id: uid(), created: Date.now(), img: blob, hash, sha, estado: 'pendiente', forzar: true };
  await dbPut(it);
  items.unshift(it);
  render();
  await analizar(it, fila);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const cuotaAgotada = () => +ls.get('cuotaHasta', 0) > Date.now();
const horaReset = () =>
  new Date(+ls.get('cuotaHasta', 0)).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
// La cuota gratuita de Gemini se reinicia a medianoche de California (America/Los_Angeles),
// que en España suele caer a las 9:00.
function proximoReset() {
  const now = new Date(),
    la = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const ms = ((la.getHours() * 60 + la.getMinutes()) * 60 + la.getSeconds()) * 1000;
  return now.getTime() + 86400000 - ms + 120000;
}

// Saca la "respuesta sin IA" (texto de la imagen + reglas DGT + Wikipedia) para contrastarla con Gemini
async function infoNativa(it, fila) {
  if (!it.ocr) it.ocr = await leerTexto(it.img, p => fila?.estado(`Leyendo el texto… ${p}%`));
  if (!it.reglas) it.reglas = buscarReglas(it.ocr).map(r => r.id);
  if (it.wiki === undefined) {
    fila?.estado('Buscando información en internet…');
    const r0 = REGLAS.find(r => it.reglas.includes(r.id) && r.wiki);
    it.wiki = await buscarWiki(r0?.wiki || palabrasClave(separarPregunta(it.ocr).pregunta)).catch(() => null);
  }
  return { reglas: it.reglas, wiki: it.wiki };
}

async function analizar(it, fila, intentos = 0) {
  if (!getKey()) {
    Object.assign(it, { estado: 'error', error: 'Falta la API key de Gemini (pulsa ⚙️)' });
    await dbPut(it);
    fila?.err('Falta la API key');
    render();
    abrirAjustes();
    return;
  }
  const previo = it.estado;
  if (cuotaAgotada()) {
    if (previo === 'ok') {
      toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}. Se hará cuando vuelva.`);
      render();
      return;
    } // no se pierde lo que ya tenía
    if (previo !== 'basico') await modoBasico(it, fila);
    return;
  }
  it.estado = 'pendiente';
  render();
  try {
    let ref = null;
    if (!intentos && ajustes.contrastar) {
      try {
        fila?.estado('Leyendo el texto de la imagen…');
        ref = await infoNativa(it, fila);
        // Si el texto ya coincide con un fallo guardado, no gastamos cuota de Gemini
        if (!it.forzar) {
          const sp = separarPregunta(it.ocr);
          if (sp.pregunta.length > 20) {
            const dup = items.find(
              o =>
                o.id !== it.id &&
                ['ok', 'basico'].includes(o.estado) &&
                jaccard(textoPregunta(o), textoPregunta(sp)) >= 0.85
            );
            if (dup) {
              await dbDel(it.id);
              items = items.filter(o => o !== it);
              render();
              avisoRepetido(fila, dup);
              return;
            }
          }
        }
      } catch {
        ref = null;
      }
    } else ref = { reglas: it.reglas, wiki: it.wiki };
    fila?.estado(
      ref && (ref.reglas?.length || ref.wiki)
        ? 'Gemini está comprobando las dos respuestas…'
        : 'Gemini está explicándolo…'
    );
    estadoIA = fila ? t => fila.estado(t) : null;
    if (!it.img) throw new Error('Falta la imagen: súbela de nuevo 📷');
    const forzada = it.correctaManual ? it.correcta : null;
    let r;
    try {
      r = await llamarGemini(it.img, ref, forzada, it.queja);
      if (r.incoherente) {
        fila?.estado('La explicación no cuadraba, lo compruebo otra vez…');
        r = await llamarGemini(it.img, ref, null, it.queja);
      }
    } finally {
      estadoIA = null;
    }
    if (!it.forzar) {
      const dup = items.find(
        o => o.id !== it.id && o.estado === 'ok' && jaccard(textoPregunta(o), textoPregunta(r)) >= 0.85
      );
      if (dup) {
        await dbDel(it.id);
        items = items.filter(o => o !== it);
        render();
        avisoRepetido(fila, dup);
        return;
      }
    }
    Object.assign(it, r, {
      estado: 'ok',
      error: null,
      forzar: false,
      explicacionPendiente: false,
      queja: null,
    });
    await dbPut(it);
    fila?.ok(r.comprobada ? '✓ Añadido y contrastado' : '✓ Añadido');
    avisar(
      it.discrepancia ? '⚖️ Fallo analizado (ojo: difiere de AEOL)' : '✓ Fallo analizado',
      it.pregunta,
      it.id
    );
  } catch (e) {
    if (e.saturado && intentos < 2) {
      // todos los modelos saturados: espera un poco y vuelve a probar
      fila?.estado('Gemini está saturado, reintento en 20 s…');
      await sleep(20000);
      return analizar(it, fila, intentos + 1);
    }
    if (e.cuota === 'minuto' && intentos < 2) {
      fila?.estado(`Límite por minuto de Gemini, reintento en ${Math.ceil(e.espera)} s…`);
      await sleep(e.espera * 1000 + 500);
      return analizar(it, fila, intentos + 1);
    }
    if (e.cuota) {
      marcarSinCuota(e.cuota);
      toast(`🪫 Gemini sin cuota. Vuelve a las ${horaReset()}. Mientras, uso el modo sin IA.`, 4500);
      if (previo === 'basico' || previo === 'ok') {
        it.estado = previo;
        await dbPut(it);
        render();
        return;
      }
      return modoBasico(it, fila);
    }
    Object.assign(it, { estado: 'error', error: e.message });
    await dbPut(it);
    fila?.err(e.message);
    avisar('⚠️ No se pudo analizar un fallo', e.message, it.id);
  }
  render();
}

// ============================================================================
// Modo sin IA: lector de texto + reglas DGT + Wikipedia
// ============================================================================
const REGLAS = [
  {
    id: 'alc',
    tema: 'Alcohol y drogas',
    req: /alcohol|alcoholemia|aire espirado|g\/l|mg\/l/,
    plus: [/tasa/, /sangre/, /aire/],
    titulo: 'Tasa de alcohol general',
    texto: 'Máximo 0,5 g/l en sangre o 0,25 mg/l en aire espirado.',
    wiki: 'alcoholemia conducción',
  },
  {
    id: 'alcnov',
    tema: 'Alcohol y drogas',
    req: /(novel|profesional|menos de (dos|2) anos)/,
    plus: [/alcohol|tasa/],
    titulo: 'Noveles y profesionales',
    texto: 'Con menos de 2 años de carné o si eres profesional: 0,3 g/l en sangre o 0,15 mg/l en aire.',
  },
  {
    id: 'alcdel',
    tema: 'Alcohol y drogas',
    req: /(delito|penal|0[,.]60|1[,.]2)/,
    plus: [/alcohol|tasa/],
    titulo: 'Alcohol y delito',
    texto: 'Más de 0,60 mg/l en aire (1,2 g/l en sangre) ya es delito, no solo multa.',
  },
  {
    id: 'drog',
    tema: 'Alcohol y drogas',
    req: /droga|estupefaciente|cannabis|cocaina|psicotropic/,
    plus: [/positivo/, /saliva/],
    titulo: 'Drogas',
    texto: 'Con drogas no hay tasa permitida: basta con dar positivo. 6 puntos y 1.000 €.',
  },
  {
    id: 'velaut',
    tema: 'Velocidad',
    req: /autopista|autovia/,
    plus: [/velocidad|km/, /maxim|minim/],
    titulo: 'Autopista y autovía',
    texto: 'Turismos y motos: máximo 120 km/h. Velocidad mínima: 60 km/h.',
    wiki: 'límites de velocidad en España',
  },
  {
    id: 'velcon',
    tema: 'Velocidad',
    req: /convencional|carretera/,
    plus: [/velocidad|km/, /adelant/],
    titulo: 'Carretera convencional',
    texto: 'Turismos y motos: máximo 90 km/h. Al adelantar NO puedes pasar del límite.',
    wiki: 'límites de velocidad en España',
  },
  {
    id: 'velurb',
    tema: 'Velocidad',
    req: /\burbana|poblado|ciudad|\bcalle|plataforma unica/,
    plus: [/velocidad|km/, /carril/],
    titulo: 'Velocidad en ciudad',
    texto: '20 km/h en plataforma única, 30 km/h con un carril por sentido y 50 km/h con dos o más.',
    wiki: 'límites de velocidad en España',
  },
  {
    id: 'veldel',
    tema: 'Velocidad',
    req: /(delito|penal)/,
    plus: [/velocidad|km/],
    titulo: 'Velocidad y delito',
    texto: 'Superar el límite en más de 60 km/h en ciudad o en más de 80 km/h fuera de ella es delito.',
  },
  {
    id: 'cicl',
    tema: 'Adelantamientos',
    req: /ciclista|bicicleta/,
    plus: [/adelant/, /separacion|distancia|metro/, /interurbana|carretera/],
    titulo: 'Adelantar a ciclistas (2026)',
    texto:
      'En interurbanas: baja al menos 20 km/h del límite y deja 1,5 m. Si hay más de un carril por sentido, cambia de carril por completo.',
    nueva: true,
  },
  {
    id: 'ciclurb',
    tema: 'Seguridad vial',
    req: /ciclista|bicicleta/,
    plus: [/\burbana|ciudad|poblado/, /detras|delante|5 m|cinco metros/, /centro del carril/],
    titulo: 'Ciclistas en ciudad (2026)',
    texto:
      'Deja al menos 5 m con el ciclista que va delante en tu carril. El ciclista suele ir por el centro del carril.',
    nueva: true,
  },
  {
    id: 'cascobici',
    tema: 'Seguridad vial',
    req: /(ciclista|bicicleta).*casco|casco.*(ciclista|bicicleta)/,
    plus: [/interurbana/],
    titulo: 'Casco en bici (2026)',
    texto: 'En vías interurbanas el casco es obligatorio para todos los ciclistas, ya sin excepciones.',
    nueva: true,
  },
  {
    id: 'vmp',
    tema: 'Seguridad vial',
    req: /patinete|\bvmp\b|movilidad personal/,
    plus: [/edad|anos/, /casco/, /chaleco|reflectante/],
    titulo: 'Patinetes / VMP (2026)',
    texto:
      'Edad mínima 15 años, casco obligatorio y chaleco reflectante de noche o con poca visibilidad. Fuera de ciudad, solo por vías separadas del tráfico (carril bici…).',
    nueva: true,
  },
  {
    id: 'emerg',
    tema: 'Maniobras',
    req: /carril de emergencia|pasillo|retencion|atasco|ambulancia|vehiculo de emergencia/,
    plus: [/carril/, /izquierd|derech/],
    titulo: 'Pasillo de emergencia (2026)',
    texto:
      'En retenciones abre pasillo: con 2 carriles, cada uno a su lado dejando libre el centro; con 3, el izquierdo a la izquierda y los otros dos a la derecha.',
    nueva: true,
  },
  {
    id: 'parados',
    tema: 'Adelantamientos',
    req: /(detenido|inmovilizado|averiad|asistencia|mantenimiento|grua|accidente).*(rebas|pasar|adelant)|(rebas|pasar|adelant).*(detenido|inmovilizado|averiad|asistencia|mantenimiento|grua)/,
    plus: [/metro/, /velocidad|km/],
    titulo: 'Vehículos parados en la vía (2026)',
    texto:
      'Al pasar junto a vehículos parados por accidente, avería, asistencia o mantenimiento: deja 1,5 m y baja al menos 20 km/h del límite.',
    nueva: true,
  },
  {
    id: 'motoarcen',
    tema: 'Maniobras',
    req: /(motocicleta|moto|motorista).*arcen|arcen.*(motocicleta|moto|motorista)/,
    plus: [/atasco|congestion|retencion/, /30/],
    titulo: 'Motos por el arcén (2026)',
    texto:
      'En atascos, las motos pueden ir por el arcén derecho a 30 km/h como máximo, solo si el tramo está señalizado.',
    nueva: true,
  },
  {
    id: 'motoequip',
    tema: 'Seguridad vial',
    req: /(motocicleta|ciclomotor|motorista|moto).*(guante|calzado)|(guante|calzado).*(motocicleta|ciclomotor|motorista|moto)/,
    plus: [/interurbana/],
    titulo: 'Equipamiento moto (2026)',
    texto: 'Guantes obligatorios en vías interurbanas y calzado cerrado en todas las vías.',
    nueva: true,
  },
  {
    id: 'nieve',
    tema: 'Seguridad vial',
    req: /nieve|quitanieves|nevad/,
    plus: [/adelant/, /carril izquierdo/, /autopista|autovia/],
    titulo: 'Nieve (2026)',
    texto:
      'Si la nieve dificulta circular, prohibido adelantar en autopistas y autovías. Deja libre el carril izquierdo para emergencias y quitanieves.',
    nueva: true,
  },
  {
    id: 'balizas',
    tema: 'Señales',
    req: /paso a nivel|puente movil|muelle/,
    plus: [/franja|baliza|aproximacion|proximidad/, /distancia|metros/],
    titulo: 'Balizas de paso a nivel',
    texto:
      '3 franjas rojas = 200 m, 2 franjas = 150 m, 1 franja = 100 m. Truco: empieza en 200 y baja de 50 en 50.',
  },
  {
    id: 'peatplat',
    tema: 'Prioridad',
    req: /plataforma unica/,
    plus: [/peaton/, /prioridad|preferencia/],
    titulo: 'Plataforma única (2026)',
    texto: 'En calles de plataforma única el peatón tiene prioridad (y el límite es 20 km/h).',
    nueva: true,
  },
  {
    id: 'semamb',
    tema: 'Señales',
    req: /ambar intermitente|amarillo intermitente|intermitente/,
    plus: [/peaton/, /semaforo/],
    titulo: 'Semáforo y peatones (2026)',
    texto:
      'En pasos con semáforo, el ámbar intermitente para coches ya no puede coincidir con el verde para peatones.',
    nueva: true,
  },
  {
    id: 'adelp',
    tema: 'Adelantamientos',
    req: /adelant/,
    plus: [/paso (para|de) peatones/, /curva/, /rasante/, /visibilidad/, /interseccion/],
    titulo: 'Dónde NO adelantar',
    texto:
      'Ni en pasos de peatones, ni en curvas o cambios de rasante sin visibilidad, ni (en general) en intersecciones.',
    wiki: 'adelantamiento vehículo',
  },
  {
    id: 'prder',
    tema: 'Prioridad',
    req: /prioridad|preferencia|interseccion|cruce/,
    plus: [/derecha/, /sin senalizar|no senalizad/],
    titulo: 'Prioridad sin señales',
    texto: 'Si no hay señales, pasa primero el que viene por tu derecha.',
  },
  {
    id: 'glor',
    tema: 'Prioridad',
    req: /glorieta|rotonda/,
    plus: [/prioridad|preferencia/, /carril/],
    titulo: 'Glorietas',
    texto: 'Tiene prioridad quien ya circula dentro de la glorieta.',
    wiki: 'glorieta tráfico',
  },
  {
    id: 'orden',
    tema: 'Señales',
    req: /agente|semaforo|prevalec|orden de prioridad|obedecer/,
    plus: [/senal/, /marca/],
    titulo: 'Qué obedecer primero',
    texto: 'Agentes > señalización circunstancial > semáforos > señales verticales > marcas viales.',
    wiki: 'señal de tráfico',
  },
  {
    id: 'movil',
    tema: 'Seguridad vial',
    req: /\b(el|un|su|del|al|con|telefono) movil\b|telefono|auricular|cascos conectados/,
    plus: [/punto/, /mano/],
    titulo: 'Móvil',
    texto:
      'Usar el móvil en la mano mientras conduces: 6 puntos y 200 €. Los auriculares conectados también están prohibidos.',
  },
  {
    id: 'cint',
    tema: 'Seguridad vial',
    req: /cinturon|casco/,
    plus: [/punto/, /obligatori/],
    titulo: 'Cinturón y casco',
    texto: 'No usar cinturón, casco o sistema de retención infantil: 4 puntos.',
    wiki: 'cinturón de seguridad',
  },
  {
    id: 'sri',
    tema: 'Seguridad vial',
    req: /nino|menor|silla|retencion infantil|135/,
    plus: [/asiento/, /trasero|delantero/],
    titulo: 'Niños',
    texto: 'Menores de 135 cm: sistema de retención infantil y, por norma general, en los asientos de atrás.',
    wiki: 'sistema de retención infantil',
  },
  {
    id: 'ptos',
    tema: 'Documentación',
    req: /\bpuntos?\b|permiso por puntos|carne por puntos/,
    plus: [/novel/, /saldo|inicial/],
    titulo: 'Carné por puntos',
    texto: 'Empiezas con 8 puntos; si no pierdes ninguno en 2 años, pasas a 12. Máximo 15.',
    wiki: 'permiso de conducción por puntos España',
  },
  {
    id: 'L',
    tema: 'Documentación',
    req: /novel|placa l|distintivo l|senal l/,
    plus: [/ano/],
    titulo: 'La L',
    texto: 'La L de novel es obligatoria durante el primer año de carné.',
  },
  {
    id: 'neum',
    tema: 'Mecánica',
    req: /neumatico|dibujo|banda de rodadura|rueda/,
    plus: [/profundidad|milimetro|mm/],
    titulo: 'Neumáticos',
    texto: 'Profundidad mínima del dibujo: 1,6 mm.',
    wiki: 'neumático',
  },
  {
    id: 'v16',
    tema: 'Seguridad vial',
    req: /triangulo|v ?16|baliza|averia|senalizar el vehiculo/,
    plus: [/emergencia/, /inmoviliz/],
    titulo: 'Baliza V-16',
    texto: 'Desde el 1 de enero de 2026 la baliza V-16 conectada sustituye a los triángulos.',
  },
  {
    id: 'pas',
    tema: 'Primeros auxilios',
    req: /accidente|herido|auxilio|socorr|victima/,
    plus: [/casco/, /mover/, /112/],
    titulo: 'Accidente: P.A.S.',
    texto: 'Proteger, Avisar (112) y Socorrer. No muevas al herido ni le quites el casco a un motorista.',
    wiki: 'primeros auxilios',
  },
  {
    id: 'luz',
    tema: 'Alumbrado',
    req: /antiniebla|niebla|alumbrado|\bluz\b|luces|tunel|cruce y carretera|largo alcance/,
    plus: [/trasera|delantera/, /lluvia|nieve/],
    titulo: 'Luces',
    texto:
      'Antiniebla trasera solo con niebla densa, lluvia o nieve muy intensas. En túneles, siempre como mínimo luz de cruce.',
  },
  {
    id: 'itv',
    tema: 'Documentación',
    req: /\bitv\b|inspeccion tecnica/,
    plus: [/turismo/, /ano/],
    titulo: 'ITV',
    texto: 'Turismo particular: primera ITV a los 4 años, luego cada 2 hasta los 10 y después cada año.',
    wiki: 'inspección técnica de vehículos',
  },
  {
    id: 'dist',
    tema: 'Seguridad vial',
    req: /distancia de seguridad|separacion con el vehiculo/,
    plus: [/lluvia/, /frenad/],
    titulo: 'Distancia de seguridad (truco)',
    texto: 'Deja al menos 2 segundos con el de delante, y el doble con lluvia.',
  },
  {
    id: 'atras',
    tema: 'Maniobras',
    req: /marcha atras/,
    plus: [/metro/, /interseccion|cruce/],
    titulo: 'Marcha atrás',
    texto: 'Máximo 15 metros y sin invadir un cruce. Prohibida en autopistas y autovías.',
  },
  {
    id: 'parar',
    tema: 'Estacionamiento',
    req: /estacion|aparcar|\bparar\b|parada|doble fila/,
    plus: [/minuto/, /conductor/],
    titulo: 'Parar o estacionar',
    texto: 'Parar: hasta 2 minutos y sin que el conductor se baje. Si dura más o te bajas, es estacionar.',
  },
];
// Modo sin IA: busca en las reglas escritas a mano las que encajan con el texto de la pregunta
// (por palabras clave) para dar al menos una explicación básica.
function buscarReglas(texto) {
  const t = norm(texto);
  return REGLAS.map(r => ({ r, s: r.req.test(t) ? 1 + r.plus.filter(p => p.test(t)).length : 0 }))
    .filter(x => x.s)
    .sort((a, b) => b.s - a.s)
    .slice(0, 2)
    .map(x => x.r);
}

let tessWorker,
  tessProgreso = null;
const cargarScript = src =>
  new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('sin conexión para cargar el lector de texto'));
    document.head.appendChild(s);
  });
// OCR con Tesseract.js en español. Se carga desde CDN solo la primera vez que hace falta,
// porque pesa varios megas.
async function leerTexto(blob, progreso) {
  return (await ocrDatos(blob, progreso)).text || '';
}
let ocrPausaHasta = 0,
  tessCreando = null;
async function ocrDatos(blob, progreso, ms = 30000) {
  if (Date.now() < ocrPausaHasta) throw new Error('lector de texto en pausa');
  try {
    return await conTiempo(
      (async () => {
        if (!window.Tesseract)
          await cargarScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
        tessProgreso = progreso;
        if (!tessWorker) {
          tessCreando =
            tessCreando ||
            Tesseract.createWorker('spa', 1, {
              logger: m => m.status === 'recognizing text' && tessProgreso?.(Math.round(m.progress * 100)),
            });
          tessWorker = await tessCreando;
        }
        const { data } = await tessWorker.recognize(blob);
        return data;
      })(),
      ms,
      'El lector de texto tardaba demasiado'
    );
  } catch (e) {
    ocrPausaHasta = Date.now() + 10 * 60000; // no volver a esperarlo en 10 minutos
    if (e.tiempo) {
      tessCreando = null;
      try {
        tessWorker?.terminate();
      } catch {}
      tessWorker = null;
    }
    throw e;
  }
}
// Separa enunciado y opciones a partir del texto del OCR: las opciones suelen empezar por
// "A)", "a.", "B -"... o venir en líneas sueltas al final.
function separarPregunta(texto) {
  const lineas = texto
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 1);
  const opciones = [],
    pre = [];
  for (const l of lineas) {
    const m = l.match(/^([A-Da-d])\s*[).\-:]\s*(.+)/);
    if (m) opciones.push({ letra: m[1].toUpperCase(), texto: m[2] });
    else if (opciones.length) opciones[opciones.length - 1].texto += ' ' + l;
    else pre.push(l);
  }
  let pregunta = pre.join(' ').replace(/\s+/g, ' ');
  const i = pregunta.lastIndexOf('¿');
  if (i > 0) pregunta = pregunta.slice(i);
  return {
    pregunta: pregunta.slice(0, 500) || '(No he podido leer bien la pregunta)',
    opciones: opciones.length >= 2 ? opciones.slice(0, 4) : [],
  };
}
const VACIAS = new Set(
  'para como cual cuales donde cuando esta este estos estas puede pueden debe deben tiene tienen sobre entre desde hasta porque siempre nunca solo vehiculo conductor correcta respuesta pregunta'.split(
    ' '
  )
);
const palabrasClave = t =>
  norm(t)
    .split(' ')
    .filter(w => w.length > 4 && !VACIAS.has(w))
    .slice(0, 5)
    .join(' ');
async function buscarWiki(q) {
  if (!q) return null;
  const s = await (
    await fetchT(
      `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`,
      {},
      6000
    )
  ).json();
  const t = s.query?.search?.[0]?.title;
  if (!t) return null;
  const r = await (
    await fetchT(
      `https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}`,
      {},
      6000
    )
  ).json();
  if (!r.extract) return null;
  return {
    titulo: r.title,
    texto: r.extract.slice(0, 600),
    url: r.content_urls?.mobile?.page || `https://es.wikipedia.org/wiki/${encodeURIComponent(t)}`,
  };
}

async function modoBasico(it, fila) {
  it.estado = 'pendiente';
  render();
  fila?.estado(
    cuotaAgotada()
      ? 'Gemini sin cuota: leyendo el texto de la imagen…'
      : 'Guardando sin IA: leyendo el texto de la imagen…'
  );
  try {
    const texto = it.ocr || (await leerTexto(it.img, p => fila?.estado(`Leyendo el texto… ${p}%`)));
    const { pregunta, opciones } = separarPregunta(texto);
    if (!it.forzar && pregunta.length > 20) {
      const dup = items.find(
        o =>
          o.id !== it.id &&
          ['ok', 'basico'].includes(o.estado) &&
          jaccard(textoPregunta(o), textoPregunta({ pregunta, opciones })) >= 0.85
      );
      if (dup) {
        await dbDel(it.id);
        items = items.filter(o => o !== it);
        render();
        avisoRepetido(fila, dup);
        return;
      }
    }
    fila?.estado('Buscando información en internet…');
    const reglas = buscarReglas(texto);
    const wiki =
      it.wiki !== undefined
        ? it.wiki
        : await buscarWiki(reglas.find(r => r.wiki)?.wiki || palabrasClave(pregunta)).catch(() => null);
    Object.assign(it, {
      estado: 'basico',
      pregunta,
      opciones,
      correcta: '',
      marcada: '',
      explicacion: '',
      nota: '',
      ocr: texto,
      reglas: reglas.map(r => r.id),
      wiki,
      tema: reglas[0]?.tema || 'Otros',
      error: null,
    });
    try {
      it.figura = await figuraLocal(it);
    } catch {}
    await dbPut(it);
    fila?.ok('✓ Añadido sin IA (se completará cuando vuelva Gemini)');
    avisar('🌐 Fallo guardado sin IA', `Gemini vuelve a las ${horaReset()}. ${it.pregunta}`, it.id);
  } catch (e) {
    Object.assign(it, {
      estado: 'error',
      error: `Gemini sin cuota hasta las ${horaReset()} y no pude leer la imagen (${e.message})`,
    });
    await dbPut(it);
    fila?.err('Sin cuota y sin poder leer la imagen');
  }
  render();
}

// ============================================================================
// Render
// ============================================================================
function card(it) {
  const fecha = new Date(it.created).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const p = it.prac;
  const vBadge = (it.veces || 1) > 1 ? `<span class="pill bad">🔁 Fallada ${it.veces} veces</span>` : '';
  const pBadge = p
    ? p.racha >= 3
      ? `<span class="pill gold">⭐ Dominada</span>`
      : `<span class="pill">✍️ ${p.aciertos || 0}/${(p.aciertos || 0) + (p.fallos || 0)}</span>`
    : '';
  let cuerpo,
    src = '';
  if (it.estado === 'pendiente') cuerpo = `<div class="pending"><div class="spin"></div>Analizando…</div>`;
  else if (it.estado === 'error')
    cuerpo = `<div class="errbox">⚠️ ${esc(it.error)} <button class="mini" data-act="retry">Reintentar</button></div>`;
  else if (it.estado === 'basico') {
    src = `<span class="pill warn">🌐 Sin IA</span>`;
    const reglas = (it.reglas || []).map(id => REGLAS.find(r => r.id === id)).filter(Boolean);
    const opts = (it.opciones || [])
      .map(o => `<li><span class="l">${esc(o.letra)}</span><span class="t">${esc(o.texto)}</span></li>`)
      .join('');
    const q = encodeURIComponent((it.pregunta || '').slice(0, 220));
    cuerpo = `
      <h3 class="q">${esc(it.pregunta)}</h3>
      ${opts ? `<ul class="opts">${opts}</ul>` : ''}
      <div class="basic"><span>Gemini no tenía cuota. Mira la correcta en tu captura o búscala.</span><button class="mini" data-act="ia">✨ Completar con IA</button></div>
      <div class="links">
        <a href="https://www.google.com/search?q=${q}+test+DGT" target="_blank" rel="noopener">🔎 Buscar respuesta</a>
        <a href="https://www.google.com/search?q=${q}+site%3Adgt.es" target="_blank" rel="noopener">📘 Ver en la DGT</a>
      </div>
      ${reglas.map((r, i) => `<div class="note ${i ? 'alt' : ''}"><h4>📌 ${esc(r.titulo)}</h4><p>${esc(r.texto)}</p></div>`).join('')}
      ${it.wiki ? `<div class="expl wiki"><h4>📚 Wikipedia · ${esc(it.wiki.titulo)}</h4><p>${esc(it.wiki.texto)}</p><a href="${esc(it.wiki.url)}" target="_blank" rel="noopener">Leer más →</a></div>` : ''}`;
  } else {
    const opts = (it.opciones || [])
      .map(o => {
        const ok = o.letra === it.correcta,
          bad = !ok && o.letra === it.marcada,
          aeol = it.discrepancia && o.letra === it.correctaCaptura;
        return `<li class="${ok ? 'ok' : bad ? 'bad' : ''}"><span class="l">${esc(o.letra)}</span><span class="t">${esc(o.texto)}${aeol ? ' <span class="aeol">AEOL</span>' : ''}</span><span class="s">${ok ? '✓' : bad ? '✗' : ''}</span></li>`;
      })
      .join('');
    const F = {
      combinada: '🤝 IA + internet',
      referencia: '🌐 Internet',
      ia: '🤖 IA',
      chatgpt: '🔍 2ª opinión',
      revision: '🔍 2ª opinión',
    }[it.fuente || 'ia'];
    src = `<span class="pill" title="${it.comprobada ? 'Contrastada con reglas DGT / Wikipedia' : ''}">${F}</span>`;
    cuerpo = `
      <h3 class="q">${esc(it.pregunta)}</h3>
      ${it.tipo_error ? `<div class="tipo">⚠️ ${esc(it.tipo_error)}</div>` : ''}
      ${it.discrepancia ? `<div class="aviso"><b>⚖️ AEOL marca la ${esc(it.correctaCaptura)}, pero con la normativa actual es la ${esc(it.correcta)}</b>${it.motivoDiscrepancia ? `<span>${esc(it.motivoDiscrepancia)}</span>` : ''}</div>` : ''}
      ${avisosCorreccion(it)}
      ${opts ? `<ul class="opts">${opts}</ul>` : `<div class="answer-only">✓ ${esc(it.correctaTexto)}</div>`}
      <div class="expl"><h4>💡 Por qué es así</h4><p>${esc(sinTags(it.explicacion))}</p>${it.verificacion ? `<p class="ver">✔ ${esc(it.verificacion)}</p>` : ''}</div>
      ${it.nota ? `<div class="note"><h4>📌 Para acordarme</h4><p>${esc(sinTags(it.nota))}</p></div>` : ''}
      ${it.wiki && it.fuente !== 'ia' && it.fuente !== 'chatgpt' && it.fuente !== 'revision' ? `<a class="srclink" href="${esc(it.wiki.url)}" target="_blank" rel="noopener">📚 Fuente: Wikipedia · ${esc(it.wiki.titulo)}</a>` : ''}
      <p class="iawarn">⚠️ <b>Ojo:</b> esta respuesta la ha generado una IA y <b>no es 100% segura</b>; puede cometer errores. Si dudas, compruébala en AEOL, en la DGT o con tu profesor.</p>
      ${revisionGPTHTML(it)}
      ${chatHTML(it)}`;
  }
  return `<article class="card" id="c-${it.id}" data-id="${it.id}">
    ${
      it.imgRota || !it.img
        ? `<div class="noimg"><div class="ni-ico">🖼️</div><b>No se puede mostrar la captura</b><small>Intenta recuperarla o vuelve a subirla.<span class="pc-only"> También puedes pegarla aquí con Ctrl/⌘ + V.</span></small>
        <div class="row"><button class="btn" data-act="imgretry">↻ Reintentar</button><button class="btn primary" data-act="imgsubir">📷 Subir de nuevo</button></div></div>`
        : `<button class="shot" data-act="zoom"><img src="${imgURL(it)}" alt="" onerror="imgFallo('${it.id}')"></button>`
    }
    <div class="cbody">
      <div class="meta"><div class="pills"><span class="tag">${esc(it.tema || (it.estado === 'ok' ? 'Otros' : 'Nuevo'))}</span>${src}${vBadge}${pBadge}</div><span class="date">${fecha}</span></div>
      ${cuerpo}
    </div>
    <div class="cfoot">
      <button data-act="regen">↻ Regenerar</button>
      <button data-act="gpt" title="Que otra IA gratuita revise la respuesta y te dé una correcta">🔍 Segunda opinión</button>
      <button data-act="malexp" title="La explicación o el truco están mal">👎 Explicación mal</button>
      <button data-act="corr">✏️ Corregir</button>
      <button class="del" data-act="del">🗑 Borrar</button>
    </div>
  </article>`;
}

function miniCard(it) {
  const fecha = new Date(it.created).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  let linea;
  if (it.estado === 'pendiente') linea = `<p class="mc-a wait">⏳ Analizando…</p>`;
  else if (it.estado === 'error') linea = `<p class="mc-a err">⚠️ ${esc(it.error)}</p>`;
  else if (it.estado === 'basico') linea = `<p class="mc-a warn">🌐 Guardado sin IA · toca para ver</p>`;
  else {
    const c = (it.opciones || []).find(o => o.letra === it.correcta);
    linea = `<p class="mc-a">✓ ${esc(c ? c.texto : it.correctaTexto)}</p>`;
  }
  const ico = it.estado === 'ok' ? { combinada: '🤝', referencia: '🌐', ia: '🤖' }[it.fuente || 'ia'] : '';
  const dom =
    (it.discrepancia ? '⚖️' : '') +
    (it.prac?.racha >= 3 ? '⭐' : '') +
    ((it.veces || 1) > 1 ? `<b class="vx">🔁×${it.veces}</b>` : '');
  return `<div class="mcard" role="button" tabindex="0" data-open="${it.id}">
    ${it.imgRota || !it.img ? `<div class="thumb nothumb">🖼️<small>Sin imagen</small></div>` : `<img class="thumb" src="${imgURL(it)}" alt="" loading="lazy" onerror="imgFallo('${it.id}')">`}
    <div class="mc-b">
      <div class="mc-top"><span class="tag">${esc(it.tema || 'Nuevo')}</span><span class="ico">${ico}${dom}</span><span class="d">${fecha}</span></div>
      <p class="mc-q">${esc(it.pregunta || 'Nueva captura')}</p>
      ${linea}
    </div>
    <span class="chev">›</span>
  </div>`;
}

let listaActual = [],
  abiertoId = null;
function abrir(id) {
  abiertoId = id;
  pintarDetalle(true);
  $('#detalle').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function cerrarDetalle() {
  abiertoId = null;
  $('#detalle').classList.remove('open');
  document.body.style.overflow = '';
}
function pintarDetalle(arriba) {
  const it = items.find(i => i.id === abiertoId);
  if (!it) return cerrarDetalle();
  const idx = listaActual.indexOf(it.id),
    body = $('#dbody'),
    y = body.scrollTop;
  $('#dpos').textContent = idx >= 0 ? `${idx + 1} de ${listaActual.length}` : '';
  $('#dprev').disabled = idx <= 0;
  $('#dnext').disabled = idx < 0 || idx >= listaActual.length - 1;
  body.innerHTML = card(it);
  body.scrollTop = arriba ? 0 : y;
}
function mover(d) {
  const n = listaActual[listaActual.indexOf(abiertoId) + d];
  if (n) {
    abiertoId = n;
    pintarDetalle(true);
  }
}

// ---- Recargar los que no terminaron bien ----
const sinImagen = i => i.imgRota || !i.img;
function porArreglar() {
  return items.filter(
    i =>
      i.estado === 'error' ||
      i.estado === 'basico' ||
      (i.estado === 'ok' && (i.explicacionPendiente || i.incoherente))
  );
}
let recarga = null; // { hechos, total, cancelar }
function pintarBannerArreglar() {
  const el = $('#bannerArreglar');
  if (!el) return;
  const l = porArreglar(),
    rotas = items.filter(sinImagen).length;
  if (recarga) {
    el.innerHTML = `<div class="banner arreglar"><span><div class="spin" style="display:inline-block;vertical-align:-4px;margin-right:6px"></div>Recargando ${Math.min(recarga.hechos + 1, recarga.total)} de ${recarga.total}…</span>
      <div class="pbar" style="margin:0"><div style="width:${(recarga.hechos / recarga.total) * 100}%"></div></div>
      <button class="btn" data-arr="parar">Parar</button></div>`;
    return;
  }
  if (!l.length && !rotas) {
    el.innerHTML = '';
    return;
  }
  const n = k => l.filter(i => !sinImagen(i) && k(i)).length; // los que no tienen imagen van aparte
  const partes = [
    [n(i => i.estado === 'error'), 'con error'],
    [n(i => i.estado === 'basico'), 'sin IA'],
    [n(i => i.estado === 'ok' && i.explicacionPendiente), 'con explicación pendiente'],
    [n(i => i.estado === 'ok' && i.incoherente && !i.explicacionPendiente), 'que no cuadra|que no cuadran'],
    [rotas, 'sin imagen'],
  ]
    .filter(([c]) => c)
    .map(([c, t]) => `${c} ${t.includes('|') ? t.split('|')[c > 1 ? 1 : 0] : t}`);
  const reintentables = l.filter(i => !sinImagen(i)).length;
  el.innerHTML = `<div class="banner arreglar"><span>⚠️ Tienes fallos sin terminar: ${partes.join(' · ')}.</span>
    <div class="row">${reintentables ? `<button class="btn primary" data-arr="todo">🔄 Recargar ${reintentables}</button>` : ''}<button class="btn" data-arr="ver">Ver cuáles</button></div>
    ${rotas ? '<small style="color:var(--muted);font-size:12px">Los que no tienen imagen hay que subirlos de nuevo (📷 en cada uno).</small>' : ''}</div>`;
}
async function recargarTodos() {
  if (recarga) return;
  if (!getKey()) return abrirAjustes();
  const lista = porArreglar().filter(i => !sinImagen(i));
  if (!lista.length) return toast('No hay nada que recargar');
  const sinIA = !hayIA();
  recarga = { hechos: 0, total: lista.length, cancelar: false };
  render();
  let esperan = 0;
  for (const it of lista) {
    if (recarga.cancelar) break;
    // sin cuota, los errores se guardan sin IA; lo demás espera a que vuelva Gemini
    if (cuotaAgotada() && it.estado !== 'error') {
      esperan++;
      recarga.hechos++;
      continue;
    }
    it.forzar = true;
    await analizar(it);
    recarga.hechos++;
    render();
  }
  const quedan = porArreglar().filter(i => !sinImagen(i)).length,
    arreglados = lista.length - quedan;
  const cancelado = recarga.cancelar;
  recarga = null;
  render();
  toast(
    cancelado
      ? `Parado. ${arreglados} arreglado${arreglados !== 1 ? 's' : ''}.`
      : quedan
        ? `🔄 ${arreglados} arreglado${arreglados !== 1 ? 's' : ''}. Quedan ${quedan}${esperan || sinIA || cuotaAgotada() ? `: se completarán cuando vuelva la cuota (${horaReset()})` : ''}.`
        : `✅ ${arreglados} arreglado${arreglados !== 1 ? 's' : ''}. ¡Todo al día!`,
    4500
  );
  avisar('🔄 Recarga terminada', quedan ? `Quedan ${quedan} por terminar` : 'Todos tus fallos están al día');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-arr]');
  if (!b) return;
  const a = b.dataset.arr;
  if (a === 'todo') {
    if ($('#dlg').open) $('#dlg').close();
    recargarTodos();
  }
  if (a === 'parar' && recarga) {
    recarga.cancelar = true;
    b.disabled = true;
    b.textContent = 'Parando…';
  }
  if (a === 'ver') {
    filtro = '__arreglar';
    busqueda = '';
    $('#q').value = '';
    render();
    $('#grid').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});

function pintarBannerCopia() {
  const el = $('#bannerCopia');
  if (!el) return;
  const ult = +ls.get('ultimaCopia', 0),
    snooze = +ls.get('copiaSnooze', 0);
  const antiguo = items.length ? Math.min(...items.map(i => i.created)) : Date.now();
  const desde = ult || antiguo,
    dias = Math.floor((Date.now() - desde) / 864e5);
  const mostrar = ajustes.recordarCopia && items.length >= 5 && dias >= 7 && Date.now() > snooze;
  el.innerHTML = mostrar
    ? `<div class="banner"><span>💾 ${ult ? `Hace ${dias} días que no haces copia de seguridad.` : 'Aún no has hecho ninguna copia de seguridad.'} Si se borran los datos del navegador, perderías tus ${items.length} fallos.</span>
    <div class="row"><button class="btn primary" data-copia="hacer">Hacer copia</button><button class="btn" data-copia="luego">Luego</button></div></div>`
    : '';
}
function pintarBannerIA() {
  const el = $('#bannerIA');
  if (!el) return;
  el.innerHTML = `<div class="iawarn fijo">🤖 <b>Las respuestas de la IA no son 100% seguras</b> y pueden tener errores (en la respuesta, la explicación o el truco). Ante la duda, mandan AEOL, la DGT o tu profesor de autoescuela.</div>`;
}
function render() {
  pintarHoy();
  pintarBannerIA();
  pintarBannerCopia();
  pintarBannerArreglar();
  pintarCuota();
  actualizarTitulo();
  const total = items.length,
    ok = items.filter(i => i.estado === 'ok').length;
  $('#stats').textContent = total
    ? `${total} fallo${total > 1 ? 's' : ''} guardado${total > 1 ? 's' : ''}`
    : 'Test de autoescuela';
  const cnt = {};
  items.forEach(i => {
    const t = i.tema || 'Otros';
    cnt[t] = (cnt[t] || 0) + 1;
  });
  const rotas = items.filter(i => i.imgRota || !i.img).length;
  const temas = ['Todos', ...TEMAS.filter(t => cnt[t])];
  const nArr = porArreglar().length + items.filter(i => sinImagen(i) && !porArreglar().includes(i)).length;
  if (!temas.includes(filtro) && !(filtro === '__sinimg' && rotas) && !(filtro === '__arreglar' && nArr))
    filtro = 'Todos';
  const chip = t =>
    `<button class="chip ${t === filtro ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}<b>${t === 'Todos' ? total : cnt[t]}</b></button>`;
  $('#chips').innerHTML =
    chip('Todos') +
    (nArr
      ? `<button class="chip warnchip ${filtro === '__arreglar' ? 'on' : ''}" data-t="__arreglar">⚠️ Sin terminar<b>${nArr}</b></button>`
      : '') +
    (rotas
      ? `<button class="chip warnchip ${filtro === '__sinimg' ? 'on' : ''}" data-t="__sinimg">🖼️ Sin imagen<b>${rotas}</b></button>`
      : '') +
    temas.slice(1).map(chip).join('');

  const q = norm(busqueda);
  const lista = items.filter(
    i =>
      (filtro === 'Todos' ||
        (filtro === '__arreglar'
          ? porArreglar().includes(i) || sinImagen(i)
          : filtro === '__sinimg'
            ? i.imgRota || !i.img
            : (i.tema || 'Otros') === filtro)) &&
      (!q || norm([i.pregunta, i.explicacion, i.nota, i.tipo_error, textoPregunta(i)].join(' ')).includes(q))
  );
  listaActual = lista.map(i => i.id);
  $('#grid').innerHTML = lista.length
    ? lista.map(miniCard).join('')
    : total
      ? `<div class="empty"><div class="big">🔍</div><h3>Nada por aquí</h3>Prueba con otra búsqueda o tema.</div>`
      : `<div class="empty"><div class="big">🚦</div><h3>Aún no hay fallos</h3>Sube capturas de las preguntas que fallas en los test<br>y aquí tendrás su explicación y un truco para recordarlas.<br><br><button class="btn" onclick="abrirPasar()">⇄ ¿Vienes de otro dispositivo? Importa tus fallos</button></div>`;
  $('#grid').style.display = lista.length ? '' : 'block';
  if (abiertoId) pintarDetalle();
  const v = document.body.dataset.v;
  if (v === 'errores' && !analizando) renderErrores();
  if (v === 'practicar' && !prac) renderPracticar();
}

function irA(id) {
  irVista('fallos');
  filtro = 'Todos';
  busqueda = '';
  $('#q').value = '';
  render();
  abrir(id);
}

// ============================================================================
// Eventos
// ============================================================================
$('#file').addEventListener('click', () => pedirPermisoAvisos(true));
$('#file').addEventListener('change', e => {
  const f = [...e.target.files];
  e.target.value = '';
  if (f.length) subir(f);
});
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev =>
  drop.addEventListener(ev, e => {
    e.preventDefault();
    drop.classList.add('drag');
  })
);
['dragleave', 'drop'].forEach(ev =>
  drop.addEventListener(ev, e => {
    e.preventDefault();
    drop.classList.remove('drag');
  })
);
drop.addEventListener('drop', e => {
  const f = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/'));
  if (f.length) subir(f);
});
// ---- Pegar desde el portapapeles (PC) ----
function imagenesDe(dt) {
  const fs = [...(dt?.files || [])].filter(f => f.type.startsWith('image/'));
  if (fs.length) return fs;
  return [...(dt?.items || [])]
    .filter(i => i.kind === 'file' && i.type.startsWith('image/'))
    .map(i => i.getAsFile())
    .filter(Boolean);
}
let nPegada = 0;
const nombrarPegada = f =>
  new File(
    [f],
    `Captura pegada ${++nPegada} · ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`,
    { type: f.type || 'image/png' }
  );
async function recibirPegadas(fs) {
  if (!fs.length) return;
  // Si tienes abierta una pregunta sin imagen, la pegada la sustituye
  const abierta = abiertoId && items.find(i => i.id === abiertoId);
  if (abierta && (abierta.imgRota || !abierta.img)) {
    await reemplazarImagen(abierta, fs[0]);
    return;
  }
  if (abiertoId) cerrarDetalle();
  if (document.body.dataset.v !== 'fallos') irVista('fallos');
  const d = $('#drop');
  d.classList.add('pegado');
  setTimeout(() => d.classList.remove('pegado'), 900);
  toast(`📋 ${fs.length > 1 ? fs.length + ' imágenes pegadas' : 'Imagen pegada'}`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  subir(fs.map(nombrarPegada));
}
document.addEventListener('paste', e => {
  if ($('#dlg').open) return;
  const fs = imagenesDe(e.clipboardData);
  if (!fs.length) return; // texto normal: se pega donde estés escribiendo
  e.preventDefault();
  if (document.body.dataset.v === 'imagenes') return subirImps(fs);
  recibirPegadas(fs);
});
$('#btnPegar').addEventListener('click', async e => {
  e.preventDefault();
  e.stopPropagation(); // que no abra el selector de archivos
  const atajo = $('#kbdPegar').textContent + ' + V';
  if (!navigator.clipboard?.read) return toast(`Pulsa ${atajo} para pegar la captura`, 3000);
  try {
    const fs = [];
    for (const item of await navigator.clipboard.read()) {
      const tipo = item.types.find(t => t.startsWith('image/'));
      if (tipo) {
        const b = await item.getType(tipo);
        fs.push(new File([b], 'pegada', { type: tipo }));
      }
    }
    if (!fs.length) return toast('No hay ninguna imagen copiada. Haz una captura y vuelve a probar', 3200);
    recibirPegadas(fs);
  } catch {
    toast(`El navegador no deja leer el portapapeles. Pulsa ${atajo}`, 3200);
  }
});
if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) $('#kbdPegar').textContent = '⌘';

$('#q').addEventListener('input', e => {
  busqueda = e.target.value;
  render();
});
$('#chips').addEventListener('click', e => {
  const c = e.target.closest('.chip');
  if (c) {
    filtro = c.dataset.t;
    render();
  }
});

$('#grid').addEventListener('click', e => {
  const m = e.target.closest('[data-open]');
  if (m) abrir(m.dataset.open);
});
$('#errores').addEventListener('click', e => {
  const m = e.target.closest('.trrow[data-open]');
  if (m) abrir(m.dataset.open);
});
$('#grid').addEventListener('keydown', e => {
  const m = e.target.closest('[data-open]');
  if (m && e.key === 'Enter') abrir(m.dataset.open);
});
$('#dcerrar').addEventListener('click', cerrarDetalle);
$('#dprev').addEventListener('click', () => mover(-1));
$('#dnext').addEventListener('click', () => mover(1));
document.addEventListener('keydown', e => {
  if (!abiertoId || $('#lb').classList.contains('open') || $('#dlg').open) return;
  if (e.key === 'Escape') cerrarDetalle();
  if (e.key === 'ArrowLeft') mover(-1);
  if (e.key === 'ArrowRight') mover(1);
});
{
  // deslizar a los lados para cambiar de pregunta
  let x0 = 0,
    y0 = 0;
  $('#dbody').addEventListener(
    'touchstart',
    e => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true }
  );
  $('#dbody').addEventListener(
    'touchend',
    e => {
      const dx = e.changedTouches[0].clientX - x0,
        dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) mover(dx < 0 ? 1 : -1);
    },
    { passive: true }
  );
}
$('#dbody').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('.chat-in input')) return;
  e.preventDefault();
  e.target.closest('.chat').querySelector('[data-act=chatsend]').click();
});
$('#dbody').addEventListener('click', async e => {
  const zz = e.target.closest('#dbody [data-zoom]');
  if (zz) {
    $('#lb img').src = zz.dataset.zoom;
    $('#lb').classList.add('open');
    return;
  }
  const ch = e.target.closest('[data-chip]'),
    qz = e.target.closest('[data-qz]');
  if (ch || qz) {
    const it = items.find(i => i.id === e.target.closest('[data-chat]')?.dataset.chat);
    if (!it) return;
    if (ch) return chatEnviar(it, ch.dataset.chip);
    const [k, L] = qz.dataset.qz.split('|'),
      m = it.chat?.[+k];
    if (m?.quiz && !m.respondida) {
      m.respondida = L;
      await dbPut(it);
      pintarDetalle();
    }
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const cardEl = b.closest('.card'),
    it = items.find(i => i.id === cardEl.dataset.id);
  if (!it) return;
  const act = b.dataset.act;
  if (act === 'zoom') {
    $('#lb img').src = imgURL(it);
    $('#lb').classList.add('open');
  }
  if (act === 'imgretry') {
    reintentadas.add(it.id);
    b.textContent = 'Probando…';
    recuperarImagen(it);
  }
  if (act === 'imgsubir') pedirImagenNueva(it.id);
  if (act === 'corr') abrirCorreccion(it);
  if (act === 'gpt') return revisarConGPT(it);
  if (act === 'gptusar') return usarRevisionGPT(it);
  if (act === 'gptno') {
    it.revisionGPT.descartada = true;
    await dbPut(it);
    pintarDetalle();
    return toast('Te quedas con la respuesta actual');
  }
  if (act === 'malexp') {
    const t = prompt(
      '¿Qué está mal? (opcional, ayuda a que Gemini lo arregle)\nEj.: "la señal tiene 3 franjas, no 2"',
      ''
    );
    if (t === null) return;
    it.queja = { texto: t.trim().slice(0, 300), explicacion: it.explicacion || '', nota: it.nota || '' };
    if (!hayIA()) {
      await dbPut(it);
      return toast(
        getKey()
          ? `🪫 Sin cuota de Gemini hasta las ${horaReset()}. Pulsa otra vez cuando vuelva.`
          : 'Pon tu API key en ⚙️'
      );
    }
    it.forzar = true;
    toast('👎 Rehaciendo la explicación…');
    analizar(it);
  }
  if (act === 'chatsend') {
    const inp = cardEl.querySelector('.chat-in input'),
      t = inp.value.trim();
    if (t) {
      inp.value = '';
      chatEnviar(it, t);
    }
  }
  if (act === 'chatquiz') chatEnviar(it, '', true);
  if (act === 'chatimg') chatImagen(it, '');
  if (act === 'chatimgtxt') {
    const inp = cardEl.querySelector('.chat-in input'),
      t = inp.value.trim();
    inp.value = '';
    chatImagen(it, t);
  }
  if (act === 'chatborrar' && confirm('¿Borrar esta conversación?')) {
    it.chat = [];
    await dbPut(it);
    pintarDetalle();
  }
  if (act === 'retry' || act === 'regen' || act === 'ia') {
    it.forzar = true;
    ls.set('cuotaHasta', 0);
    analizar(it);
  }
  if (act === 'del' && confirm('¿Borrar este fallo?')) {
    const sig = listaActual[listaActual.indexOf(it.id) + 1] || listaActual[listaActual.indexOf(it.id) - 1];
    await dbDel(it.id);
    items = items.filter(i => i !== it);
    if (sig) abiertoId = sig;
    else cerrarDetalle();
    olvidarURL(it.id);
    render();
    toast('Fallo borrado');
  }
});
// ---- Visor de imágenes ampliadas: zoom y moverse por la imagen ----
// Funciona con el ratón (rueda para ampliar, arrastrar para moverse, doble clic) y con el dedo
// (pellizcar, arrastrar, doble toque). Se usan Pointer Events para que el mismo código sirva
// para ratón y para dedos; con dos dedos a la vez se calcula el pellizco.
const visor = (() => {
  const lb = $('#lb'),
    img = $('#lb img');
  const cerrarBtn = document.createElement('button');
  cerrarBtn.className = 'lb-cerrar';
  cerrarBtn.title = 'Cerrar (Esc)';
  cerrarBtn.textContent = '✕';
  const ayuda = document.createElement('div');
  ayuda.className = 'lb-ayuda';
  ayuda.textContent = matchMedia('(pointer: coarse)').matches
    ? 'Arrastra para mover la imagen · pellizca o toca dos veces para ampliar'
    : 'Arrastra para mover la imagen · rueda o doble clic para ampliar';
  lb.append(cerrarBtn, ayuda);

  const MAX = 6;
  let s = 1,
    tx = 0,
    ty = 0; // escala y desplazamiento actuales
  const dedos = new Map(); // pointerId -> {x, y}
  let pellizco = null, // {d, s, cx, cy, tx, ty} al empezar a pellizcar
    arrastre = null, // {x, y, tx, ty} al empezar a arrastrar
    movido = false,
    ultimoToque = 0,
    cierreTimer = null;

  // La imagen se puede mover desde el primer momento, también sin zoom. Para que no se pierda,
  // como mucho se deja salir un 40 % por cada lado (más lo que sobresalga si está ampliada).
  function limitar() {
    const r = lb.getBoundingClientRect(),
      w = img.offsetWidth * s,
      h = img.offsetHeight * s;
    const mx = Math.max(0, (w - r.width) / 2) + Math.min(w, r.width) * 0.4,
      my = Math.max(0, (h - r.height) / 2) + Math.min(h, r.height) * 0.4;
    tx = Math.min(mx, Math.max(-mx, tx));
    ty = Math.min(my, Math.max(-my, ty));
  }
  function pintar(anim) {
    if (s < 1.001) s = 1;
    limitar();
    img.classList.toggle('anim', !!anim);
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    lb.classList.toggle('zoom', s > 1 || Math.abs(tx) + Math.abs(ty) > 1);
  }
  function centrar(anim) {
    s = 1;
    tx = 0;
    ty = 0;
    pintar(anim);
  }
  // Ampliar manteniendo quieto el punto (px, py) de la pantalla: lo que tienes bajo el dedo o el
  // ratón se queda debajo. Si p = t + s·q (q es el punto en la imagen), con la nueva escala
  // t' = p − s'·(p − t)/s.
  function zoomEn(nueva, px, py, anim) {
    const r = lb.getBoundingClientRect(),
      cx = px - (r.left + r.width / 2),
      cy = py - (r.top + r.height / 2);
    nueva = Math.min(MAX, Math.max(1, nueva));
    tx = cx - (nueva * (cx - tx)) / s;
    ty = cy - (nueva * (cy - ty)) / s;
    s = nueva;
    pintar(anim);
  }
  function reset() {
    s = 1;
    tx = 0;
    ty = 0;
    dedos.clear();
    pellizco = arrastre = null;
    pintar();
  }
  function cerrar() {
    clearTimeout(cierreTimer);
    lb.classList.remove('open');
    reset();
  }

  // Cada vez que alguien abre el visor (hay varios sitios que lo hacen), empieza sin zoom
  // (solo al pasar de cerrado a abierto: el propio visor también cambia clases al ampliar)
  let estabaAbierto = false;
  new MutationObserver(() => {
    const abierto = lb.classList.contains('open');
    if (abierto && !estabaAbierto) reset();
    estabaAbierto = abierto;
  }).observe(lb, { attributes: true, attributeFilter: ['class'] });
  img.addEventListener('load', () => reset());
  img.draggable = false;

  lb.addEventListener('pointerdown', e => {
    if (e.target === cerrarBtn) return;
    lb.setPointerCapture?.(e.pointerId);
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    movido = false;
    if (dedos.size === 2) {
      const [a, b] = [...dedos.values()];
      pellizco = { d: Math.hypot(a.x - b.x, a.y - b.y), s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, tx, ty };
      arrastre = null;
    } else if (dedos.size === 1) {
      arrastre = { x: e.clientX, y: e.clientY, tx, ty };
    }
  });
  lb.addEventListener('pointermove', e => {
    if (!dedos.has(e.pointerId)) return;
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pellizco && dedos.size >= 2) {
      const [a, b] = [...dedos.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y),
        cx = (a.x + b.x) / 2,
        cy = (a.y + b.y) / 2;
      // primero se aplica el desplazamiento del centro del pellizco y luego el zoom alrededor de él
      s = pellizco.s;
      tx = pellizco.tx + (cx - pellizco.cx);
      ty = pellizco.ty + (cy - pellizco.cy);
      zoomEn(pellizco.s * (d / pellizco.d), cx, cy);
      movido = true;
    } else if (arrastre) {
      // arrastrar mueve la imagen siempre, esté ampliada o no
      const dx = e.clientX - arrastre.x,
        dy = e.clientY - arrastre.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) movido = true;
      if (!movido) return;
      tx = arrastre.tx + dx;
      ty = arrastre.ty + dy;
      pintar();
    }
  });
  function soltar(e) {
    if (!dedos.has(e.pointerId)) return;
    dedos.delete(e.pointerId);
    if (dedos.size === 1) {
      // de pellizco a un solo dedo: seguir arrastrando desde aquí sin saltos
      const [a] = [...dedos.values()];
      arrastre = { x: a.x, y: a.y, tx, ty };
      pellizco = null;
      return;
    }
    if (dedos.size) return;
    pellizco = arrastre = null;
    if (movido || e.type === 'pointercancel') return;
    // Toque o clic sin moverse: doble toque amplía (o vuelve a dejarla centrada y sin zoom).
    // Un toque en la imagen no hace nada, porque ahora sirve para agarrarla y moverla; un toque en
    // el fondo negro cierra el visor (se espera un poco por si es un doble toque).
    const ahora = Date.now();
    if (ahora - ultimoToque < 300) {
      clearTimeout(cierreTimer);
      ultimoToque = 0;
      if (s > 1 || Math.abs(tx) + Math.abs(ty) > 1) centrar(true);
      else zoomEn(2.5, e.clientX, e.clientY, true);
      return;
    }
    ultimoToque = ahora;
    // (con setPointerCapture el target del pointerup es siempre el fondo: se mira dónde cayó el toque)
    const q = img.getBoundingClientRect(),
      enImg = e.clientX >= q.left && e.clientX <= q.right && e.clientY >= q.top && e.clientY <= q.bottom;
    if (!enImg) cierreTimer = setTimeout(cerrar, 300);
  }
  lb.addEventListener('pointerup', soltar);
  lb.addEventListener('pointercancel', soltar);
  lb.addEventListener(
    'wheel',
    e => {
      if (!lb.classList.contains('open')) return;
      e.preventDefault();
      zoomEn(s * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    },
    { passive: false }
  );
  // En el iPhone, evita que Safari amplíe toda la página en vez de la imagen
  lb.addEventListener('gesturestart', e => e.preventDefault());
  // pointerup además de click: en algunos móviles, tras un pellizco, el click tarda o no llega
  for (const ev of ['pointerup', 'click'])
    cerrarBtn.addEventListener(ev, e => {
      e.stopPropagation();
      cerrar();
    });
  document.addEventListener(
    'keydown',
    e => {
      if (!lb.classList.contains('open')) return;
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        cerrar();
      }
      if (e.key === '+' || e.key === '=') zoomEn(s * 1.5, innerWidth / 2, innerHeight / 2, true);
      if (e.key === '-') zoomEn(s / 1.5, innerWidth / 2, innerHeight / 2, true);
    },
    true
  );
  return { cerrar, reset };
})();

// ---- Mis errores ----
const CONSEJOS = {
  Señales:
    'Repasa las señales por familias (peligro = triángulo, prohibición = círculo rojo, obligación = círculo azul) y recuerda el orden: agente > semáforo > señal vertical > marca vial.',
  Velocidad:
    'Hazte una tabla con 3 columnas (ciudad / convencional / autopista) y repásala hasta que te salga de memoria.',
  Prioridad:
    'Antes de contestar, dibuja el cruce mentalmente y pregúntate: ¿hay señal? Si no, la derecha manda. En glorietas, manda quien está dentro.',
  Adelantamientos:
    'Memoriza la lista de sitios donde NO se adelanta y recuerda que nunca puedes pasar del límite de velocidad al adelantar.',
  Maniobras:
    'Fíjate en quién tiene que ceder: casi siempre quien hace la maniobra (cambiar de carril, incorporarse, marcha atrás).',
  Estacionamiento:
    'Diferencia bien parar (hasta 2 minutos, sin bajarte) de estacionar; muchas preguntas juegan con eso.',
  Alumbrado:
    'Asocia cada luz a una situación: cruce = normal de noche, largo alcance = vía sin iluminar sin deslumbrar, antiniebla = solo mal tiempo intenso.',
  'Alcohol y drogas':
    'Apréndete solo 4 cifras: 0,5 / 0,25 general y 0,3 / 0,15 noveles y profesionales (sangre / aire). Con drogas, tolerancia cero.',
  Documentación: 'Haz fichas: qué documento, cuándo caduca y qué pasa si no lo llevas.',
  'Seguridad vial':
    'Lee la pregunta dos veces: muchas trampas están en palabras como "siempre", "nunca" o "solo".',
  Mecánica: 'Relaciona cada pieza con el síntoma de que falla (testigos del cuadro, ruidos, desgaste).',
  'Primeros auxilios':
    'Recuerda P.A.S. (Proteger, Avisar, Socorrer) y que casi nunca se mueve al herido ni se le quita el casco.',
  Otros: 'Vuelve a hacer estas preguntas en ✍️ Practicar dentro de unos días.',
};
const fallosAnalizables = () => items.filter(i => i.estado === 'ok' || i.estado === 'basico');
let analizando = false,
  esquemaCargando = -1;

/* Historial de respuestas en Practicar (para ver cómo evolucionas) */
function historial() {
  try {
    return JSON.parse(ls.get('historial') || '[]');
  } catch {
    return [];
  }
}
function apuntarHistorial(ok, tema) {
  const h = historial();
  h.push({ t: Date.now(), ok: ok ? 1 : 0, tema: tema || 'Otros' });
  ls.set('historial', JSON.stringify(h.slice(-3000)));
}

/* Imágenes de Wikimedia Commons (gratis, sin IA) */
const IMG_TEMA = {
  Señales: 'Spain traffic signal',
  Velocidad: 'Spain traffic signal R-301',
  Prioridad: 'Spain traffic signal R-1',
  Adelantamientos: 'Spain traffic signal R-305',
  Maniobras: 'Spain road marking',
  Estacionamiento: 'Spain traffic signal R-308',
  Alumbrado: 'car headlight fog lamp',
  'Alcohol y drogas': 'breathalyzer police',
  Documentación: 'Spanish driving licence',
  'Seguridad vial': 'Spain traffic signal',
  Mecánica: 'tire tread depth',
  'Primeros auxilios': 'recovery position first aid',
  Otros: 'Spain road traffic',
};
const imgMem = new Map();
async function buscarImagenes(q, n = 3) {
  if (!q) return [];
  const k = q + '|' + n;
  if (imgMem.has(k)) return imgMem.get(k);
  let cache = {};
  try {
    cache = JSON.parse(ls.get('imgCache') || '{}');
  } catch {}
  if (cache[k] && Date.now() - cache[k].t < 30 * 864e5) {
    imgMem.set(k, cache[k].r);
    return cache[k].r;
  }
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=8' +
    '&prop=imageinfo&iiprop=url|mime&iiurlwidth=360&gsrsearch=' +
    encodeURIComponent(q);
  const j = await (await fetchT(url, {}, 8000)).json();
  const r = Object.values(j.query?.pages || {})
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .map(p => ({
      titulo: p.title.replace(/^File:|^Archivo:/, '').replace(/\.[a-z]+$/i, ''),
      info: p.imageinfo?.[0],
    }))
    .filter(x => x.info && /^image\/(svg\+xml|png|jpeg)$/.test(x.info.mime) && x.info.thumburl)
    .slice(0, n)
    .map(x => ({ titulo: x.titulo, thumb: x.info.thumburl, pagina: x.info.descriptionurl }));
  imgMem.set(k, r);
  cache[k] = { t: Date.now(), r };
  try {
    ls.set('imgCache', JSON.stringify(Object.fromEntries(Object.entries(cache).slice(-80))));
  } catch {}
  return r;
}
function cargarImagenes(root) {
  root.querySelectorAll('.imgs[data-q]').forEach(async box => {
    try {
      const r = await buscarImagenes(box.dataset.q, +box.dataset.n || 3);
      if (!r.length) return box.remove();
      box.innerHTML =
        r
          .map(
            x => `<figure><button class="imgb" data-zoom="${esc(x.thumb)}"><img src="${esc(x.thumb)}" alt="${esc(x.titulo)}" loading="lazy"></button>
        <figcaption><a href="${esc(x.pagina)}" target="_blank" rel="noopener">${esc(x.titulo.slice(0, 40))}</a></figcaption></figure>`
          )
          .join('') + `<p class="imgsrc">Imágenes de Wikimedia Commons</p>`;
    } catch {
      box.remove();
    }
  });
}

// ---- Esquemas dibujados por la IA (SVG mostrado como imagen, así no puede ejecutar nada) ----
// Antes de pintar un SVG que devuelve la IA se limpia: fuera <script>, atributos on* y
// <foreignObject>. Nunca hay que meter en el DOM HTML que venga de fuera sin revisarlo.
function svgSeguro(svg) {
  let s = String(svg || '').trim();
  const i = s.indexOf('<svg'),
    f = s.lastIndexOf('</svg>');
  if (i < 0 || f < 0) return '';
  s = s
    .slice(i, f + 6)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  if (!/xmlns=/.test(s.slice(0, 200))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s.length < 60000 ? s : '';
}
const svgURL = s => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
/* Imagen para recordar un punto del análisis: realista si la cuenta lo permite; si no, dibujo SVG */
let imgPatronCargando = -1,
  generandoTodas = false;
async function generarImagenPatron(idx, silencioso) {
  let an = null;
  try {
    an = JSON.parse(ls.get('analisis') || 'null');
  } catch {}
  const p = an?.patrones?.[idx];
  if (!p) return false;
  if (!getKey()) {
    toast('Pon tu API key en ⚙️');
    return false;
  }
  imgPatronCargando = idx;
  renderErrores();
  let ok = false;
  const tema = `Error del alumno: ${p.titulo}\nCómo solucionarlo: ${p.solucion}\nTruco: ${p.truco || ''}`;
  try {
    if (ajustes.imagenesReales && !imgIANo()) {
      try {
        const r = await imagenReal(
          `Crea una imagen didáctica, clara y fácil de recordar (estilo infografía de autoescuela) para que un alumno en España memorice esto:
${tema}
Señales con su forma y colores reales de España, escena sencilla (vista desde arriba si es una maniobra), colores vivos, sin personas reconocibles, muy poco texto y en español.`,
          640
        );
        p.foto = r.imagen;
        delete p.svg;
        ok = true;
      } catch (e) {
        if (e.sinPermiso) ls.set('imgIA_no', String(proximoReset()));
      }
    }
    if (!ok) {
      if (!hayIA()) throw Object.assign(new Error('sin cuota'), { cuota: 'dia' });
      const o = await geminiJSON(
        [
          {
            text: `Dibuja en SVG una ilustración sencilla y muy clara que ayude a un alumno de autoescuela en España a recordar esto:
${tema}
Requisitos: <svg viewBox="0 0 480 300"> con fondo blanco; formas simples (carreteras vistas desde arriba, coches como rectángulos redondeados, señales con su forma y colores reales españoles); como mucho 6 textos cortos en español (máx. 5 palabras), font-family="Arial", font-size entre 14 y 20, sin que se salgan ni se pisen; sin imágenes externas ni scripts.
Responde SOLO con JSON: {"svg":"<svg ...>...</svg>"}`,
          },
        ],
        0.4
      );
      const svg = svgSeguro(o.svg);
      if (!svg) throw new Error('El dibujo no ha salido bien, prueba otra vez');
      p.svg = svg;
      delete p.foto;
      ok = true;
    }
    try {
      ls.set('analisis', JSON.stringify(an));
    } catch {
      delete p.foto;
      toast('No queda sitio para guardar más imágenes');
    }
    if (!silencioso) toast(p.foto ? '🖼️ Imagen lista' : '✏️ Dibujo listo');
  } catch (e) {
    if (e.cuota) {
      if (!cuotaAgotada()) marcarSinCuota(e.cuota);
      if (!silencioso) toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}`);
    } else if (!silencioso) toast('No se pudo crear la imagen: ' + e.message, 3500);
    ok = false;
  }
  imgPatronCargando = -1;
  renderErrores();
  return ok;
}
async function generarTodasImagenes() {
  let an = null;
  try {
    an = JSON.parse(ls.get('analisis') || 'null');
  } catch {}
  const idxs = (an?.patrones || []).map((p, i) => (!p.foto && !p.svg ? i : -1)).filter(i => i >= 0);
  if (!idxs.length) return toast('Ya tienes imagen en todos los puntos');
  generandoTodas = true;
  let n = 0;
  for (const i of idxs) {
    if (await generarImagenPatron(i, true)) n++;
    else if (cuotaAgotada()) break;
  }
  generandoTodas = false;
  renderErrores();
  toast(`🖼️ ${n} ${n !== 1 ? 'imágenes creadas' : 'imagen creada'}`);
  avisar('🖼️ Imágenes para recordar listas', `${n} creadas en Mis errores`);
}

function renderErrores() {
  const lista = fallosAnalizables(),
    el = $('#errores');
  if (!lista.length) {
    el.innerHTML = `<div class="panel empty"><div class="big">📊</div><h3>Aún no hay datos</h3>Sube algunos fallos y aquí verás en qué te equivocas más y cómo solucionarlo.</div>`;
    return;
  }
  const pract = new Set(practicables().map(i => i.id));

  // --- rendimiento por tema
  const porTema = {};
  lista.forEach(i => {
    const t = i.tema || 'Otros',
      o = porTema[t] || (porTema[t] = { t, n: 0, a: 0, f: 0, dom: 0, ids: [] });
    o.n++;
    if (pract.has(i.id)) o.ids.push(i.id);
    if (i.prac) {
      o.a += i.prac.aciertos || 0;
      o.f += i.prac.fallos || 0;
      if (i.prac.racha >= 3) o.dom++;
    }
  });
  const filas = Object.values(porTema)
    .map(o => ({ ...o, pct: o.a + o.f ? Math.round((o.a / (o.a + o.f)) * 100) : null }))
    .sort((x, y) => (x.pct ?? 101) - (y.pct ?? 101) || y.n - x.n);
  const debil = filas.find(f => f.pct !== null && f.pct < 90) || filas.slice().sort((x, y) => y.n - x.n)[0];
  const colorPct = p =>
    p === null ? 'var(--line)' : p >= 80 ? 'var(--green)' : p >= 60 ? 'var(--yellow)' : 'var(--red)';

  // --- fallos típicos
  const tipos = {};
  lista.forEach(i => {
    if (i.tipo_error) {
      const k = i.tipo_error.replace(/\.$/, '');
      tipos[k] = (tipos[k] || 0) + 1;
    }
  });
  const topTipos = Object.entries(tipos)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  // --- evolución (últimos 14 días)
  const h = historial(),
    dia = t => new Date(t).toLocaleDateString('en-CA');
  const dias = [...Array(14)].map((_, k) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - 13 + k);
    return { key: dia(d), d, ok: 0, mal: 0 };
  });
  h.forEach(x => {
    const d = dias.find(y => y.key === dia(x.t));
    if (d) x.ok ? d.ok++ : d.mal++;
  });
  const maxDia = Math.max(1, ...dias.map(d => d.ok + d.mal));
  const pctRango = (a, b) => {
    const s = h.filter(x => x.t >= Date.now() - a * 864e5 && x.t < Date.now() - b * 864e5);
    return s.length ? Math.round((s.filter(x => x.ok).length / s.length) * 100) : null;
  };
  const p7 = pctRango(7, 0),
    p14 = pctRango(14, 7);
  const tendencia =
    p7 === null
      ? ''
      : p14 === null
        ? `Esta semana aciertas el <b>${p7}%</b>.`
        : `Esta semana aciertas el <b>${p7}%</b> ${p7 > p14 ? `<span class="up">▲ ${p7 - p14} punto${p7 - p14 > 1 ? 's' : ''}</span>` : p7 < p14 ? `<span class="down">▼ ${p14 - p7} punto${p14 - p7 > 1 ? 's' : ''}</span>` : '(igual)'} respecto a la anterior.`;

  // --- análisis y patrones
  let an = null;
  try {
    an = JSON.parse(ls.get('analisis') || 'null');
  } catch {}
  const nuevos = an ? lista.length - an.n : 0,
    sp = statsPractica(),
    semana = lista.filter(i => i.created > Date.now() - 7 * 864e5).length;
  const tarjetaPatron = (p, idx) => {
    const ids = (p.ids || []).filter(id => pract.has(id));
    return `<div class="patron">
      <h3>${esc(p.titulo)}${p.veces ? `<small>${esc(p.veces)}×</small>` : ''}</h3>
      ${p.por_que ? `<p><b>Por qué te pasa:</b> ${esc(sinTags(p.por_que))}</p>` : ''}
      <p><b>Cómo solucionarlo:</b> ${esc(sinTags(p.solucion))}</p>
      ${p.truco ? `<div class="truco">📌 ${esc(sinTags(p.truco))}</div>` : ''}
      ${
        p.foto
          ? `<button class="esq foto" data-zoom="${p.foto}"><img src="${p.foto}" alt="Imagen para recordar"></button>`
          : p.svg
            ? `<button class="esq" data-zoom="${svgURL(p.svg)}"><img src="${svgURL(p.svg)}" alt="Dibujo para recordar"></button>`
            : ''
      }
      ${p.imagen ? plegable('imgs:' + p.imagen, `<div class="imgs" data-q="${esc(p.imagen)}" data-n="3"><div class="imgcarga">Buscando imágenes…</div></div>`, 'imágenes') : ''}
      <div class="pacts">
        ${ids.length ? `<button class="mini" data-pids="${ids.join(',')}">✍️ Practicar estas (${ids.length})</button>` : ''}
        ${idx >= 0 ? `<button class="mini" data-esq="${idx}" ${imgPatronCargando >= 0 || generandoTodas ? 'disabled' : ''}>${imgPatronCargando === idx ? '🖼️ Creando…' : p.foto || p.svg ? '🖼️ Otra imagen' : '🖼️ Imagen para recordar'}</button>` : ''}
      </div></div>`;
  };
  const sinImg = an ? (an.patrones || []).filter(p => !p.foto && !p.svg).length : 0;
  const patrones = an
    ? `${an.resumen ? `<p class="sub">${esc(an.resumen)}</p>` : ''}
       ${an.nivel ? `<div class="nivel"><div class="nivel-n"><b>${an.nivel}</b><small>/10</small></div><div><b>Tu nivel ahora</b><p>${esc(an.nivelTexto || '')}</p><div class="track"><div class="fill" style="width:${an.nivel * 10}%;background:${an.nivel >= 8 ? 'var(--green)' : an.nivel >= 5 ? 'var(--yellow)' : 'var(--red)'}"></div></div></div></div>` : ''}
       ${an.fortalezas?.length ? `<h3 class="rvh">💪 Lo que ya dominas</h3><div class="fuertes">${an.fortalezas.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}
       <h3 class="rvh">🔧 Lo que tienes que mejorar</h3>
       ${(an.patrones || []).map(tarjetaPatron).join('')}
       ${sinImg ? `<button class="btn" id="btnTodasImg" style="width:100%;margin-top:12px" ${generandoTodas || imgPatronCargando >= 0 ? 'disabled' : ''}>${generandoTodas ? '🖼️ Creando imágenes…' : `🖼️ Crear imágenes para recordar todo (${sinImg})`}</button>` : ''}
       ${an.plan?.length ? `<h3 class="rvh">🗓️ Tu plan hasta el examen</h3><div class="plan">${an.plan.map(x => `<div><b>${esc(x.cuando)}</b><span>${esc(x.tarea)}</span></div>`).join('')}</div>` : ''}
       ${an.consejo ? `<div class="truco" style="margin-top:14px">🎯 ${esc(an.consejo)}</div>` : ''}
       <p class="sub" style="margin-top:12px">Revisión del ${new Date(an.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })} con ${an.n} fallos${nuevos > 0 ? ` · ${nuevos} nuevos desde entonces` : ''}.</p>`
    : filas
        .slice(0, 3)
        .map(f =>
          tarjetaPatron(
            {
              titulo: f.t,
              veces: f.n,
              solucion: CONSEJOS[f.t] || CONSEJOS.Otros,
              imagen: IMG_TEMA[f.t],
              ids: f.ids,
            },
            -1
          )
        )
        .join('') +
      `<p class="sub" style="margin-top:12px">Consejos generales para tus temas más flojos. Pulsa “Que Gemini me examine” para una revisión completa: tu nivel, qué mejorar, un plan hasta el examen e imágenes para recordarlo.</p>`;

  // --- chuleta
  const temasConDatos = filas.map(f => f.t);
  const chuleta = temasConDatos
    .map(t => {
      const notas = lista.filter(i => (i.tema || 'Otros') === t && i.nota);
      const reglas = REGLAS.filter(r => r.tema === t);
      if (!notas.length && !reglas.length) return '';
      return `<details><summary><span>${esc(t)}</span><small>${notas.length} truco${notas.length !== 1 ? 's' : ''}${reglas.length ? ` · ${reglas.length} regla${reglas.length !== 1 ? 's' : ''}` : ''}</small></summary>
      ${reglas.length ? `<div class="reglas">${reglas.map(r => `<div><b>${r.nueva ? '🆕 ' : ''}${esc(r.titulo.replace(/ \(2026\)$/, ''))}:</b> ${esc(r.texto)}</div>`).join('')}</div>` : ''}
      ${notas.map(i => `<div class="cnota"><p>📌 ${esc(sinTags(i.nota))}</p><button class="mini" data-ver="${i.id}">${esc(i.pregunta.slice(0, 70))}${i.pregunta.length > 70 ? '…' : ''}</button></div>`).join('')}
    </details>`;
    })
    .join('');

  el.innerHTML = `
    <div class="panel">
      <h2>📊 Mis errores</h2><p class="sub">Dónde fallas, cómo vas mejorando y qué repasar.</p>
      <div class="kpis">
        <div class="kpi"><b>${lista.length}</b><small>fallos guardados</small></div>
        <div class="kpi"><b>${semana}</b><small>nuevos esta semana</small></div>
        <div class="kpi"><b>${sp.prec === null ? '–' : sp.prec + '%'}</b><small>aciertos practicando</small></div>
        <div class="kpi"><b>${sp.dom}</b><small>dominadas ⭐</small></div>
      </div>
      ${
        debil
          ? `<div class="foco"><span>🎯 Tu punto débil ahora: <b>${esc(debil.t)}</b>${debil.pct !== null ? ` (aciertas el ${debil.pct}%)` : ''}</span>
        ${debil.ids.length ? `<button class="btn primary" data-practema="${esc(debil.t)}">✍️ Practicar ${esc(debil.t)}</button>` : ''}</div>`
          : ''
      }
    </div>

    ${(() => {
      const top = lista
        .filter(i => (i.veces || 1) > 1)
        .sort((a, b) => b.veces - a.veces || vecesFallo(b) - vecesFallo(a))
        .slice(0, 8);
      return top.length
        ? `<div class="panel"><h2>🔁 Las que más veces has fallado</h2><p class="sub">Cuenta cuántas veces has subido la misma captura: son tus fallos más repetidos.</p>
        <div class="toprep">${top.map(i => `<button class="trrow" data-open="${i.id}"><b class="trn">×${i.veces}</b><span><b>${esc(i.pregunta || 'Pregunta')}</b><small>${esc(i.tema || '')} · ✓ ${esc(opcionCorrecta(i))}</small></span></button>`).join('')}</div></div>`
        : '';
    })()}
    <div class="panel">
      <h2>📈 Tu evolución</h2><p class="sub">${h.length ? tendencia || 'Respuestas en Practicar de los últimos 14 días.' : 'Se irá llenando a medida que practiques.'}</p>
      <div class="evo">${dias
        .map(
          d => `<div class="dcol" title="${d.d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}: ${d.ok} bien, ${d.mal} mal">
        <div class="evbar"><i class="m" style="height:${(d.mal / maxDia) * 100}%"></i><i class="o" style="height:${(d.ok / maxDia) * 100}%"></i></div>
        <small>${d.d.getDate()}</small></div>`
        )
        .join('')}</div>
      <div class="pleyenda"><span><i class="ok"></i>Acertadas</span><span><i class="bad"></i>Falladas</span></div>
    </div>

    <div class="grid2">
      <div class="panel"><h2>Por temas</h2><p class="sub">De peor a mejor según cómo aciertas al practicar. Toca ✍️ para practicar ese tema.</p>
        ${filas
          .map(
            f => `<div class="rt">
          <div class="rt-t"><b>${esc(f.t)}</b><small>${f.n} fallo${f.n !== 1 ? 's' : ''}${f.pct !== null ? ` · ${f.pct}% acierto` : ' · sin practicar'}${f.dom ? ` · ${f.dom}⭐` : ''}</small>
            <div class="track"><div class="fill" style="width:${f.pct === null ? 0 : Math.max(4, f.pct)}%;background:${colorPct(f.pct)}"></div></div></div>
          ${f.ids.length ? `<button class="icon-btn" data-practema="${esc(f.t)}" title="Practicar ${esc(f.t)}">✍️</button>` : ''}</div>`
          )
          .join('')}
      </div>
      <div class="panel"><h2>Tus fallos típicos</h2><p class="sub">Toca uno para ver esas preguntas.</p>
        ${
          topTipos.length
            ? `<div class="tipos">${topTipos.map(([t, n]) => `<button data-tipo="${esc(t)}"><span>${esc(t)}</span><b>${n}</b></button>`).join('')}</div>`
            : `<p class="sub">Aparecerán cuando Gemini analice tus fallos.</p>`
        }
      </div>
    </div>

    <div class="panel tutor" id="tutorBox"></div>
    ${
      tutor.some(m => m.revision)
        ? ''
        : `<div class="panel"><h2>🧠 Consejos para tus temas más flojos</h2>${filas
            .slice(0, 3)
            .map(f =>
              tarjetaPatron(
                {
                  titulo: f.t,
                  veces: f.n,
                  solucion: CONSEJOS[f.t] || CONSEJOS.Otros,
                  imagen: IMG_TEMA[f.t],
                  ids: f.ids,
                },
                -1
              )
            )
            .join('')}
      <p class="sub" style="margin-top:12px">Consejos generales sin IA. Para una revisión personalizada pulsa “🩺 Examíname de todo” en el chat con tu profesor.</p></div>`
    }

    ${chuleta ? `<div class="panel chuleta-panel"><div class="chat-h"><h2>📒 Tu chuleta</h2><button class="mini" data-imprimir="1">🖨️ Imprimir / PDF</button></div><p class="sub">Tus trucos y las reglas clave de cada tema, para repasar en 5 minutos antes del examen.</p><div class="chuleta">${chuleta}</div></div>` : ''}`;
  cargarImagenes(el);
  pintarTutor();
}

async function analizarErrores() {
  if (!getKey()) {
    abrirAjustes();
    return;
  }
  if (cuotaAgotada()) {
    toast(`Gemini sin cuota hasta las ${horaReset()}. Te muestro consejos generales.`, 3500);
    return;
  }
  const lista = fallosAnalizables().slice(0, 100);
  analizando = true;
  renderErrores();
  try {
    const datos = lista
      .map((i, n) => {
        const c = (i.opciones || []).find(o => o.letra === i.correcta)?.texto || i.correctaTexto || '';
        const m = (i.opciones || []).find(o => o.letra === i.marcada)?.texto || '';
        const pr = i.prac ? ` | Practicando: ${i.prac.aciertos || 0} bien, ${i.prac.fallos || 0} mal` : '';
        return `${n + 1}. [${i.tema || 'Otros'}] ${i.pregunta}${c ? ` | Correcta: ${c}` : ''}${m ? ` | Marcó: ${m}` : ''}${i.tipo_error ? ` | Tipo: ${i.tipo_error}` : ''}${pr}`;
      })
      .join('\n');
    // contexto extra: cómo va practicando, sus tests y cuánto le queda
    const porTema = {};
    fallosAnalizables().forEach(i => {
      const t = i.tema || 'Otros',
        o = porTema[t] || (porTema[t] = { n: 0, a: 0, f: 0 });
      o.n++;
      if (i.prac) {
        o.a += i.prac.aciertos || 0;
        o.f += i.prac.fallos || 0;
      }
    });
    const temasTxt = Object.entries(porTema)
      .map(
        ([t, o]) =>
          `${t}: ${o.n} fallos guardados${o.a + o.f ? `, acierta el ${Math.round((o.a / (o.a + o.f)) * 100)}% al practicar` : ', sin practicar'}`
      )
      .join('; ');
    const ex = examenes(),
      ult = ex.slice(-10),
      fe = fechaExamen(),
      dias = fe ? diasHasta(fe) : null;
    const testsTxt = ex.length
      ? `${ex.length} tests hechos; en los últimos ${ult.length}: ${ult.filter(esApto).length} aptos, fallos ${ult.map(e => e.fallos + '/' + e.total).join(', ')}`
      : 'Aún no ha apuntado tests';
    const o = await geminiJSON(
      [
        {
          text: `Eres profesor de autoescuela en España (examen teórico DGT, normativa vigente incluida la reforma de octubre de 2026). Haz una revisión completa de este alumno.
Cómo va por temas: ${temasTxt}
Tests de examen: ${testsTxt}
${dias !== null && dias >= 0 ? `Le quedan ${dias} días para el examen.` : 'No ha puesto fecha de examen.'}
Sus fallos:
${datos}

1) "nivel": del 1 al 10, lo preparado que está para aprobar ahora mismo (sé realista; el examen permite 3 fallos de 30). "nivel_texto": 1 frase explicándolo.
2) "fortalezas": 2-4 temas o cosas que ya hace bien (frases muy cortas).
3) Encuentra sus 3-5 errores más comunes (patrones que se repiten, no preguntas sueltas); da más peso a los que sigue fallando al practicar. Para cada uno:
- "por_que": por qué le pasa, sencillo y cercano.
- "solucion": cómo solucionarlo con pasos concretos.
- "truco": una frase corta para recordarlo.
- "preguntas": los números de las preguntas de la lista que tienen este error.
- "imagen": términos en inglés para buscar en Wikimedia Commons una imagen que le ayude (para señales españolas usa "Spain traffic signal" + código, p. ej. "Spain traffic signal R-1"; para marcas viales "Spain road marking"); "" si no hay una útil.
4) "plan": un plan de estudio concreto ${dias > 0 ? `para los ${dias} días que le quedan` : 'para las próximas 2 semanas'} en 3-6 pasos ({"cuando":"Hoy" / "Días 2-3" / "La víspera"…, "tarea": qué hacer exactamente en la app: practicar un tema, hacer un test, repasar la chuleta…}).
5) "consejo": un consejo corto para el día del examen.
Responde SOLO con JSON: {"resumen":"1-2 frases motivadoras sobre su situación","nivel":6,"nivel_texto":"...","fortalezas":["..."],"patrones":[{"titulo":"...","veces":3,"por_que":"...","solucion":"...","truco":"...","preguntas":[1,4],"imagen":"..."}],"plan":[{"cuando":"...","tarea":"..."}],"consejo":"..."}`,
        },
      ],
      0.4
    );
    const nivel = Math.max(1, Math.min(10, Math.round(+o.nivel || 0))) || null;
    ls.set(
      'analisis',
      JSON.stringify({
        fecha: Date.now(),
        n: fallosAnalizables().length,
        resumen: sinTags(o.resumen),
        nivel,
        nivelTexto: sinTags(o.nivel_texto || ''),
        consejo: sinTags(o.consejo || ''),
        fortalezas: (Array.isArray(o.fortalezas) ? o.fortalezas : [])
          .slice(0, 4)
          .map(x => sinTags(x).slice(0, 60)),
        plan: (Array.isArray(o.plan) ? o.plan : [])
          .slice(0, 6)
          .map(x => ({ cuando: sinTags(x.cuando || '').slice(0, 30), tarea: sinTags(x.tarea || '') }))
          .filter(x => x.tarea),
        patrones: (o.patrones || []).slice(0, 5).map(p => ({
          titulo: sinTags(p.titulo),
          veces: +p.veces || '',
          por_que: sinTags(p.por_que),
          solucion: sinTags(p.solucion),
          truco: sinTags(p.truco),
          imagen: String(p.imagen || '').slice(0, 80),
          ids: (Array.isArray(p.preguntas) ? p.preguntas : []).map(n => lista[+n - 1]?.id).filter(Boolean),
        })),
      })
    );
    toast('🩺 Revisión lista');
    avisar('🩺 Tu revisión con Gemini está lista', 'Ábrela en Mis errores');
  } catch (e) {
    if (e.cuota) {
      marcarSinCuota(e.cuota);
      toast(`🪫 Gemini sin cuota hasta las ${horaReset()}. Te muestro consejos generales.`, 3500);
    } else toast('No se pudo analizar: ' + e.message, 4000);
  }
  analizando = false;
  renderErrores();
  render();
}

$('#errores').addEventListener('click', e => {
  if (e.target.closest('#btnAnalizar')) return analizarErrores();
  const z = e.target.closest('[data-zoom]');
  if (z) {
    $('#lb img').src = z.dataset.zoom;
    $('#lb').classList.add('open');
    return;
  }
  const esq = e.target.closest('[data-esq]');
  if (esq) return generarImagenPatron(+esq.dataset.esq);
  if (e.target.closest('#btnTodasImg')) return generarTodasImagenes();
  const pt = e.target.closest('[data-practema]');
  if (pt) {
    Object.assign(pracCfg, { tema: pt.dataset.practema, orden: 'debiles', examen: false });
    guardarCfg();
    prac = null;
    irVista('practicar');
    empezarPractica();
    return;
  }
  const pi = e.target.closest('[data-pids]');
  if (pi) {
    const ids = pi.dataset.pids.split(',');
    prac = null;
    irVista('practicar');
    empezarPractica(ids);
    return;
  }
  const v = e.target.closest('[data-ver]');
  if (v) return irA(v.dataset.ver);
  const t = e.target.closest('[data-tipo]');
  if (t) {
    irVista('fallos');
    filtro = 'Todos';
    busqueda = t.dataset.tipo;
    $('#q').value = busqueda;
    render();
    window.scrollTo({ top: 0 });
  }
});

// ---- Mi examen: fecha del examen de la DGT y tests hechos ----
const examenes = () => {
  try {
    return JSON.parse(ls.get('examenes') || '[]');
  } catch {
    return [];
  }
};
const guardarExamenes = l => ls.set('examenes', JSON.stringify(l.slice(-500)));
const esApto = e => e.fallos <= Math.floor(e.total * 0.1); // DGT: 3 fallos de 30
function apuntarExamen(fallos, total, fuente, t) {
  const l = examenes();
  l.push({ id: uid(), t: t || Date.now(), fallos: Math.max(0, fallos), total: total || 30, fuente });
  l.sort((a, b) => a.t - b.t);
  guardarExamenes(l);
}
function fechaExamen() {
  try {
    return JSON.parse(ls.get('fechaExamen') || 'null');
  } catch {
    return null;
  }
} // {dia:'YYYY-MM-DD', hora:'09:30'}
function diasHasta(f) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const d = new Date(f.dia + 'T00:00:00');
  return Math.round((d - hoy) / 864e5);
}
function icsExamen(f) {
  const d = f.dia.replace(/-/g, ''),
    h = (f.hora || '').replace(':', '');
  const ini = h ? `DTSTART:${d}T${h}00` : `DTSTART;VALUE=DATE:${d}`;
  const txt = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MisFallos//ES',
    'BEGIN:VEVENT',
    `UID:examen-${d}@misfallos`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    ini,
    'SUMMARY:Examen teórico DGT 🚗',
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    'DESCRIPTION:Mañana es el examen teórico. ¡Repasa tu chuleta!',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/calendar' }));
  a.download = 'examen-teorico.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function renderExamen() {
  const el = $('#vExamen'),
    f = fechaExamen(),
    l = examenes(),
    hoyISO = new Date().toLocaleDateString('en-CA');
  // --- cuenta atrás
  let cuenta;
  if (!f)
    cuenta = `<p class="sub">Apunta cuándo te examinas y te digo cuántos días te quedan y si vas preparado.</p>`;
  else {
    const n = diasHasta(f),
      fecha = new Date(f.dia + 'T12:00:00').toLocaleDateString('es-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    cuenta =
      n > 0
        ? `<div class="cuenta"><b>${n}</b><span>día${n > 1 ? 's' : ''} para tu examen</span></div><p class="fexam">📅 ${fecha}${f.hora ? ` · ${f.hora}` : ''}</p>`
        : n === 0
          ? `<div class="cuenta hoy"><b>¡HOY!</b><span>es tu examen. ¡Mucha suerte! 🍀</span></div><p class="fexam">${f.hora ? `A las ${f.hora}. ` : ''}Repasa tu chuleta en Mis errores.</p>`
          : `<div class="cuenta pasado"><span>El examen era el ${fecha}. ¿Qué tal fue?</span></div>
         <div class="row"><button class="btn primary" data-ex="aprobado">🎉 Aprobé</button><button class="btn" data-ex="nueva">📅 Poner nueva fecha</button></div>`;
  }
  const aprobado = ls.get('aprobado');
  // --- estadísticas de tests
  const ult = l.slice(-10),
    aptosUlt = ult.filter(esApto).length,
    total = l.length,
    aptos = l.filter(esApto).length;
  const media = total ? l.reduce((s, e) => s + (e.fallos * 30) / e.total, 0) / total : 0;
  let racha = 0;
  for (let k = l.length - 1; k >= 0 && esApto(l[k]); k--) racha++;
  const semana = l.filter(e => e.t > Date.now() - 7 * 864e5).length;
  let listo;
  if (total < 5)
    listo = `<div class="listo gris">📝 Haz al menos 5 tests para saber cómo vas${total ? ` (llevas ${total})` : ''}.</div>`;
  else if (aptosUlt >= 8)
    listo = `<div class="listo ok">✅ <b>Vas listo:</b> ${aptosUlt} aptos en tus últimos ${ult.length} tests.</div>`;
  else if (aptosUlt >= 5)
    listo = `<div class="listo casi">🟡 <b>Casi:</b> ${aptosUlt} aptos de tus últimos ${ult.length}. Apunta a 8 de 10 antes del examen.</div>`;
  else
    listo = `<div class="listo mal">🔴 <b>Aún te falta:</b> ${aptosUlt} aptos de tus últimos ${ult.length}. Practica tus temas flojos en Mis errores.</div>`;
  const dias = f ? diasHasta(f) : null;
  const ritmo =
    dias > 0 && total < 30
      ? `<p class="sub" style="margin:10px 0 0">💡 Para llegar con unos 30 tests hechos, haz unos <b>${Math.max(1, Math.ceil((30 - total) / dias))} al día</b>.</p>`
      : '';
  // --- gráfica de los últimos 15
  const g = l.slice(-15),
    maxF = Math.max(6, ...g.map(e => e.fallos));
  const grafica = g.length
    ? `<div class="exg">
      <div class="exlim" style="bottom:${(3 / maxF) * 100}%"><span>límite (3)</span></div>
      ${g.map(e => `<div class="excol" title="${new Date(e.t).toLocaleDateString('es-ES')}: ${e.fallos} fallos de ${e.total}"><div class="exbar ${esApto(e) ? 'ok' : 'mal'}" style="height:${Math.max(3, (e.fallos / maxF) * 100)}%"><small>${e.fallos}</small></div></div>`).join('')}
    </div><p class="sub" style="margin:6px 0 0;font-size:12px">Fallos en tus últimos ${g.length} tests (verde = apto).</p>`
    : '';
  const lista = l
    .slice()
    .reverse()
    .slice(0, 30)
    .map(
      e => `<div class="exrow">
      <span class="exf">${new Date(e.t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>
      <span class="exsrc">${e.fuente === 'app' ? '📱 App' : '📗 AEOL'}</span>
      <span class="exn"><b>${e.fallos}</b> fallo${e.fallos !== 1 ? 's' : ''} de ${e.total}</span>
      <span class="exr ${esApto(e) ? 'ok' : 'mal'}">${esApto(e) ? 'APTO' : 'NO APTO'}</span>
      <button class="mini" data-exdel="${e.id}" title="Borrar">✕</button></div>`
    )
    .join('');

  el.innerHTML = `
    <div class="panel">
      <h2>📅 Mi examen</h2>
      ${aprobado ? `<div class="cuenta hoy"><b>🎉 ¡APROBADO!</b><span>el ${new Date(+aprobado).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}. ¡Enhorabuena!</span></div>` : cuenta}
      <div class="exfecha">
        <label>Fecha<input type="date" id="exDia" min="${hoyISO}" value="${f?.dia || ''}"></label>
        <label>Hora (opcional)<input type="time" id="exHora" value="${f?.hora || ''}"></label>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn primary" data-ex="guardar">Guardar fecha</button>
        ${f ? `<button class="btn" data-ex="ics" title="Añadir a tu calendario con aviso el día antes">🗓️ A mi calendario</button>` : ''}
      </div>
    </div>

    <div class="panel">
      <h2>📝 Tests que llevas</h2>
      <div class="kpis">
        <div class="kpi"><b>${total}</b><small>tests hechos</small></div>
        <div class="kpi"><b>${total ? Math.round((aptos / total) * 100) + '%' : '–'}</b><small>aptos</small></div>
        <div class="kpi"><b>${total ? media.toFixed(1) : '–'}</b><small>fallos de media (de 30)</small></div>
        <div class="kpi"><b>${l.length ? l[l.length - 1].fallos : '–'}</b><small>fallos en el último test</small></div>
      </div>
      <p class="sub" style="margin:10px 0 0">Esta semana: <b style="color:var(--txt)">${semana}</b> test${semana !== 1 ? 's' : ''}.</p>
      ${listo}${ritmo}
      ${grafica}
    </div>

    <div class="panel">
      <h2>➕ Apuntar un test de AEOL</h2>
      <p class="sub">Los simulacros del modo examen de la app se apuntan solos.</p>
      <div class="exadd">
        <label>Fallos<input type="number" id="exFallos" min="0" max="100" inputmode="numeric" placeholder="0"></label>
        <label>De<input type="number" id="exTotal" min="1" max="100" inputmode="numeric" value="30"></label>
        <label>Día<input type="date" id="exCuando" max="${hoyISO}" value="${hoyISO}"></label>
      </div>
      <div class="exrap">${[0, 1, 2, 3, 4, 5, 6].map(n => `<button class="mini" data-rap="${n}">${n} fallo${n !== 1 ? 's' : ''}</button>`).join('')}</div>
      <button class="btn primary big" data-ex="apuntar" style="margin-top:12px">Apuntar test</button>
    </div>

    ${lista ? `<div class="panel"><h2>Historial</h2>${lista}${l.length > 30 ? `<p class="sub" style="margin-top:10px">Mostrando los 30 últimos de ${l.length}.</p>` : ''}</div>` : ''}`;
}

$('#vExamen').addEventListener('click', e => {
  const b = e.target.closest('[data-ex],[data-exdel],[data-rap]');
  if (!b) return;
  if (b.dataset.rap !== undefined) {
    $('#exFallos').value = b.dataset.rap;
    document.querySelectorAll('[data-rap]').forEach(x => x.classList.toggle('on', x === b));
    return;
  }
  if (b.dataset.exdel) {
    if (confirm('¿Borrar este test?')) {
      guardarExamenes(examenes().filter(x => x.id !== b.dataset.exdel));
      renderExamen();
    }
    return;
  }
  const a = b.dataset.ex;
  if (a === 'guardar') {
    const dia = $('#exDia').value;
    if (!dia) return toast('Elige la fecha del examen');
    ls.set('fechaExamen', JSON.stringify({ dia, hora: $('#exHora').value || '' }));
    ls.set('aprobado', '');
    renderExamen();
    toast('📅 Fecha guardada');
  }
  if (a === 'ics') {
    const f = fechaExamen();
    if (f) icsExamen(f);
  }
  if (a === 'nueva') {
    ls.set('fechaExamen', '');
    renderExamen();
    $('#exDia').focus();
  }
  if (a === 'aprobado') {
    ls.set('aprobado', String(Date.now()));
    renderExamen();
    toast('🎉 ¡Enhorabuena!', 4000);
  }
  if (a === 'apuntar') {
    const fallos = parseInt($('#exFallos').value, 10),
      total = parseInt($('#exTotal').value, 10) || 30,
      dia = $('#exCuando').value;
    if (isNaN(fallos)) return toast('¿Cuántos fallos tuviste?');
    if (fallos > total) return toast('No puedes tener más fallos que preguntas');
    const t =
      dia && dia !== new Date().toLocaleDateString('en-CA')
        ? new Date(dia + 'T12:00:00').getTime()
        : Date.now();
    apuntarExamen(fallos, total, 'aeol', t);
    renderExamen();
    toast(
      fallos <= Math.floor(total * 0.1)
        ? `✅ Apuntado: APTO con ${fallos} fallo${fallos !== 1 ? 's' : ''}`
        : `📝 Apuntado: ${fallos} fallos. ¡A por el siguiente!`
    );
  }
});

// ---- Pantalla principal: cuenta atrás al examen y repaso que toca ----
// Repetición espaciada al estilo de las cajas de Leitner: cada acierto seguido alarga el siguiente
// repaso y un fallo la devuelve al principio.
const INTERVALOS = [0, 1, 3, 7, 14, 30]; // días entre repasos según aciertos seguidos
function tocaRepasar(it) {
  const p = it.prac;
  if (!p || !p.ultima) return true;
  const dias = INTERVALOS[Math.min(p.racha || 0, INTERVALOS.length - 1)];
  return Date.now() - p.ultima >= dias * 864e5 - 3600e3;
}
const atraso = it => {
  const p = it.prac;
  if (!p || !p.ultima) return 99;
  return (
    (Date.now() - p.ultima) / 864e5 / Math.max(0.5, INTERVALOS[Math.min(p.racha || 0, INTERVALOS.length - 1)])
  );
};
const pendientesRepaso = () => quitarRepetidas(practicables()).filter(tocaRepasar);
function respondidasHoy() {
  const hoy = new Date().toLocaleDateString('en-CA');
  return historial().filter(x => new Date(x.t).toLocaleDateString('en-CA') === hoy).length;
}
function rachaDias() {
  const dias = new Set(historial().map(x => new Date(x.t).toLocaleDateString('en-CA')));
  const d = new Date();
  let n = 0;
  if (!dias.has(d.toLocaleDateString('en-CA'))) d.setDate(d.getDate() - 1); // si hoy aún no has practicado, cuenta desde ayer
  while (dias.has(d.toLocaleDateString('en-CA'))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
function pintarHoy() {
  const el = $('#hoyCard');
  if (!el) return;
  if (!items.length && !fechaExamen()) {
    el.innerHTML = '';
    return;
  }
  const f = fechaExamen(),
    dias = f ? diasHasta(f) : null,
    aprobado = ls.get('aprobado');
  const tocan = pendientesRepaso().length,
    rev = [...tutor].reverse().find(m => m.revision)?.revision;
  const ult = examenes().slice(-10),
    aptos = ult.filter(esApto).length;
  const cuenta = aprobado
    ? `<b class="hc-n">🎉</b><span>¡Aprobado!</span>`
    : !f
      ? `<b class="hc-n">📅</b><span>Pon la fecha<br>de tu examen</span>`
      : dias > 0
        ? `<b class="hc-n">${dias}</b><span>día${dias > 1 ? 's' : ''} para<br>tu examen</span>`
        : dias === 0
          ? `<b class="hc-n">¡Hoy!</b><span>es tu examen 🍀</span>`
          : `<b class="hc-n">✔︎</b><span>¿Qué tal fue<br>el examen?</span>`;
  el.innerHTML = `<div class="hoy">
    <button class="hc-cuenta ${dias !== null && dias >= 0 && dias <= 3 && !aprobado ? 'urgente' : ''}" data-hoy="examen" title="Mi examen">${cuenta}</button>
    <div class="hc-datos">
      <div class="hc-chips">${ult.length ? `<span title="Aptos en tus últimos tests">📝 ${aptos}/${ult.length} aptos en tus últimos tests</span>` : `<span>📝 Aún no has apuntado tests</span>`}
        ${rev?.nivel ? `<span title="Según tu última revisión con Gemini">🩺 Nivel ${rev.nivel}/10</span>` : ''}</div>
      ${rev?.plan?.[0] ? `<p class="hc-plan">🗓️ <b>${esc(rev.plan[0].cuando)}:</b> ${esc(rev.plan[0].tarea)}</p>` : ''}
      ${
        tocan
          ? `<button class="btn primary hc-rep" data-hoy="repasar">📆 Repasar las que tocan hoy (${tocan})</button>`
          : practicables().length
            ? `<button class="btn hc-rep" data-hoy="practicar">✅ Al día con el repaso · Practicar</button>`
            : ''
      }
    </div></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-hoy]');
  if (!b) return;
  const a = b.dataset.hoy;
  if (a === 'examen') irVista('examen');
  if (a === 'practicar') {
    prac = null;
    irVista('practicar');
  }
  if (a === 'repasar') {
    Object.assign(pracCfg, { tema: 'Todos', orden: 'tocan', examen: false });
    guardarCfg();
    prac = null;
    irVista('practicar');
    empezarPractica();
  }
});

// ---- Imágenes minimizables en toda la app ----
const plegEstado = new Map(); // clave -> abierta (true/false); si no está, manda el ajuste general
const abierta = k => (plegEstado.has(k) ? plegEstado.get(k) : !ajustes.imgMin);
// Envoltorio para imágenes que se pueden recoger. Recuerda qué tenías abierto o cerrado.
function plegable(k, html, que = 'imagen') {
  const ab = abierta(k);
  return `<div class="pleg${ab ? '' : ' cerrada'}" data-pleg="${esc(k)}"><button type="button" class="pleg-btn" data-plegar="${esc(k)}" data-que="${esc(que)}">${ab ? '▾ Minimizar' : `▸ Ver ${esc(que)}`}</button><div class="pleg-c">${html}</div></div>`;
}
document.addEventListener(
  'click',
  e => {
    const b = e.target.closest('[data-plegar]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const k = b.dataset.plegar,
      ab = !abierta(k);
    plegEstado.set(k, ab);
    document.querySelectorAll('[data-pleg]').forEach(w => {
      if (w.dataset.pleg !== k) return;
      w.classList.toggle('cerrada', !ab);
      const bt = w.querySelector(':scope > .pleg-btn');
      bt.textContent = ab ? '▾ Minimizar' : `▸ Ver ${bt.dataset.que}`;
    });
  },
  true
);
function repintarTodo() {
  render();
  if (abiertoId) pintarDetalle();
  if (prac) renderPracticar();
  if (document.body.dataset.v === 'errores') renderErrores();
}

// ---- Tu profesor: chat libre con Gemini que conoce todos tus fallos ----
const kvGet = k => req(db.transaction('kv', 'readonly').objectStore('kv').get(k));
const kvSet = (k, v) => req(db.transaction('kv', 'readwrite').objectStore('kv').put(v, k));
let tutor = [],
  tutorCargando = false;
const guardarTutor = () => {
  tutor = tutor.slice(-60);
  return kvSet('tutor', tutor).catch(() => toast('No se pudo guardar la conversación'));
};
const TU_CHIPS = [
  ['examen', '🩺 Examíname de todo'],
  ['t', '¿Qué repaso hoy?'],
  ['t', 'Explícame mi peor tema'],
  ['t', 'Pregúntame algo de lo que más fallo'],
  ['img', '🖼️ Hazme una imagen-resumen de lo que más fallo'],
];

function contextoAlumno() {
  const lista = fallosAnalizables().slice(0, 80);
  const porTema = {};
  fallosAnalizables().forEach(i => {
    const t = i.tema || 'Otros',
      o = porTema[t] || (porTema[t] = { n: 0, a: 0, f: 0 });
    o.n++;
    if (i.prac) {
      o.a += i.prac.aciertos || 0;
      o.f += i.prac.fallos || 0;
    }
  });
  const temas = Object.entries(porTema)
    .map(
      ([t, o]) =>
        `${t}: ${o.n} fallos${o.a + o.f ? `, acierta el ${Math.round((o.a / (o.a + o.f)) * 100)}% al practicar` : ', sin practicar'}`
    )
    .join('; ');
  const ex = examenes(),
    ult = ex.slice(-10),
    fe = fechaExamen(),
    dias = fe ? diasHasta(fe) : null;
  const tests = ex.length
    ? `${ex.length} tests hechos; últimos ${ult.length}: ${ult.filter(esApto).length} aptos (fallos: ${ult.map(e => e.fallos + '/' + e.total).join(', ')})`
    : 'aún no ha apuntado tests';
  const datos = lista
    .map((i, n) => {
      const c = (i.opciones || []).find(o => o.letra === i.correcta)?.texto || i.correctaTexto || '';
      const m = (i.opciones || []).find(o => o.letra === i.marcada)?.texto || '';
      return `${n + 1}. [${i.tema || 'Otros'}] ${i.pregunta}${c ? ` | Correcta: ${c}` : ''}${m ? ` | Marcó: ${m}` : ''}${i.prac ? ` | Practicando: ${i.prac.aciertos || 0} bien, ${i.prac.fallos || 0} mal` : ''}`;
    })
    .join('\n');
  return {
    lista,
    dias,
    texto: `Por temas: ${temas || 'sin datos'}\nTests: ${tests}\n${dias !== null && dias >= 0 ? `Le quedan ${dias} días para el examen.` : 'No ha puesto fecha de examen.'}\nSus fallos (numerados):\n${datos}`,
  };
}
const BASE_PROFE =
  'Eres el profesor de autoescuela personal de un alumno en España (examen teórico DGT; normativa vigente, incluida la reforma del Reglamento General de Circulación de octubre de 2026). Eres cercano, claro y directo. No uses HTML ni markdown.';

function revisionHTML(r, k) {
  return `<div class="cmsg ia rev-msg">
    ${r.resumen ? `<p class="rv-res">${esc(r.resumen)}</p>` : ''}
    ${r.nivel ? `<div class="nivel"><div class="nivel-n"><b>${r.nivel}</b><small>/10</small></div><div><b>Tu nivel ahora</b><p>${esc(r.nivelTexto || '')}</p><div class="track"><div class="fill" style="width:${r.nivel * 10}%;background:${r.nivel >= 8 ? 'var(--green)' : r.nivel >= 5 ? 'var(--yellow)' : 'var(--red)'}"></div></div></div></div>` : ''}
    ${r.fortalezas?.length ? `<h3 class="rvh">💪 Lo que ya dominas</h3><div class="fuertes">${r.fortalezas.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}
    ${
      r.patrones?.length
        ? `<h3 class="rvh">🔧 Lo que tienes que mejorar</h3>${r.patrones
            .map((p, j) => {
              const ids = (p.ids || []).filter(id => practicables().some(x => x.id === id));
              return `<div class="patron"><h3>${esc(p.titulo)}${p.veces ? `<small>${esc(p.veces)}×</small>` : ''}</h3>
        ${p.por_que ? `<p><b>Por qué te pasa:</b> ${esc(p.por_que)}</p>` : ''}<p><b>Cómo solucionarlo:</b> ${esc(p.solucion)}</p>
        ${p.truco ? `<div class="truco">📌 ${esc(p.truco)}</div>` : ''}
        <div class="pacts">${ids.length ? `<button class="mini" data-pids="${ids.join(',')}">✍️ Practicar estas (${ids.length})</button>` : ''}
          <button class="mini" data-tu="imgpat" data-k="${k}" data-j="${j}" ${tutorCargando ? 'disabled' : ''}>🖼️ Imagen para recordar</button>
          <button class="mini" data-tu="explica" data-k="${k}" data-j="${j}" ${tutorCargando ? 'disabled' : ''}>💬 Explícamelo más</button></div></div>`;
            })
            .join('')}`
        : ''
    }
    ${r.plan?.length ? `<h3 class="rvh">🗓️ Tu plan hasta el examen</h3><div class="plan">${r.plan.map(x => `<div><b>${esc(x.cuando)}</b><span>${esc(x.tarea)}</span></div>`).join('')}</div>` : ''}
    ${r.consejo ? `<div class="truco" style="margin-top:12px">🎯 ${esc(r.consejo)}</div>` : ''}
  </div>`;
}
function pintarTutor() {
  const el = $('#tutorBox');
  if (!el) return;
  const burbuja = (m, k) => {
    if (m.revision) return revisionHTML(m.revision, k);
    if (m.quiz) {
      const q = m.quiz,
        r = m.respondida;
      return `<div class="cmsg ia quiz"><b>🧩 Pregunta</b><p>${esc(q.pregunta)}</p>
        <div class="qopts">${q.opciones
          .map((o, j) => {
            const L = 'ABCD'[j],
              cls = !r ? '' : L === q.correcta ? 'ok' : L === r ? 'bad' : 'dim';
            return `<button data-tq="${k}|${L}" class="${cls}" ${r ? 'disabled' : ''}><span class="l">${L}</span><span class="t">${esc(o)}</span></button>`;
          })
          .join('')}</div>
        ${r ? `<p class="qres ${r === q.correcta ? 'good' : 'badf'}">${r === q.correcta ? '✅ ¡Bien!' : `❌ Era la ${q.correcta}.`} ${esc(q.explicacion || '')}</p>` : ''}</div>`;
    }
    if (m.imagen || m.svg) {
      const src = m.imagen || svgURL(m.svg);
      return `<div class="cmsg ia cimg">${plegable('tut:' + k + ':' + (m.t || ''), `<button class="cimgb ${m.svg ? 'svg' : ''}" data-zoom="${src}"><img src="${src}" alt="Imagen"></button>`)}
        <small>${m.imagen ? '🖼️ Imagen generada con IA' : '✏️ Dibujo de la IA'}${m.texto ? ' · ' + esc(m.texto) : ''}</small></div>`;
    }
    const ids = (m.practicar || []).filter(id => practicables().some(x => x.id === id));
    return `<div class="cmsg ${m.rol}">${esc(m.texto).replace(/\n/g, '<br>')}${ids.length ? `<br><button class="mini tu-prac" data-pids="${ids.join(',')}">✍️ Practicar estas (${ids.length})</button>` : ''}</div>`;
  };
  const vacio = !tutor.length;
  el.innerHTML = `<div class="chat-h"><h2>💬 Tu profesor</h2>${tutor.length ? `<button class="mini" data-tu="borrar">🗑 Borrar</button>` : ''}</div>
    <p class="sub" style="margin:4px 0 0">Gemini conoce todos tus fallos, cómo aciertas al practicar y tus tests. Habla con él de lo que quieras: que te examine, que te explique, que te pregunte o que te dibuje algo para recordarlo.</p>
    ${vacio && !tutorCargando ? '' : `<div class="chat-msgs">${tutor.map(burbuja).join('')}${tutorCargando ? `<div class="cmsg ia esc"><span></span><span></span><span></span></div>` : ''}</div>`}
    <div class="chat-chips">${TU_CHIPS.map(([t, c]) => `<button class="mini ${t !== 't' ? 'qz' : ''}" data-tuchip="${t}" data-txt="${esc(c)}" ${tutorCargando ? 'disabled' : ''}>${esc(c)}</button>`).join('')}</div>
    <div class="chat-in"><input type="text" id="tuIn" placeholder="Escribe al profesor…" maxlength="500" ${tutorCargando ? 'disabled' : ''}>
      <button class="btn" data-tu="img" title="Que dibuje lo que escribas" ${tutorCargando ? 'disabled' : ''}>🖼️</button>
      <button class="btn primary" data-tu="enviar" ${tutorCargando ? 'disabled' : ''}>Enviar</button></div>
    <small class="iawarn mini">⚠️ El profesor es una IA: sus respuestas no son 100% seguras y puede equivocarse. Ante la duda, consulta a tu profesor de autoescuela.</small>`;
}
function bajarTutor() {
  const m = $('#tutorBox .chat-msgs');
  m?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function puedeIA() {
  if (!getKey()) {
    abrirAjustes();
    return false;
  }
  if (!hayIA()) {
    toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}`);
    return false;
  }
  return true;
}

async function tutorPreguntar(texto) {
  if (!texto || tutorCargando) return;
  if (RE_PIDE_IMG.test(norm(texto))) return tutorImagen(texto);
  if (!puedeIA()) return;
  tutor.push({ rol: 'yo', texto });
  tutorCargando = true;
  pintarTutor();
  bajarTutor();
  try {
    const ctx = contextoAlumno();
    const ultRev = [...tutor].reverse().find(m => m.revision)?.revision;
    const hist = tutor
      .slice(-11, -1)
      .map(m =>
        m.revision
          ? `Profesor: (revisión: nivel ${m.revision.nivel}/10; a mejorar: ${(m.revision.patrones || []).map(p => p.titulo).join(', ')})`
          : m.quiz
            ? `Profesor: (pregunta: ${m.quiz.pregunta}${m.respondida ? ` — el alumno respondió ${m.respondida}, correcta ${m.quiz.correcta}` : ''})`
            : m.imagen || m.svg
              ? 'Profesor: (imagen)'
              : `${m.rol === 'yo' ? 'Alumno' : 'Profesor'}: ${m.texto}`
      )
      .join('\n');
    const o = await geminiJSON(
      [
        {
          text: `${BASE_PROFE}
DATOS DEL ALUMNO
${ctx.texto}
${ultRev ? `Tu última revisión: nivel ${ultRev.nivel}/10; a mejorar: ${(ultRev.patrones || []).map(p => p.titulo).join(', ')}.` : ''}
${hist ? `CONVERSACIÓN\n${hist}\n` : ''}Nuevo mensaje del alumno: "${texto}"

Responde en español, máximo 180 palabras (más solo si te pide un plan o una explicación larga). Basa tus consejos en sus fallos reales.
- Si le conviene practicar preguntas concretas de su lista, pon sus números en "practicar".
- Si te pide que le preguntes o le examines de algo concreto, crea UNA pregunta tipo test en "quiz" (3 opciones, una correcta, que no dependa de ver una imagen); si no, "quiz": null.
Responde SOLO con JSON: {"respuesta":"...","practicar":[3,7],"quiz":null}`,
        },
      ],
      0.5
    );
    tutor.push({
      rol: 'ia',
      texto: limpiarIA(o.respuesta || 'No he podido responder, prueba otra vez.'),
      practicar: (Array.isArray(o.practicar) ? o.practicar : [])
        .map(n => ctx.lista[+n - 1]?.id)
        .filter(Boolean),
    });
    const q = o.quiz;
    if (q && q.pregunta && Array.isArray(q.opciones) && q.opciones.length >= 2) {
      const ops = q.opciones.map(x => limpiarIA(String(x).replace(/^[A-D][).:-]\s*/i, ''))).slice(0, 4),
        L = String(q.correcta || '')
          .trim()
          .toUpperCase()[0];
      if ('ABCD'.slice(0, ops.length).includes(L))
        tutor.push({
          rol: 'ia',
          quiz: {
            pregunta: limpiarIA(q.pregunta),
            opciones: ops,
            correcta: L,
            explicacion: limpiarIA(q.explicacion || ''),
          },
        });
    }
    await guardarTutor();
  } catch (e) {
    tutor.pop();
    if (e.cuota) marcarSinCuota(e.cuota);
    else toast('No se pudo responder: ' + e.message, 3500);
  }
  tutorCargando = false;
  pintarTutor();
  bajarTutor();
  if (document.hidden) avisar('💬 Tu profesor ha respondido', texto);
}

async function tutorImagen(pedido, tema) {
  if (tutorCargando) return;
  if (!getKey()) return abrirAjustes();
  tutor.push({ rol: 'yo', texto: pedido || '🖼️ Hazme una imagen' });
  tutorCargando = true;
  pintarTutor();
  bajarTutor();
  const ctx =
    tema ||
    (() => {
      const t = {};
      fallosAnalizables().forEach(i => {
        const k = i.tema || 'Otros';
        t[k] = (t[k] || 0) + 1;
      });
      const top = Object.entries(t)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(x => x[0]);
      const notas = fallosAnalizables()
        .filter(i => top.includes(i.tema) && i.nota)
        .slice(0, 6)
        .map(i => '- ' + i.nota)
        .join('\n');
      return `Temas que más falla: ${top.join(', ')}\nSus trucos de esos temas:\n${notas}`;
    })();
  let nota = '';
  try {
    let hecho = false;
    if (ajustes.imagenesReales && !imgIANo()) {
      try {
        const r = await imagenReal(
          `Imagen didáctica, clara y fácil de recordar (estilo infografía de autoescuela) para un alumno que prepara el examen teórico en España.
${ctx}
Lo que pide: ${pedido}
Señales con su forma y colores reales de España, escena sencilla, colores vivos, sin personas reconocibles, poco texto y en español.`,
          800
        );
        tutor.push({ rol: 'ia', imagen: r.imagen, texto: r.texto, t: Date.now() });
        hecho = true;
      } catch (e) {
        if (e.sinPermiso) {
          ls.set('imgIA_no', String(proximoReset()));
          nota = 'Tu cuenta gratuita de Google no permite imágenes realistas; te he hecho un dibujo.';
        } else nota = 'El modelo de imágenes está ocupado; te he hecho un dibujo.';
      }
    }
    if (!hecho) {
      if (!hayIA()) throw Object.assign(new Error('sin cuota'), { cuota: 'dia' });
      const o = await geminiJSON(
        [
          {
            text: `${BASE_PROFE}
Dibuja en SVG una ilustración sencilla y muy clara que ayude al alumno a entender y recordar esto:
${ctx}
Lo que pide: ${pedido}
Requisitos: <svg viewBox="0 0 480 300"> con fondo blanco; formas simples (carreteras vistas desde arriba, coches como rectángulos redondeados, señales con su forma y colores reales españoles); como mucho 6 textos cortos en español (máx. 5 palabras), font-family="Arial", font-size entre 14 y 20, sin que se salgan ni se pisen; sin imágenes externas ni scripts.
Responde SOLO con JSON: {"svg":"<svg ...>...</svg>","pie":"una frase corta que explique el dibujo"}`,
          },
        ],
        0.5
      );
      const svg = svgSeguro(o.svg);
      if (!svg) throw new Error('El dibujo no ha salido bien, prueba otra vez');
      tutor.push({ rol: 'ia', svg, texto: limpiarIA(o.pie || ''), t: Date.now() });
      if (nota) tutor.push({ rol: 'ia', texto: 'ℹ️ ' + nota });
    }
    await guardarTutor();
  } catch (e) {
    tutor.pop();
    if (e.cuota) {
      if (!cuotaAgotada()) marcarSinCuota(e.cuota);
      toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}`);
    } else toast('No se pudo crear la imagen: ' + e.message, 3500);
  }
  tutorCargando = false;
  pintarTutor();
  bajarTutor();
  if (document.hidden) avisar('🖼️ Imagen lista', pedido || '');
}

async function tutorExaminar() {
  if (tutorCargando || !puedeIA()) return;
  tutor.push({ rol: 'yo', texto: '🩺 Examíname de todo' });
  tutorCargando = true;
  analizando = true;
  pintarTutor();
  bajarTutor();
  try {
    const ctx = contextoAlumno();
    const o = await geminiJSON(
      [
        {
          text: `${BASE_PROFE} Haz una revisión completa de este alumno.
${ctx.texto}

1) "nivel": del 1 al 10, lo preparado que está para aprobar ahora mismo (sé realista; el examen permite 3 fallos de 30). "nivel_texto": 1 frase explicándolo.
2) "fortalezas": 2-4 cosas que ya hace bien (frases muy cortas).
3) "patrones": sus 3-5 errores más comunes (patrones que se repiten, no preguntas sueltas); da más peso a los que sigue fallando al practicar. Cada uno con "titulo", "veces", "por_que" (sencillo y cercano), "solucion" (pasos concretos), "truco" (frase corta) y "preguntas" (números de su lista).
4) "plan": plan de estudio ${ctx.dias > 0 ? `para los ${ctx.dias} días que le quedan` : 'para las próximas 2 semanas'} en 3-6 pasos ({"cuando":"Hoy" / "Días 2-3" / "La víspera"…, "tarea": qué hacer exactamente: practicar un tema, hacer un test, repasar la chuleta…}).
5) "consejo": un consejo corto para el día del examen.
6) "resumen": 1-2 frases sinceras y motivadoras sobre cómo va.
Responde SOLO con JSON: {"resumen":"...","nivel":6,"nivel_texto":"...","fortalezas":["..."],"patrones":[{"titulo":"...","veces":3,"por_que":"...","solucion":"...","truco":"...","preguntas":[1,4]}],"plan":[{"cuando":"...","tarea":"..."}],"consejo":"..."}`,
        },
      ],
      0.4
    );
    const rev = {
      fecha: Date.now(),
      n: fallosAnalizables().length,
      resumen: sinTags(o.resumen || ''),
      nivel: Math.max(1, Math.min(10, Math.round(+o.nivel || 0))) || null,
      nivelTexto: sinTags(o.nivel_texto || ''),
      consejo: sinTags(o.consejo || ''),
      fortalezas: (Array.isArray(o.fortalezas) ? o.fortalezas : [])
        .slice(0, 4)
        .map(x => sinTags(x).slice(0, 60)),
      plan: (Array.isArray(o.plan) ? o.plan : [])
        .slice(0, 6)
        .map(x => ({ cuando: sinTags(x.cuando || '').slice(0, 30), tarea: sinTags(x.tarea || '') }))
        .filter(x => x.tarea),
      patrones: (Array.isArray(o.patrones) ? o.patrones : []).slice(0, 5).map(p => ({
        titulo: sinTags(p.titulo),
        veces: +p.veces || '',
        por_que: sinTags(p.por_que),
        solucion: sinTags(p.solucion),
        truco: sinTags(p.truco),
        ids: (Array.isArray(p.preguntas) ? p.preguntas : []).map(n => ctx.lista[+n - 1]?.id).filter(Boolean),
      })),
    };
    tutor.push({ rol: 'ia', revision: rev });
    await guardarTutor();
    try {
      ls.set('analisis', JSON.stringify(rev));
    } catch {}
    avisar('🩺 Tu revisión está lista', 'Ábrela en Mis errores');
  } catch (e) {
    tutor.pop();
    if (e.cuota) marcarSinCuota(e.cuota);
    else toast('No se pudo hacer la revisión: ' + e.message, 4000);
  }
  tutorCargando = false;
  analizando = false;
  renderErrores();
  bajarTutor();
}

document.addEventListener('click', e => {
  if (!e.target.closest('[data-imprimir]')) return;
  const det = [...document.querySelectorAll('.chuleta details')],
    antes = det.map(d => d.open);
  det.forEach(d => (d.open = true));
  document.body.classList.add('imprimiendo');
  const fin = () => {
    document.body.classList.remove('imprimiendo');
    det.forEach((d, i) => (d.open = antes[i]));
  };
  window.addEventListener('afterprint', fin, { once: true });
  try {
    window.print();
  } catch {
    toast('Este navegador no deja imprimir; ábrela en Safari o Chrome');
  }
  setTimeout(fin, 60000);
});
$('#errores').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'tuIn') {
    e.preventDefault();
    $('#tutorBox [data-tu=enviar]').click();
  }
});
$('#errores').addEventListener('click', async e => {
  const chip = e.target.closest('[data-tuchip]');
  if (chip) {
    const t = chip.dataset.tuchip;
    return t === 'examen'
      ? tutorExaminar()
      : t === 'img'
        ? tutorImagen(chip.dataset.txt.replace(/^🖼️ /, ''))
        : tutorPreguntar(chip.dataset.txt);
  }
  const tq = e.target.closest('[data-tq]');
  if (tq) {
    const [k, L] = tq.dataset.tq.split('|');
    const m = tutor[+k];
    if (m?.quiz && !m.respondida) {
      m.respondida = L;
      await guardarTutor();
      pintarTutor();
    }
    return;
  }
  const b = e.target.closest('[data-tu]');
  if (!b) return;
  const a = b.dataset.tu,
    inp = $('#tuIn');
  if (a === 'enviar') {
    const t = inp.value.trim();
    if (t) {
      inp.value = '';
      tutorPreguntar(t);
    }
  }
  if (a === 'img') {
    const t = inp.value.trim();
    inp.value = '';
    tutorImagen(t || 'Una imagen que me ayude a recordar lo que más fallo');
  }
  if (a === 'borrar' && confirm('¿Borrar la conversación con tu profesor?')) {
    tutor = [];
    await guardarTutor();
    pintarTutor();
  }
  if (a === 'imgpat' || a === 'explica') {
    const p = tutor[+b.dataset.k]?.revision?.patrones?.[+b.dataset.j];
    if (!p) return;
    if (a === 'imgpat')
      tutorImagen(
        `Imagen para recordar: ${p.titulo}`,
        `Error: ${p.titulo}\nCómo solucionarlo: ${p.solucion}\nTruco: ${p.truco || ''}`
      );
    else tutorPreguntar(`Explícame mejor "${p.titulo}" con un ejemplo real`);
  }
});

// ============================================================================
// Juegos
// ============================================================================
// Ids estables para guardar qué cartas fallas
for (const [tema, b] of Object.entries(BANCO)) {
  const p = tema.slice(0, 3).toLowerCase();
  b.pares.forEach((c, i) => {
    c.id = `${p}-p${i}`;
    c.tema = tema;
  });
  b.pares.forEach(c => {
    if (c.s && !c.a) c.senal = true;
  });
  (b.vf || []).forEach((c, i) => {
    c.id = `${p}-v${i}`;
    c.tema = tema;
  });
  (b.orden || []).forEach((c, i) => {
    c.id = `${p}-o${i}`;
    c.tema = tema;
  });
  prepararDGT(b.dgt, `${p}-d`, tema);
}
function prepararDGT(l, pre, tema) {
  (l || []).forEach((c, i) => Object.assign(c, { id: pre + i, tema, a: c.q, b: c.c, dgt: true }));
}
// Las preguntas de "Adivina" salen del banco escrito a mano, de las creadas por la IA y de las
// señales. Antes se generaban mezclando respuestas de otras tarjetas y quedaban opciones absurdas.
const poolQuiz = b => [...(b.dgt || []), ...(b.dgtIA || []), ...b.pares.filter(p => p.senal)];
const opcionesRonda = (c, fuente) =>
  c.dgt
    ? barajar([c, ...c.m.map((t, i) => ({ b: t, n: c.n?.[i] || '', id: c.id + '-m' + i }))])
    : opcionesDe(c, fuente);
const JTIPOS = {
  quiz: { n: 'Adivina', ico: '🤔', d: 'Preguntas tipo examen DGT' },
  super: { n: 'Supervivencia', ico: '❤️', d: '3 vidas: ¿hasta dónde llegas?' },
  senal: { n: '¿Cuál es la señal?', ico: '🚦', d: 'Elige el dibujo correcto' },
  unir: { n: 'Une', ico: '🔗', d: 'Empareja cada cosa con su respuesta' },
  vf: { n: 'Verdadero o falso', ico: '⚖️', d: 'Rápido, sin pensar mucho' },
  orden: { n: 'Ordena', ico: '🔢', d: 'Ponlo en el orden correcto' },
  mios: { n: 'Tus fallos', ico: '📚', d: 'Une tus preguntas con su respuesta' },
  memo: { n: 'Memoria', ico: '🃏', d: 'Da la vuelta y encuentra las parejas' },
  reloj: { n: 'Contrarreloj', ico: '⏱️', d: '60 segundos: todas las que puedas' },
  intruso: { n: 'El intruso', ico: '🕵️', d: '¿Qué señal no es del grupo?' },
  clasi: { n: 'Clasifica', ico: '🗂️', d: '¿De qué tipo es cada señal?' },
};

// ---- Estadísticas de los juegos ----
const jStats = () => {
  const s = jsonLS('juegosStats', null);
  return s && s.c ? s : { c: {}, p: [] };
};
let _js = null;
function jReg(id, ok) {
  _js = _js || jStats();
  const c = _js.c[id] || (_js.c[id] = [0, 0, 0]);
  c[ok ? 0 : 1]++;
  c[2] = Date.now();
}
function jGuardar() {
  if (_js) {
    ls.set('juegosStats', JSON.stringify(_js));
  }
}
function jCarta(id) {
  return (_js || jStats()).c[id] || [0, 0, 0];
}

// ---- Qué te toca: según tus fallos guardados y lo que fallas en los juegos ----
const opcionCorrecta = it => (it.opciones || []).find(o => o.letra === it.correcta)?.texto || '';
function misFallosTema(tema) {
  return fallosAnalizables().filter(i => (i.tema || 'Otros') === tema && i.pregunta && opcionCorrecta(i));
}
function pesoTemas() {
  const s = jStats(),
    out = {};
  for (const i of fallosAnalizables()) {
    const t = i.tema || 'Otros',
      o = out[t] || (out[t] = { t, guardados: 0, pracF: 0, juegoF: 0, juegoA: 0 });
    o.guardados += i.veces || 1;
    o.pracF += i.prac?.fallos || 0;
  }
  for (const [id, [a, f]] of Object.entries(s.c)) {
    const tema = Object.keys(BANCO).find(t => id.startsWith(t.slice(0, 3).toLowerCase() + '-'));
    if (!tema) continue;
    const o = out[tema] || (out[tema] = { t: tema, guardados: 0, pracF: 0, juegoF: 0, juegoA: 0 });
    o.juegoF += f;
    o.juegoA += a;
  }
  return Object.values(out)
    .map(o => ({ ...o, peso: o.guardados * 3 + o.pracF * 2 + o.juegoF }))
    .filter(o => o.peso > 0)
    .sort((a, b) => b.peso - a.peso);
}
// Peso de una tarjeta a la hora de sortear: más si la fallas en los juegos y más todavía si se
// parece a lo que fallas en los tests (se cruza con las palabras clave `k` de cada tarjeta).
function pesoCarta(c, textoFallos) {
  const [a, f] = jCarta(c.id);
  let w = 1 + f * 3 - Math.min(a, 6) * 0.3;
  if (Array.isArray(textoFallos) && c.k) {
    const b = textoFallos.reduce((s, x) => s + (c.k.test(x.t) ? x.w : 0), 0);
    if (b) w += Math.min(12, 3 + b * 1.5);
  }
  return Math.max(0.25, w);
}
// ---- Rotación: no se repite ninguna pregunta hasta haber salido todas las del tema ----
function vistasJ() {
  _js = _js || jStats();
  return _js.v || (_js.v = {});
}
function claveRot(tema, tipo) {
  const g = {
    quiz: 'q',
    super: 'q',
    reloj: 'q',
    vf: 'v',
    senal: 's',
    unir: 'p',
    memo: 'p',
    intruso: 'c',
    clasi: 'c',
    mios: 'm',
  }[tipo];
  return g && tema !== '__mix' ? `${tema}|${g}` : null;
}
function elegirRot(key, pool, n, peso, continuo) {
  if (!key) return elegirPonderado(pool, n, peso);
  const V = vistasJ();
  let vis = new Set(V[key] || []);
  let nuevas = pool.filter(c => !vis.has(c.id));
  // Partidas normales: si quedan pocas sin ver (menos de 3), empieza una vuelta nueva
  if (!continuo && nuevas.length < Math.min(3, n)) {
    V[key] = [];
    vis = new Set();
    nuevas = pool.slice();
    if (pool.length) toast('🔄 Ya has hecho todas las de este juego: empieza una vuelta nueva', 3500);
  }
  const viejas = pool.filter(c => vis.has(c.id));
  const a = elegirPonderado(nuevas, Math.min(n, nuevas.length), peso);
  if (!continuo) {
    if (a.length < n && a.length)
      toast(`📘 Te quedan ${a.length} sin ver: partida corta y después empieza otra vuelta`, 3500);
    return a;
  }
  return [...a, ...elegirPonderado(viejas, n - a.length, peso)]; // Supervivencia y Contrarreloj: primero las no vistas, luego el resto
}
function marcarVista(id) {
  const k = juego?.vkey;
  if (!k || !id) return;
  const V = vistasJ(),
    l = V[k] || (V[k] = []);
  if (!l.includes(id)) l.push(id);
}
function progresoRot(tema, g, pool) {
  const vis = new Set((jStats().v || {})[`${tema}|${g}`] || []);
  return pool.filter(c => vis.has(c.id)).length;
}
// Sorteo ponderado sin repetición (método de la ruleta): cada tarjeta tiene tantas papeletas
// como su peso, sale una, se quita y se repite. Las difíciles salen más, pero cualquiera puede salir.
function elegirPonderado(lista, n, peso) {
  const pool = lista.map(x => ({ x, w: peso(x) })),
    out = [];
  while (out.length < n && pool.length) {
    let r = Math.random() * pool.reduce((s, p) => s + p.w, 0),
      k = 0;
    while (k < pool.length - 1 && (r -= pool[k].w) > 0) k++;
    out.push(pool.splice(k, 1)[0].x);
  }
  return out;
}
// Tus fallos del tema con su peso: las que más veces has subido cuentan más
function textoFallosTema(tema) {
  tema = BANCO[tema]?.base || tema;
  return fallosAnalizables()
    .filter(i => (i.tema || 'Otros') === tema && i.pregunta)
    .map(i => ({
      t: norm(`${i.pregunta} ${(i.opciones || []).map(o => o.texto).join(' ')}`),
      w: (i.veces || 1) + (i.prac?.fallos || 0),
    }));
}
function juegosDe(tema) {
  const b = BANCO[tema],
    l = [];
  if (b) {
    if (poolQuiz(b).length >= 4) l.push('quiz');
    if (poolQuiz(b).length >= 6) l.push('super');
    if (b.pares.filter(p => p.senal).length >= 4) l.push('senal');
    if (b.pares.length >= 4) l.push('unir');
    if ((b.vf || []).length >= 3) l.push('vf');
    if (b.pares.length >= 6) l.push('memo');
    if (poolQuiz(b).length >= 4) l.push('reloj');
    if (!b.ia && b.pares.filter(p => CAT[p.s] && p.senal).length >= 8) l.push('intruso', 'clasi');
    if ((b.orden || []).length) l.push('orden');
  }
  if (misFallosTema(tema).length >= 3) l.push('mios');
  return l;
}

// ---- Crear una partida ----
let juego = null;
function opcionesDe(c, pares, n = 3) {
  const otras = barajar(pares.filter(p => p !== c && p.b !== c.b && (!c.g || p.g === c.g)));
  const resto = barajar(pares.filter(p => p !== c && p.b !== c.b && !otras.includes(p)));
  const vistos = new Set([c.b]),
    out = [c];
  for (const p of otras.concat(resto)) {
    if (out.length >= n) break;
    if (!vistos.has(p.b)) {
      vistos.add(p.b);
      out.push(p);
    }
  }
  return barajar(out);
}
function nuevaPartida(tema, tipo, soloIds) {
  _js = jStats();
  const b = BANCO[tema],
    tf = tema === '__mix' ? [] : textoFallosTema(tema),
    vk = soloIds ? null : claveRot(tema, tipo);
  let rondas = [];
  if (tipo === 'quiz' || tipo === 'senal' || tipo === 'super') {
    const base =
      tema === '__mix' ? cartasMix() : tipo === 'senal' ? b.pares.filter(p => p.senal) : poolQuiz(b);
    const pool = soloIds ? base.filter(c => soloIds.includes(c.id)) : base;
    const cartas = elegirRot(
      vk,
      pool,
      tipo === 'super' ? pool.length : Math.min(10, pool.length),
      c => pesoCarta(c, tf),
      tipo === 'super'
    );
    rondas = cartas.map(c => {
      const fuente = tipo === 'senal' ? BANCO[c.tema].pares.filter(p => p.senal) : BANCO[c.tema].pares;
      return { c, ops: tipo === 'senal' ? opcionesDe(c, fuente) : opcionesRonda(c, fuente) };
    });
  } else if (tipo === 'vf') {
    const pool = soloIds ? b.vf.filter(c => soloIds.includes(c.id)) : b.vf;
    rondas = elegirRot(vk, pool, Math.min(8, pool.length), c => pesoCarta(c, tf)).map(c => ({ c }));
  } else if (tipo === 'unir' || tipo === 'mios') {
    let base =
      tipo === 'mios'
        ? barajar(misFallosTema(tema)).map(i => ({
            id: 'm-' + i.id,
            a: i.pregunta.length > 110 ? i.pregunta.slice(0, 107) + '…' : i.pregunta,
            b: opcionCorrecta(i),
            tema,
            e: [limpiarIA(i.explicacion || ''), i.nota ? 'Truco: ' + limpiarIA(i.nota) : '']
              .filter(Boolean)
              .join(' '),
          }))
        : b.pares;
    if (soloIds) base = base.filter(c => soloIds.includes(c.id));
    const cartas = elegirRot(vk, base, Math.min(tipo === 'mios' ? 8 : 12, base.length), c =>
      pesoCarta(c, tf)
    );
    const usados = new Set(),
      limpias = cartas.filter(c => !usados.has(c.b) && usados.add(c.b));
    const porRonda = tipo === 'mios' ? 3 : 4;
    for (let i = 0; i < limpias.length; i += porRonda) {
      const g = limpias.slice(i, i + porRonda);
      if (g.length < 2) {
        if (rondas.length) rondas[rondas.length - 1].cs.push(...g);
        continue;
      }
      rondas.push({ cs: g, der: barajar(g.map((_, k) => k)), hechas: [], malas: new Set(), sel: null });
    }
    rondas.forEach(r => {
      if (r.der.length !== r.cs.length) r.der = barajar(r.cs.map((_, k) => k));
    });
  } else if (tipo === 'memo') {
    const cartas = elegirRot(vk, b.pares, Math.min(6, b.pares.length), c => pesoCarta(c, tf));
    const usados = new Set(),
      pares = cartas.filter(c => !usados.has(c.b) && usados.add(c.b));
    rondas = [
      {
        pares,
        cartas: barajar(
          pares.flatMap((_, p) => [
            { p, l: 'a' },
            { p, l: 'b' },
          ])
        ),
        abiertas: [],
        hechas: new Set(),
        malas: new Set(),
        intentos: 0,
      },
    ];
  } else if (tipo === 'reloj') {
    const pq = poolQuiz(b),
      q = elegirRot(vk, pq, pq.length, c => pesoCarta(c, tf), true).map(c => ({
        c,
        ops: opcionesRonda(c, b.pares),
      }));
    const v = (b.vf || []).map(c => ({ c, v: true }));
    rondas = barajar([...q, ...q.map(x => ({ c: x.c, ops: opcionesRonda(x.c, b.pares) })), ...v]).slice(
      0,
      60
    );
  } else if (tipo === 'intruso' || tipo === 'clasi') {
    const sen = b.pares.filter(p => CAT[p.s] && p.senal);
    if (tipo === 'clasi')
      rondas = elegirRot(vk, sen, Math.min(10, sen.length), c => pesoCarta(c, tf)).map(c => ({ c }));
    else
      for (let n = 0; n < 8; n++) {
        const cats = CATS.filter(ct => sen.filter(c => CAT[c.s] === ct).length >= 3),
          cat = cats[(Math.random() * cats.length) | 0];
        const intr = elegirRot(
          vk,
          sen.filter(c => CAT[c.s] !== cat && !rondas.some(x => x.c === c)),
          1,
          c => pesoCarta(c, tf),
          true
        )[0];
        rondas.push({
          c: intr,
          cat,
          ops: barajar([intr, ...barajar(sen.filter(c => CAT[c.s] === cat)).slice(0, 3)]),
        });
      }
  } else if (tipo === 'orden') {
    rondas = b.orden.map(c => ({ c, mezcla: barajar(c.items.map((_, k) => k)), puestos: [], errores: 0 }));
  }
  if (!rondas.length) return toast('No hay suficientes tarjetas para este juego');
  pararReloj();
  juego = {
    tema,
    tipo,
    rondas,
    i: 0,
    ok: 0,
    mal: 0,
    fallados: [],
    resp: null,
    fin: false,
    vidas: tipo === 'super' ? 3 : null,
    vkey: vk,
  };
  if (tipo === 'reloj') {
    const j = juego;
    j.hasta = Date.now() + 60000;
    relojTimer = setInterval(() => {
      const left = Math.ceil((j.hasta - Date.now()) / 1000),
        el = $('#jrel');
      if (el) {
        el.textContent = Math.max(0, left);
        el.parentElement.classList.toggle('poco', left <= 10);
      }
      if (left <= 0) {
        terminarPartida(j);
        if (juego === j && document.body.dataset.v === 'juegos') pintarJuego();
      }
    }, 250);
  }
  pintarJuego();
  window.scrollTo({ top: 0 });
}
function cartasMix() {
  const s = jStats(),
    todas = Object.values(BANCO).flatMap(b => [
      ...(b.dgt || []),
      ...(b.dgtIA || []),
      ...b.pares.filter(p => p.senal),
    ]);
  const malas = todas.filter(c => (s.c[c.id] || [0, 0])[1] > 0);
  return malas.length >= 4 ? malas : todas;
}

// ---- La IA analiza tus fallos y te prepara juegos nuevos de esos temas ----
const juegosIA = () => jsonLS('juegosIA', null);
function cargarJuegosIA() {
  for (const k of Object.keys(BANCO)) if (BANCO[k].ia) delete BANCO[k];
  const d = juegosIA();
  if (!d?.temas) return;
  const pre = 'ia' + (d.fecha || 0).toString(36).slice(-5);
  d.temas.forEach((t, ti) => {
    const clave = '🤖 ' + t.tema;
    BANCO[clave] = {
      ia: true,
      base: t.tema,
      ico: BANCO[t.tema]?.ico || '📚',
      por_que: t.por_que,
      pares: t.pares,
      vf: t.vf,
      dgt: t.preguntas || [],
    };
    prepararDGT(BANCO[clave].dgt, `${pre}-${ti}-d`, clave);
    t.pares.forEach((c, i) => {
      c.id = `${pre}-${ti}-p${i}`;
      c.tema = clave;
    });
    t.vf.forEach((c, i) => {
      c.id = `${pre}-${ti}-v${i}`;
      c.tema = clave;
    });
  });
}
let iaJuegosCargando = false;
async function pedirJuegosIA() {
  if (iaJuegosCargando) return;
  if (!getKey()) {
    abrirAjustes();
    return toast('Pon tu API key de Gemini para que la IA te prepare juegos', 4000);
  }
  const fallos = fallosAnalizables();
  const s = jStats(),
    todas = Object.values(BANCO)
      .filter(b => !b.ia)
      .flatMap(b => [...b.pares, ...(b.vf || [])]);
  const malasJuego = todas
    .map(c => ({ c, f: (s.c[c.id] || [0, 0])[1], a: (s.c[c.id] || [0, 0])[0] }))
    .filter(x => x.f > 0)
    .sort((x, y) => y.f - x.f)
    .slice(0, 15);
  if (!fallos.length && !malasJuego.length)
    return toast('Aún no hay fallos que analizar: sube algún fallo o juega un poco primero', 4500);
  iaJuegosCargando = true;
  pintarListaJuegos();
  const lista = fallos
    .slice()
    .sort((a, b) => vecesFallo(b) - vecesFallo(a))
    .slice(0, 45)
    .map(
      i =>
        `- [${i.tema || 'Otros'}] ${i.pregunta} → correcta: ${opcionCorrecta(i)}${i.tipo_error ? ` (error: ${i.tipo_error})` : ''}${(i.veces || 1) > 1 ? ` · la ha fallado ${i.veces} veces en sus tests` : ''}${i.prac?.fallos ? ` · fallada ${i.prac.fallos} veces al practicar` : ''}`
    )
    .join('\n');
  const juegoTxt = malasJuego
    .map(
      x =>
        `- [${x.c.tema}] ${x.c.a || x.c.t || 'señal'} → ${x.c.b ?? (x.c.v ? 'verdadero' : 'falso')} (fallada ${x.f}, acertada ${x.a})`
    )
    .join('\n');
  const senales = BANCO['Señales'].pares
    .map(p => `${p.s}: ${p.b}`)
    .concat([
      'amacont: línea amarilla continua junto al bordillo',
      'amadisc: línea amarilla discontinua junto al bordillo',
      'pasillo2: pasillo de emergencia con 2 carriles',
      'pasillo3: pasillo de emergencia con 3 carriles',
      'cruce: cruce sin señalizar con un coche por tu derecha',
      'v16: baliza V-16',
    ])
    .join('\n');
  const normativa = PROMPT.slice(PROMPT.indexOf('NORMATIVA VIGENTE'));
  try {
    const o = await geminiJSON(
      [
        {
          text: `Eres profesor de autoescuela en España (examen teórico DGT del permiso B). Analiza los fallos de este alumno y prepárale juegos para mejorar.

FALLOS GUARDADOS DEL ALUMNO:
${lista || '(ninguno)'}

LO QUE MÁS FALLA EN LOS JUEGOS:
${juegoTxt || '(nada aún)'}

Elige los 2 o 3 TEMAS donde más falla (de: ${TEMAS.filter(t => t !== 'Otros').join(', ')}) y crea preguntas NUEVAS sobre TODO ese tema, no solo sobre las preguntas que ha fallado: cubre los conceptos que más caen en el examen de ese tema y que se suelen confundir con lo que él falla (por ejemplo, si falla señales, pregunta por muchas señales distintas, no solo las que ya falló). No copies sus preguntas.
Para cada tema:
- "pares": 10 tarjetas {"a": pregunta redactada EXACTAMENTE con el estilo del examen teórico de la DGT (formal, de usted, completa y terminada en "?", p. ej. "¿Cuál es la velocidad máxima a la que puede circular un turismo por una autovía?" o "Si circula por… , ¿qué debe hacer?"), "b": respuesta correcta redactada como una opción de examen DGT (frase formal, concreta, máx. 15 palabras, terminada en punto; todas distintas entre sí y con un estilo parecido para que sirvan también como opciones incorrectas de otras preguntas), "e": explicación sencilla de POR QUÉ es así, como a un amigo (1-2 frases, con un truco si lo hay), "senal": clave de dibujo opcional}
- "preguntas": 10 preguntas tipo test DGT de DIFICULTAD ALTA {"q": enunciado como en el examen, casi siempre una situación concreta con algún detalle que cambia la respuesta ("Circula por una vía urbana de un solo carril por sentido y…, ¿…?"), "c": opción correcta, "m": [2 opciones INCORRECTAS], "e": explicación de la correcta (2-3 frases: qué dice la norma, por qué se aplica en esta situación y un ejemplo), "n": [por qué es incorrecta cada opción de "m", en el mismo orden, diciendo con qué se confunde], "truco": regla corta para no volver a fallarla (máx. 20 palabras), "senal": opcional}
  REGLAS PARA LAS OPCIONES (muy importante):
  · Las 3 opciones tratan EXACTAMENTE del mismo asunto que la pregunta (si pregunta por luces, las 3 hablan de luces), con la misma estructura y longitud parecida.
  · Las incorrectas deben ser trampas típicas de la DGT: la norma antigua (antes de 2019/2022/2026), la norma de otro tipo de vía o vehículo, un número cercano (90/100, 0,25/0,15, 1/1,5 m), confundir parada/estacionamiento/detención, quitar o añadir "siempre"/"solo"/"salvo"...
  · Prohibido que una opción sea absurda, de otro tema o se descarte por sentido común. Un alumno que no se sepa la norma debe dudar.
  · Antes de responder, comprueba que la correcta es la única válida y que ninguna incorrecta es también cierta.
- "vf": 6 afirmaciones {"t": afirmación redactada con el estilo formal de la DGT (de usted), "v": true o false (mezcla ambas), "e": por qué (1-2 frases), "senal": opcional}
Si una tarjeta trata de una señal o situación que se puede dibujar, pon en "senal" UNA de estas claves (si no, déjalo vacío). Si usas una clave, la pregunta debe tener sentido viendo ese dibujo:
${senales}

Todo debe ser correcto según la normativa española vigente hoy. Si no estás seguro de un dato, no lo uses.
${normativa}

Responde SOLO con JSON:
{"analisis": "2-3 frases: qué falla más este alumno y en qué debe fijarse", "temas": [{"tema": "...", "por_que": "1 frase: por qué este tema", "pares": [...], "vf": [...]}]}`,
        },
      ],
      0.5
    );
    const limpia = x => limpiarIA(String(x || '')).slice(0, 300);
    const temas = (o.temas || [])
      .map(t => ({
        tema: TEMAS.includes(t.tema) ? t.tema : 'Otros',
        por_que: limpia(t.por_que),
        pares: (t.pares || [])
          .filter(c => c.a && c.b)
          .map(c => ({
            a: limpia(c.a),
            b: limpia(c.b),
            e: limpia(c.e),
            ...(SG[c.senal] ? { s: c.senal } : {}),
          }))
          .filter((c, i, arr) => arr.findIndex(x => x.b === c.b) === i),
        preguntas: (t.preguntas || [])
          .filter(c => c.q && c.c && Array.isArray(c.m) && c.m.length >= 2 && !c.m.includes(c.c))
          .map(c => ({
            q: limpia(c.q),
            c: limpia(c.c),
            m: c.m.slice(0, 2).map(limpia),
            e: limpia(c.e),
            n: (c.n || []).slice(0, 2).map(limpia),
            ...(c.truco ? { truco: limpia(c.truco) } : {}),
            ...(SG[c.senal] ? { s: c.senal } : {}),
          })),
        vf: (t.vf || [])
          .filter(c => c.t && typeof c.v !== 'undefined')
          .map(c => ({
            t: limpia(c.t),
            v: c.v === true || c.v === 'true',
            e: limpia(c.e),
            ...(SG[c.senal] ? { s: c.senal } : {}),
          })),
      }))
      .filter(t => t.preguntas.length >= 4 || t.pares.length >= 4 || t.vf.length >= 3);
    if (!temas.length) throw new Error('La IA no devolvió juegos válidos, prueba otra vez');
    ls.set('juegosIA', JSON.stringify({ fecha: Date.now(), analisis: limpia(o.analisis), temas }));
    cargarJuegosIA();
    toast('🤖 Juegos preparados según tus fallos');
    if (document.hidden) avisar('🤖 Tus juegos están listos', temas.map(t => t.tema).join(', '));
  } catch (e) {
    toast('No se pudieron preparar: ' + e.message, 6000);
  }
  iaJuegosCargando = false;
  if (!juego && document.body.dataset.v === 'juegos') pintarListaJuegos();
}
function bloqueIA() {
  const d = juegosIA();
  const btn = iaJuegosCargando
    ? `<button class="btn big" disabled><span class="spin" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>La IA está analizando tus fallos…</button>`
    : `<button class="btn ${d ? '' : 'primary'} big" data-jia="1">🤖 ${d ? 'Volver a analizar mis fallos' : 'Que la IA analice mis fallos y me prepare juegos'}</button>`;
  if (!d?.temas)
    return `<div class="jia">${btn}<small>Gemini mira qué fallas y crea preguntas nuevas de esos temas (de todo el tema, no solo las que fallaste), con explicación de cada respuesta.</small></div>`;
  const temas = Object.keys(BANCO).filter(k => BANCO[k].ia);
  const antiguos = temas.some(k => (BANCO[k].dgt || []).length < 4);
  return `<div class="jia">
    <div class="jiah"><b>🤖 Preparado por la IA</b><small>${new Date(d.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</small></div>
    ${d.analisis ? `<p class="jian">${esc(d.analisis)}</p>` : ''}
    ${antiguos ? `<div class="aviso warn"><b>⚠️ Estos juegos son de una versión anterior</b><span>No tienen preguntas tipo examen. Pulsa «Volver a analizar mis fallos» para que la IA te prepare preguntas tipo DGT difíciles, con la explicación de cada opción.</span></div>` : ''}
    <small class="iawarn mini">⚠️ Estas preguntas las ha creado una IA: no son 100% seguras y alguna puede tener errores. Si una no te cuadra, compruébala en AEOL.</small>
    ${temas
      .map(
        k =>
          `<div class="jtema top ia"><div class="jth"><span class="jico">${BANCO[k].ico}</span><div><b>${esc(BANCO[k].base)}</b><small>${esc(BANCO[k].por_que || '')}</small></div></div><div class="jbtns">${juegosDe(
            k
          )
            .map(
              tp =>
                `<button class="jbtn" data-jt="${esc(k)}" data-jg="${tp}"><span>${JTIPOS[tp].ico}</span><b>${JTIPOS[tp].n}</b><small>${JTIPOS[tp].d}</small></button>`
            )
            .join('')}</div></div>`
      )
      .join('')}
    ${btn}</div>`;
}
cargarJuegosIA();
// ---- Preguntas tipo DGT creadas por la IA para cada tema (se guardan y entran en la rotación) ----
const dgtIA = () => jsonLS('dgtIA', {}) || {};
function cargarDgtIA() {
  const d = dgtIA();
  for (const [tema, b] of Object.entries(BANCO)) {
    if (b.ia) continue;
    b.dgtIA = (d[tema] || []).map(c => Object.assign(c, { tema, a: c.q, b: c.c, dgt: true, iaGen: true }));
  }
}
const genCargando = new Set();
function largoDelata(c) {
  // la correcta mucho más larga o más corta que las incorrectas: se adivina sin saber
  const L = c.c.length,
    ms = c.m.map(x => x.length);
  return L > Math.max(...ms) * 1.7 + 8 || L * 2.2 + 8 < Math.min(...ms);
}
async function generarPreguntasIA(tema) {
  if (genCargando.has(tema)) return;
  if (!getKey()) {
    abrirAjustes();
    return toast('Pon tu API key de Gemini en ⚙️ para crear preguntas', 4000);
  }
  if (!hayIA()) return toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}`, 4000);
  const b = BANCO[tema];
  if (!b) return;
  genCargando.add(tema);
  if (!juego) pintarListaJuegos();
  const ejemplos = barajar([...(b.dgt || [])].filter(c => !c.s))
    .slice(0, 4)
    .map(c => JSON.stringify({ q: c.q, c: c.c, m: c.m, e: c.e, n: c.n }));
  const yaHay = [...(b.dgt || []), ...(b.dgtIA || [])]
    .map(c => '- ' + c.q)
    .slice(-80)
    .join('\n');
  const misF = fallosAnalizables()
    .filter(i => (i.tema || 'Otros') === tema && i.pregunta)
    .sort((x, y) => vecesFallo(y) - vecesFallo(x))
    .slice(0, 15)
    .map(
      i => `- ${i.pregunta} → ${opcionCorrecta(i)}${(i.veces || 1) > 1 ? ` (fallada ${i.veces} veces)` : ''}`
    )
    .join('\n');
  const normativa = PROMPT.slice(PROMPT.indexOf('NORMATIVA VIGENTE'));
  try {
    const o = await geminiJSON(
      [
        {
          text: `Eres examinador de la DGT y redactas preguntas para el examen teórico del permiso B en España. Crea 12 preguntas NUEVAS y DIFÍCILES del tema "${tema}".

NIVEL DE DIFICULTAD: igual o más difícil que estos ejemplos reales del banco (fíjate en cómo las opciones falsas son trampas creíbles):
${ejemplos.join('\n')}

${misF ? `El alumno falla sobre todo estas preguntas; crea preguntas DISTINTAS que trabajen los mismos conceptos y los que se suelen confundir con ellos:\n${misF}\n` : ''}
NO repitas ni reformules estas preguntas que ya tiene:
${yaHay}

CÓMO DEBEN SER:
- Enunciado formal (de usted), casi siempre una situación concreta con un detalle que cambia la respuesta (tipo de vía, vehículo, número de carriles, si se baja del coche, si hay señal o agente, si es novel…).
- 3 opciones del MISMO asunto, misma estructura y longitud parecida. La correcta NO debe ser la más larga ni la más completa.
- Las 2 incorrectas son trampas típicas: la norma antigua (antes de 2019, 2022 o 2026), la de otro tipo de vía o vehículo, un número cercano (90/100, 0,25/0,15, 1/1,5 m, 100/150 m), parada/estacionamiento/detención, añadir o quitar "siempre", "solo", "salvo", "en ningún caso".
- PROHIBIDO: opciones absurdas, de otro tema, que se descarten por sentido común, "todas son correctas", o preguntas de cultura general.
- Solo datos que sepas con seguridad según la normativa vigente hoy. Si dudas de un dato, no hagas esa pregunta.
${normativa}

Responde SOLO con JSON: {"preguntas":[{"q":"enunciado","c":"opción correcta","m":["incorrecta 1","incorrecta 2"],"e":"explicación: qué dice la norma, por qué se aplica aquí y un ejemplo (2-3 frases)","n":["por qué es incorrecta la 1 y con qué se confunde","por qué es incorrecta la 2 y con qué se confunde"],"truco":"regla corta para no fallarla (máx. 20 palabras)"}]}`,
        },
      ],
      0.8
    );
    const limpia = x => limpiarIA(String(x || '')).slice(0, 320);
    let lista = (o.preguntas || [])
      .filter(c => c.q && c.c && Array.isArray(c.m) && c.m.length >= 2)
      .map(c => ({
        q: limpia(c.q),
        c: limpia(c.c),
        m: c.m.slice(0, 2).map(limpia),
        e: limpia(c.e),
        n: (c.n || []).slice(0, 2).map(limpia),
        truco: limpia(c.truco),
      }))
      .filter(c => !c.m.includes(c.c) && c.m[0] !== c.m[1] && !largoDelata(c));
    if (!lista.length) throw new Error('No salieron preguntas válidas, prueba otra vez');
    // Segunda pasada: otro examinador revisa cada pregunta y descarta las fáciles o dudosas
    let revisadas = lista;
    try {
      const rv = await geminiJSON(
        [
          {
            text: `Eres un revisor muy exigente de preguntas del examen teórico de la DGT (permiso B, España, normativa vigente hoy, incluida la reforma de 2026).
Revisa cada pregunta. Para cada una indica:
- "ok": true solo si la opción marcada como correcta es correcta según la normativa vigente y ninguna de las incorrectas es también correcta.
- "dificultad": 1 (se adivina por sentido común o una opción es absurda) a 5 (hay que saberse bien la norma; las trampas son muy creíbles).
- "problema": breve, si lo hay.
${normativa}

Preguntas:
${lista.map((c, i) => `${i}. ${c.q}\n   Correcta: ${c.c}\n   Incorrectas: ${c.m.join(' | ')}`).join('\n')}

Responde SOLO con JSON: {"revision":[{"i":0,"ok":true,"dificultad":4,"problema":""}]}`,
          },
        ],
        0.2
      );
      const r = new Map((rv.revision || []).map(x => [+x.i, x]));
      revisadas = lista.filter((c, i) => {
        const x = r.get(i);
        return x && x.ok === true && (+x.dificultad || 0) >= 3;
      });
    } catch (e) {
      if (e.cuota) throw e; /* si la revisión falla, se quedan las que pasaron el filtro local */
    }
    if (!revisadas.length)
      throw new Error('El revisor descartó todas por fáciles o dudosas; prueba otra vez');
    const d = dgtIA(),
      l = d[tema] || (d[tema] = []);
    const p = tema.slice(0, 3).toLowerCase(),
      base = Date.now().toString(36);
    const vistos = new Set([...(b.dgt || []), ...l].map(c => norm(c.q)));
    let n = 0;
    for (const c of revisadas) {
      if (vistos.has(norm(c.q))) continue;
      vistos.add(norm(c.q));
      l.push({ ...c, id: `${p}-g${base}${n}` });
      n++;
    }
    d[tema] = l.slice(-150);
    ls.set('dgtIA', JSON.stringify(d));
    cargarDgtIA();
    toast(
      `🤖 ${n} pregunta${n !== 1 ? 's' : ''} nueva${n !== 1 ? 's' : ''} de ${tema}${lista.length - revisadas.length > 0 ? ` (descartadas ${lista.length - revisadas.length} por fáciles o dudosas)` : ''}`,
      5000
    );
    if (document.hidden) avisar('🤖 Preguntas nuevas listas', `${n} de ${tema}`);
  } catch (e) {
    if (e.cuota) marcarSinCuota(e.cuota);
    else toast('No se pudieron crear: ' + e.message, 5000);
  }
  genCargando.delete(tema);
  if (!juego && document.body.dataset.v === 'juegos') pintarListaJuegos();
}
async function quitarPreguntaIA(c) {
  const d = dgtIA(),
    t = c.tema;
  d[t] = (d[t] || []).filter(x => x.id !== c.id);
  ls.set('dgtIA', JSON.stringify(d));
  cargarDgtIA();
  toast('🗑️ Pregunta eliminada; no volverá a salir');
}
cargarDgtIA();

// ---- Pintar ----
function renderJuegos() {
  if (juego) return pintarJuego();
  pintarListaJuegos();
}
function pintarListaJuegos() {
  const el = $('#vJuegos'),
    pt = pesoTemas(),
    s = jStats();
  const conJuegos = pt.filter(o => juegosDe(o.t).length).slice(0, 3);
  const pctJ = t => {
    let a = 0,
      f = 0;
    for (const [id, v] of Object.entries(s.c))
      if (id.startsWith(t.slice(0, 3).toLowerCase() + '-')) {
        a += v[0];
        f += v[1];
      }
    return a + f ? Math.round((a / (a + f)) * 100) : null;
  };
  const botones = t =>
    juegosDe(t)
      .map(
        tp =>
          `<button class="jbtn" data-jt="${esc(t)}" data-jg="${tp}"><span>${JTIPOS[tp].ico}</span><b>${JTIPOS[tp].n}</b><small>${JTIPOS[tp].d}</small></button>`
      )
      .join('') +
    (BANCO[t]?.ia
      ? ''
      : genCargando.has(t)
        ? `<button class="jbtn gen" disabled><span><span class="spin" style="display:inline-block;width:16px;height:16px"></span></span><b>Creando preguntas…</b><small>Gemini las escribe y otro revisor descarta las fáciles</small></button>`
        : `<button class="jbtn gen" data-jgen="${esc(t)}"><span>🤖</span><b>+ Preguntas con IA</b><small>${(BANCO[t].dgtIA || []).length ? `Tienes ${BANCO[t].dgtIA.length} creadas · crear más` : 'Crea preguntas difíciles nuevas'}</small></button>`);
  const motivo = o =>
    [
      o.guardados ? `${o.guardados} fallo${o.guardados > 1 ? 's' : ''} en tus tests` : '',
      o.pracF ? `${o.pracF} al practicar` : '',
      o.juegoF ? `${o.juegoF} en juegos` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  const malas = Object.values(BANCO)
    .flatMap(b => b.pares)
    .filter(c => (s.c[c.id] || [0, 0])[1] > (s.c[c.id] || [0, 0])[0]);
  const prog = t => {
    const b = BANCO[t];
    if (!b) return '';
    const pq = poolQuiz(b),
      n = progresoRot(t, 'q', pq);
    return ` · 📘 ${n}/${pq.length} preguntas vistas`;
  };
  const paraTi = conJuegos.length
    ? conJuegos
        .map(o => {
          const p = pctJ(o.t);
          return `<div class="jtema top"><div class="jth"><span class="jico">${BANCO[o.t]?.ico || '📚'}</span><div><b>${esc(o.t)}</b><small>${esc(motivo(o))}${p !== null ? ` · aciertas el ${p}% en juegos` : ''}${prog(o.t)}</small></div></div><div class="jbtns">${botones(o.t)}</div></div>`;
        })
        .join('')
    : `<p class="sub" style="margin:0">Cuando tengas fallos guardados o hayas jugado un poco, aquí te salen primero los juegos de lo que más fallas. Mientras, prueba los de abajo.</p>`;
  const comp = Object.keys(BANCO)
    .filter(t => !BANCO[t].ia && !conJuegos.some(o => o.t === t))
    .map(t => {
      const p = pctJ(t);
      return `<details class="jtema"><summary class="jth"><span class="jico">${BANCO[t].ico}</span><div><b>${esc(t)}</b><small>${juegosDe(t).length} juegos${p !== null ? ` · aciertas el ${p}%` : ''}${prog(t)}</small></div><span class="jchev">›</span></summary><div class="jbtns">${botones(t)}</div></details>`;
    })
    .join('');
  el.innerHTML = `
    <div class="panel">
      <h2>🎯 Para ti</h2>
      <p class="sub">Juegos de lo que más fallas. Las preguntas son de <b>todo el tema</b>, no solo de las que fallaste, aunque salen más las que se parecen a tus fallos y las que sueles fallar al jugar. Cada respuesta trae su explicación.</p>
      ${bloqueIA()}
      ${paraTi}
      ${malas.length >= 3 ? `<button class="btn primary big" data-jt="__mix" data-jg="quiz" style="margin-top:12px">🔁 Repasar lo que más fallas en los juegos (${malas.length})</button>` : ''}
    </div>
    <div class="panel">
      <h2>🧩 Juegos complementarios</h2>
      <p class="sub">Todos los temas, aunque no sean los que más fallas.</p>
      ${comp || '<p class="sub" style="margin:0">Ya tienes todos los temas arriba.</p>'}
    </div>`;
}
function cabeceraJuego() {
  const j = juego,
    n = j.rondas.length,
    t = j.tema === '__mix' ? 'Lo que más fallas' : j.tema;
  return `<div class="jtop"><button class="icon-btn" data-j="salir" title="Salir">✕</button><div class="jtit"><b>${JTIPOS[j.tipo].ico} ${JTIPOS[j.tipo].n}</b><small>${esc(t)}</small></div><div class="jmarc">${j.vidas != null ? `<span class="m-vidas">${'❤️'.repeat(Math.max(0, j.vidas))}${'🤍'.repeat(3 - Math.max(0, j.vidas))}</span>` : `<span class="m-ok">✅ ${j.ok}</span><span class="m-bad">❌ ${j.mal}</span>`}</div></div>
    ${j.vidas != null ? `<p class="sub" style="margin:0">Pregunta ${Math.min(j.i + 1, n)} de ${n} · aciertos: ${j.ok}</p>` : `<div class="jprog"><i style="width:${Math.round(((j.fin ? n : j.i) / n) * 100)}%"></i></div>`}`;
}
function caraCarta(c, grande) {
  const d = c.s ? senalSVG(c.s, grande ? 'sg big' : 'sg') : '';
  return c.a ? `<div class="jcara">${d}<span class="jtxt">${esc(c.a)}</span></div>` : d;
}
// ---- Reglas para recordar (salen en cada explicación) ----
const GREGLA = {
  Señales: {
    pri: 'Prioridad: el triángulo invertido (ceda) y el octógono (STOP) te hacen ceder; el rombo amarillo te da preferencia.',
    est: 'Estrechamientos: redonda = cedes tú; cuadrada azul = pasas tú. La flecha roja siempre es la que cede.',
    pro: 'Círculo con borde rojo = prohíbe o limita algo.',
    vel: 'Velocidad: redonda roja = máxima obligatoria; redonda azul = mínima obligatoria; cuadrada azul = solo aconseja.',
    par: 'Una barra = no estacionar; aspa = ni parar ni estacionar; rayas negras = se acaba la prohibición.',
    obl: 'Círculo azul = obligación; cuadrado azul = indicación (te informa).',
    pel: 'Triángulo con borde rojo = peligro: avisa de algo que viene más adelante.',
    bal: 'Balizas: 3 franjas = 200 m, 2 = 150 m, 1 = 100 m (de 50 en 50).',
  },
  Velocidad: {
    kmh: 'Turismos: 120 autopista/autovía · 90 convencional · ciudad 50 (2+ carriles por sentido), 30 (1 carril) y 20 (plataforma única).',
    del: 'Es delito ir más de 60 km/h por encima en ciudad o más de 80 km/h fuera.',
    reg: 'Mínima: la mitad del límite. Para adelantar, nunca por encima del límite.',
  },
  'Alcohol y drogas': {
    aire: 'Aire: 0,25 general · 0,15 noveles y profesionales · más de 0,60 es delito.',
    sangre: 'Sangre = el doble que en aire: 0,5 general · 0,3 noveles · más de 1,2 delito.',
  },
  Documentación: {
    pt: 'Puntos: 8 al empezar → 12 tras 2 años sin perder → máximo 15.',
    itv: 'ITV del turismo: primera a los 4 años, cada 2 hasta los 10, luego cada año.',
  },
  'Seguridad vial': {
    pas: 'Pasillo de emergencia: el carril izquierdo se va a la izquierda; todos los demás, a la derecha.',
  },
};
const REGLA_TEMA = {
  Señales:
    'Triángulo = peligro · círculo con borde rojo = prohibición · círculo azul = obligación · cuadrado azul = indicación.',
  Prioridad:
    'Se obedece: agentes > señalización circunstancial > semáforos > señales verticales > marcas viales. Si no hay nada, pasa el de la derecha.',
  Adelantamientos: 'Por la izquierda, sin pasar del límite y nunca donde no veas lo que viene de frente.',
  Alumbrado: 'Ver y que te vean, sin deslumbrar a nadie.',
  Estacionamiento:
    'Parar = máximo 2 min sin bajarse. Línea amarilla continua = nada; discontinua = parar sí, estacionar no.',
  'Primeros auxilios': 'P.A.S.: Proteger, Avisar (112) y Socorrer. No muevas al herido salvo peligro.',
  Maniobras: 'Marcha atrás: máximo 15 m, sin invadir cruces y nunca en autopista o autovía.',
  Mecánica: 'Neumáticos: mínimo 1,6 mm de dibujo y la presión, en frío.',
  'Seguridad vial': 'Móvil en la mano: 6 puntos. Sin cinturón: 4. Distancia: al menos 2 segundos.',
};
const reglaDe = c => {
  if (c.truco) return c.truco;
  const t = BANCO[c.tema]?.base || c.tema;
  if (c.g && GREGLA[t]?.[c.g]) return GREGLA[t][c.g];
  if (c.dgt || BANCO[c.tema]?.ia) return c.s && CAT[c.s] ? REGLA_TEMA['Señales'] : '';
  return REGLA_TEMA[t] || '';
};
// Tipo de cada señal (para "Clasifica" y "El intruso")
const CAT = {
  ceda: 'Prioridad',
  stop: 'Prioridad',
  prio: 'Prioridad',
  finprio: 'Prioridad',
  r5: 'Prioridad',
  r6: 'Prioridad',
  dirprohib: 'Prohibición',
  circprohib: 'Prohibición',
  vmax50: 'Prohibición',
  noadel: 'Prohibición',
  noest: 'Prohibición',
  noparar: 'Prohibición',
  nogirizq: 'Prohibición',
  nocambio: 'Prohibición',
  oblig: 'Obligación',
  glorieta: 'Obligación',
  vmin60: 'Obligación',
  inter: 'Peligro',
  semaf: 'Peligro',
  peat: 'Peligro',
  curva: 'Peligro',
  estrecha: 'Peligro',
  vacons: 'Indicación',
  pasopeat: 'Indicación',
};
const CATREGLA = {
  Peligro: 'triángulo blanco con borde rojo: avisa de un peligro más adelante',
  Prohibición: 'círculo con borde rojo (o disco rojo): prohíbe o limita algo',
  Obligación: 'círculo azul: te obliga a hacer algo',
  Prioridad:
    'formas especiales (triángulo invertido, octógono, rombo) o las de estrechamiento: dicen quién pasa primero',
  Indicación: 'cuadrado o rectángulo azul: te informa o aconseja, no obliga',
};
const CATS = Object.keys(CATREGLA);
const CATICO = { Peligro: '⚠️', Prohibición: '⛔', Obligación: '🔵', Prioridad: '🔶', Indicación: '🟦' };

// ---- Explicaciones ----
const etiq = c =>
  c.a
    ? `«${esc(c.a)}»${c.s ? ' ' + senalSVG(c.s, 'sg mini') : ''}`
    : c.s
      ? `esta otra señal ${senalSVG(c.s, 'sg mini')}`
      : `«${esc(c.t || '')}»`;
function porQueNo(c, o, tipo) {
  if (!o || o === c) return '';
  if (o.n !== undefined) return o.n ? esc(o.n) : 'No es lo que establece la norma.';
  if (tipo === 'senal')
    return `La señal que tocaste ${senalSVG(o.s, 'sg mini')} significa otra cosa: <b>${esc(o.b)}</b>.${o.e ? ` ${esc(o.e)}` : ''}`;
  if (o.s && !o.a)
    return `«${esc(o.b)}» es lo que significa ${senalSVG(o.s, 'sg mini')}, no esta.${o.e ? ` ${esc(o.e)}` : ''}`;
  return `«${esc(o.b)}» es la respuesta de otra pregunta: ${etiq(o)}${o.e ? ` ${esc(o.e)}` : ''}`;
}
function otrasDGT(r, elegida) {
  if (!r.c.dgt) return '';
  const l = r.ops.map((o, k) => ({ o, k })).filter(x => x.o !== r.c && x.k !== elegida);
  return l.length
    ? l
        .map(x => `<span><b>${LETRAS[x.k]})</b> ${esc(x.o.n || 'No es lo que establece la norma.')}</span>`)
        .join('')
    : '';
}
function bloqueExpl({ ok, c, correcta, porque, no, regla, ia = true, otras = '' }) {
  const j = juego;
  const iaHTML =
    !ia || !getKey()
      ? ''
      : j.resp?.ia === 'cargando'
        ? `<div class="jsec"><i>🤖 Gemini</i><span><span class="spin" style="display:inline-block;width:14px;height:14px;vertical-align:middle"></span> Pensando una explicación mejor…</span></div>`
        : j.resp?.ia
          ? `<div class="jsec ia"><i>🤖 Gemini te lo explica · puede equivocarse</i><span>${esc(j.resp.ia.por_que)}</span>${j.resp.ia.por_que_no ? `<span><b>Por qué no la tuya:</b> ${esc(j.resp.ia.por_que_no)}</span>` : ''}${j.resp.ia.truco ? `<span><b>Truco:</b> ${esc(j.resp.ia.truco)}</span>` : ''}</div>`
          : `<button class="jmas" data-j="iaexp">🤖 Explícamelo mejor</button>`;
  return `<div class="jfeed ${ok ? 'good' : 'badf'}">
    <b class="jfh">${ok ? '¡Bien! ✅' : 'Casi… ❌'}</b>
    ${!ok && correcta ? `<div class="jsec"><i>✅ La correcta</i><span>${correcta}</span></div>` : ''}
    ${porque ? `<div class="jsec"><i>💡 Por qué</i><span>${porque}</span></div>` : ''}
    ${!ok && no ? `<div class="jsec no"><i>❌ Por qué no la tuya</i><span>${no}</span></div>` : ''}
    ${otras ? `<div class="jsec no"><i>🚫 Por qué no ${ok ? 'las otras' : 'la otra'}</i>${otras}</div>` : ''}
    ${regla ? `<div class="jsec"><i>🧠 Para recordar</i><span>${esc(regla)}</span></div>` : ''}
    ${iaHTML}</div>`;
}
async function explicarConIA() {
  const j = juego,
    r = j?.rondas[j.i];
  if (!r || !j.resp || j.resp.ia) return;
  let pregunta, correcta, elegida;
  if (j.tipo === 'vf') {
    pregunta = `¿Verdadero o falso? ${r.c.t}`;
    correcta = r.c.v ? 'Verdadero' : 'Falso';
    elegida = j.resp.v ? 'Verdadero' : 'Falso';
  } else if (j.tipo === 'clasi') {
    pregunta = `¿De qué tipo es la señal "${r.c.b}"? (peligro, prohibición, obligación, prioridad o indicación)`;
    correcta = CAT[r.c.s];
    elegida = j.resp.cat;
  } else if (j.tipo === 'intruso') {
    pregunta = `¿Cuál de estas señales NO es de ${r.cat}? ${r.ops.map(o => o.b).join(' | ')}`;
    correcta = r.c.b;
    elegida = r.ops[j.resp.k].b;
  } else {
    pregunta = r.c.a || `¿Qué significa la señal "${r.c.b}"?`;
    correcta = r.c.b;
    elegida = r.ops?.[j.resp.k]?.b || '';
  }
  j.resp.ia = 'cargando';
  pintarJuego();
  try {
    const o = await geminiJSON(
      [
        {
          text: `Eres profesor de autoescuela en España (examen teórico DGT, normativa vigente incluida la reforma de 2026). Un alumno está jugando a un juego de repaso.
Pregunta: ${pregunta}
Respuesta correcta: ${correcta}
${elegida && elegida !== correcta ? `El alumno eligió: ${elegida}` : 'El alumno acertó, pero quiere entenderlo mejor.'}
Explicación corta que ya vio: ${r.c.e || '-'}
Explícaselo de forma muy sencilla y cercana, con un ejemplo de la vida real si ayuda. Responde SOLO con JSON:
{"por_que": "por qué la correcta es esa (2-3 frases)", "por_que_no": "${elegida && elegida !== correcta ? 'por qué lo que eligió no es correcto y con qué lo está confundiendo (1-2 frases)' : ''}", "truco": "truco para no volver a fallarla (máx. 20 palabras)"}`,
        },
      ],
      0.4
    );
    if (juego === j && j.resp)
      j.resp.ia = {
        por_que: limpiarIA(o.por_que || ''),
        por_que_no: limpiarIA(o.por_que_no || ''),
        truco: limpiarIA(o.truco || ''),
      };
  } catch (e) {
    if (j.resp) j.resp.ia = null;
    toast('Gemini: ' + e.message, 4000);
  }
  if (juego === j) pintarJuego();
}

// ---- Formato examen DGT: pregunta, imagen y opciones A, B, C ----
const LETRAS = 'ABCD';
function preguntaDGT(c) {
  return `${c.iaGen ? `<div class="jiagen"><span>🤖 Pregunta creada por IA · puede tener errores</span><button class="mini" data-j="iamal">👎 Está mal</button></div>` : ''}<p class="jdgt">${esc(c.a || '¿Qué indica esta señal?')}</p>${c.s ? `<div class="jq dgt">${senalSVG(c.s, 'sg big')}</div>` : ''}`;
}
function opcionesDGT(ops, act, estado) {
  return `<div class="popts jdgtops">${ops
    .map((o, k) => {
      const cls = estado ? estado(o, k) : '';
      return `<button data-j="${act}" data-k="${k}" class="${cls}" ${estado && cls ? 'disabled' : ''}><span class="l">${LETRAS[k]}</span><span class="t">${esc(o.b ?? o)}</span><span class="s">${cls === 'ok' ? '✓' : cls === 'bad' ? '✗' : ''}</span></button>`;
    })
    .join('')}</div>`;
}
// ---- Pintar una partida ----
let relojTimer = null;
function pararReloj() {
  clearInterval(relojTimer);
  relojTimer = null;
}
function terminarPartida(j) {
  if (j.fin) return;
  pararReloj();
  j.fin = true;
  _js = _js || jStats();
  _js.p.push({ t: Date.now(), tema: j.tema, tipo: j.tipo, ok: j.ok, n: j.ok + j.mal });
  _js.p = _js.p.slice(-100);
  jGuardar();
}
function pintarJuego() {
  const el = $('#vJuegos'),
    j = juego;
  if (!j) return pintarListaJuegos();
  if (j.fin) return pintarFinJuego();
  const r = j.rondas[j.i];
  let cuerpo = '';
  const ult = j.i + 1 >= j.rondas.length;
  const sig = j.resp
    ? `<button class="btn primary big" data-j="sig">${ult ? 'Ver resultado' : 'Siguiente →'}</button>`
    : '';
  const clase = (cond, k) => (j.resp ? (cond ? 'ok' : j.resp.k === k ? 'bad' : 'dim') : '');
  if (j.tipo === 'quiz' || j.tipo === 'super') {
    const sigS =
      j.tipo === 'super' && j.resp && j.vidas <= 0
        ? `<button class="btn primary big" data-j="sig">Ver resultado</button>`
        : sig;
    cuerpo = `${preguntaDGT(r.c)}
      ${opcionesDGT(r.ops, 'op', j.resp ? (o, k) => clase(o === r.c, k) : null)}
      ${j.resp ? bloqueExpl({ ok: j.resp.ok, c: r.c, correcta: `<b>${LETRAS[r.ops.indexOf(r.c)]})</b> ${esc(r.c.b)}`, porque: esc(r.c.e || ''), no: porQueNo(r.c, r.ops[j.resp.k], 'quiz'), regla: reglaDe(r.c), otras: otrasDGT(r, j.resp.k) }) : ''}${sigS}`;
  } else if (j.tipo === 'senal') {
    cuerpo = `<p class="jdgt">¿Qué señal indica lo siguiente?</p><p class="jpreg big">«${esc(r.c.b)}»</p>
      <div class="jops sen">${r.ops.map((o, k) => `<button data-j="op" data-k="${k}" class="${clase(o === r.c, k)}" ${j.resp ? 'disabled' : ''}>${senalSVG(o.s)}</button>`).join('')}</div>
      ${j.resp ? bloqueExpl({ ok: j.resp.ok, c: r.c, correcta: `Esta: ${senalSVG(r.c.s, 'sg mini')}`, porque: esc(r.c.e || ''), no: porQueNo(r.c, r.ops[j.resp.k], 'senal'), regla: reglaDe(r.c) }) : ''}${sig}`;
  } else if (j.tipo === 'vf') {
    cuerpo = `<div class="jq vf"><div class="jcara">${r.c.s ? senalSVG(r.c.s, 'sg mid') : ''}<span class="jtxt big">${esc(r.c.t)}</span></div></div>
      <div class="jops dos">${[true, false].map(v => `<button data-j="vf" data-v="${v}" class="${j.resp ? (v === r.c.v ? 'ok' : j.resp.v === v ? 'bad' : 'dim') : ''}" ${j.resp ? 'disabled' : ''}>${v ? '✅ Verdadero' : '❌ Falso'}</button>`).join('')}</div>
      ${j.resp ? bloqueExpl({ ok: j.resp.ok, c: r.c, correcta: `Es <b>${r.c.v ? 'verdadero' : 'falso'}</b>`, porque: esc(r.c.e || ''), no: `Dijiste que era ${j.resp.v ? 'verdadero' : 'falso'}. ${r.c.v ? 'La afirmación es correcta tal cual está escrita.' : 'Fíjate en el dato que no cuadra: es justo lo que explica el “por qué”.'}`, regla: reglaDe(r.c) }) : ''}${sig}`;
  } else if (j.tipo === 'unir' || j.tipo === 'mios') {
    const hecho = k => r.hechas.includes(k),
      listo = r.hechas.length === r.cs.length;
    const err = r.error
      ? (() => {
          const ci = r.cs[r.error.iz],
            cd = r.cs[r.error.de];
          return `<div class="jfeed badf jmini"><b>❌ No es pareja</b><span>«${esc(cd.b)}» no corresponde a ${ci.a ? `«${esc(ci.a)}»` : `esa señal ${senalSVG(ci.s, 'sg mini')}`}: es la respuesta de ${etiq(cd)}.</span></div>`;
        })()
      : '';
    cuerpo = `<p class="sub" style="margin:0;text-align:center">Toca uno de la izquierda y luego su pareja de la derecha · ronda ${j.i + 1} de ${j.rondas.length}</p>
      <div class="junir">
        <div>${r.cs.map((c, k) => `<button data-j="iz" data-k="${k}" class="${hecho(k) ? 'ok' : ''} ${r.sel?.l === 'iz' && r.sel.k === k ? 'sel' : ''} ${r.flash?.iz === k ? 'bad' : ''}" ${hecho(k) ? 'disabled' : ''}>${caraCarta(c)}</button>`).join('')}</div>
        <div>${r.der.map(k => `<button data-j="de" data-k="${k}" class="${hecho(k) ? 'ok' : ''} ${r.sel?.l === 'de' && r.sel.k === k ? 'sel' : ''} ${r.flash?.de === k ? 'bad' : ''}" ${hecho(k) ? 'disabled' : ''}><span class="jtxt">${esc(r.cs[k].b)}</span></button>`).join('')}</div>
      </div>
      ${!listo ? err : ''}
      ${listo ? `<div class="jfeed ${r.malas.size ? 'badf' : 'good'}"><b>${r.malas.size ? `Ronda hecha con ${r.malas.size} error${r.malas.size > 1 ? 'es' : ''}` : '¡Perfecto! ✅'}</b></div>${explLista(r.cs, r.malas)}<button class="btn primary big" data-j="sig">${ult ? 'Ver resultado' : 'Siguiente ronda →'}</button>` : ''}`;
  } else if (j.tipo === 'memo') {
    const listo = r.hechas.size === r.pares.length;
    cuerpo = `<p class="sub" style="margin:0;text-align:center">Da la vuelta a dos cartas: si son pareja (pregunta y respuesta), se quedan. Intentos: ${r.intentos}</p>
      <div class="jmemo">${r.cartas
        .map((x, k) => {
          const vis = r.abiertas.includes(k) || r.hechas.has(x.p),
            c = r.pares[x.p];
          return `<button data-j="memo" data-k="${k}" class="${r.hechas.has(x.p) ? 'ok' : ''} ${vis ? 'vis' : ''} ${r.flash?.includes(k) ? 'bad' : ''}" ${vis ? 'disabled' : ''}>${vis ? (x.l === 'a' ? caraCarta(c) : `<span class="jtxt">${esc(c.b)}</span>`) : '<span class="jdorso">❓</span>'}</button>`;
        })
        .join('')}</div>
      ${listo ? `<div class="jfeed ${r.malas.size ? 'badf' : 'good'}"><b>¡Todas encontradas en ${r.intentos} intentos!</b></div>${explLista(r.pares, r.malas)}<button class="btn primary big" data-j="sig">Ver resultado</button>` : ''}`;
  } else if (j.tipo === 'reloj') {
    const fl = j.flash;
    if (r.v)
      cuerpo = `<div class="jq vf"><div class="jcara">${r.c.s ? senalSVG(r.c.s, 'sg mid') : ''}<span class="jtxt big">${esc(r.c.t)}</span></div></div>
      <div class="jops dos">${[true, false].map((v, k) => `<button data-j="rel" data-k="${k}" class="${fl ? (v === r.c.v ? 'ok' : fl.k === k ? 'bad' : 'dim') : ''}" ${fl ? 'disabled' : ''}>${v ? '✅ Verdadero' : '❌ Falso'}</button>`).join('')}</div>`;
    else
      cuerpo = `${preguntaDGT(r.c)}${opcionesDGT(r.ops, 'rel', fl ? (o, k) => (o === r.c ? 'ok' : fl.k === k ? 'bad' : 'dim') : null)}`;
    cuerpo =
      `<div class="jreloj"><span id="jrel">${Math.max(0, Math.ceil((j.hasta - Date.now()) / 1000))}</span><small>segundos</small></div>` +
      cuerpo +
      `<p class="sub" style="text-align:center;margin:0">Las explicaciones te salen al final.</p>`;
  } else if (j.tipo === 'intruso') {
    cuerpo = `<p class="jpreg big">¿Cuál <u>no</u> es de ${esc(r.cat.toLowerCase())}?</p>
      <div class="jops sen">${r.ops.map((o, k) => `<button data-j="op" data-k="${k}" class="${clase(o === r.c, k)}" ${j.resp ? 'disabled' : ''}>${senalSVG(o.s)}</button>`).join('')}</div>
      ${
        j.resp
          ? bloqueExpl({
              ok: j.resp.ok,
              c: r.c,
              correcta: `${senalSVG(r.c.s, 'sg mini')} <b>${esc(r.c.b)}</b>`,
              porque: `Es de <b>${esc(CAT[r.c.s].toLowerCase())}</b> (${esc(CATREGLA[CAT[r.c.s]])}). Las otras tres son de <b>${esc(r.cat.toLowerCase())}</b>: ${esc(CATREGLA[r.cat])}.`,
              no: j.resp.ok
                ? ''
                : `${senalSVG(r.ops[j.resp.k].s, 'sg mini')} sí es de ${esc(r.cat.toLowerCase())}: ${esc(r.ops[j.resp.k].b)}.`,
              regla: reglaDe(r.c),
            })
          : ''
      }${sig}`;
  } else if (j.tipo === 'clasi') {
    cuerpo = `<div class="jq">${senalSVG(r.c.s, 'sg big')}</div><p class="jpreg">¿De qué tipo es esta señal?</p>
      <div class="jops cats">${CATS.map(ct => `<button data-j="cat" data-v="${ct}" class="${j.resp ? (ct === CAT[r.c.s] ? 'ok' : j.resp.cat === ct ? 'bad' : 'dim') : ''}" ${j.resp ? 'disabled' : ''}>${CATICO[ct]} ${ct}</button>`).join('')}</div>
      ${
        j.resp
          ? bloqueExpl({
              ok: j.resp.ok,
              c: r.c,
              correcta: `<b>${esc(CAT[r.c.s])}</b>`,
              porque: `Es una señal de ${esc(CAT[r.c.s].toLowerCase())}: ${esc(CATREGLA[CAT[r.c.s]])}. Significa: <b>${esc(r.c.b)}</b>.`,
              no: j.resp.ok
                ? ''
                : `Las de ${esc(j.resp.cat.toLowerCase())} son: ${esc(CATREGLA[j.resp.cat])}. Esta no tiene esa forma.`,
              regla: '',
            })
          : ''
      }${sig}`;
  } else if (j.tipo === 'orden') {
    const listo = r.puestos.length === r.c.items.length;
    cuerpo = `<p class="jpreg big">${esc(r.c.titulo)}</p><p class="sub" style="text-align:center;margin:0">Toca en orden, del primero al último</p>
      <ol class="jorden">${r.puestos.map(k => `<li>${esc(r.c.items[k])}</li>`).join('')}</ol>
      <div class="jops">${r.mezcla
        .filter(k => !r.puestos.includes(k))
        .map(
          k =>
            `<button data-j="ord" data-k="${k}" class="${r.flash === k ? 'bad' : ''}">${esc(r.c.items[k])}</button>`
        )
        .join('')}</div>
      ${!listo && r.error != null ? `<div class="jfeed badf jmini"><b>❌ Todavía no</b><span>«${esc(r.c.items[r.error])}» va en el puesto ${r.error + 1}. Ahora toca el puesto ${r.puestos.length + 1}.</span></div>` : ''}
      ${listo ? `<div class="jfeed ${r.errores ? 'badf' : 'good'}"><b class="jfh">${r.errores ? `Hecho con ${r.errores} error${r.errores > 1 ? 'es' : ''}` : '¡Perfecto! ✅'}</b>${r.c.e ? `<div class="jsec"><i>💡 Por qué este orden</i><span>${esc(r.c.e)}</span></div>` : ''}</div><button class="btn primary big" data-j="sig">${ult ? 'Ver resultado' : 'Siguiente →'}</button>` : ''}`;
  }
  el.innerHTML = `<div class="panel jpanel">${cabeceraJuego()}${cuerpo}</div>`;
}
function explLista(cs, malas) {
  return `<div class="jexpl">${cs.map(c => `<div class="jrow ${malas.has(c.id) ? 'mal' : ''}">${c.s ? senalSVG(c.s) : ''}<div>${c.a ? `<small>${esc(c.a)}</small>` : ''}<b>${esc(c.b)}</b>${c.e ? `<span>💡 ${esc(c.e)}</span>` : ''}${malas.has(c.id) && reglaDe(c) ? `<span class="jreg">🧠 ${esc(reglaDe(c))}</span>` : ''}</div></div>`).join('')}</div>`;
}
function cartasDePartida(j) {
  const m = new Map();
  for (const b of Object.values(BANCO))
    for (const c of [...b.pares, ...(b.vf || []), ...(b.dgt || []), ...(b.dgtIA || [])]) m.set(c.id, c);
  for (const r of j.rondas)
    for (const c of [r.c, ...(r.cs || []), ...(r.pares || []), ...(r.ops || [])]) if (c?.id) m.set(c.id, c);
  return m;
}
function pintarFinJuego() {
  const j = juego,
    tot = j.ok + j.mal,
    pct = tot ? Math.round((j.ok / tot) * 100) : 0,
    m = cartasDePartida(j);
  const lista = [...new Set(j.fallados)].map(id => m.get(id)).filter(Boolean);
  const resumen =
    j.tipo === 'reloj'
      ? `<b>${j.ok}</b><span>aciertos en 60 segundos${j.mal ? ` · ${j.mal} fallos` : ''}</span>`
      : j.tipo === 'super'
        ? `<b>${j.ok}</b><span>${j.vidas > 0 ? `¡Has llegado al final con ${j.vidas} vida${j.vidas > 1 ? 's' : ''}!` : 'aciertos antes de perder las 3 vidas'}</span>`
        : `<b>${pct}%</b><span>${j.ok} de ${tot} a la primera</span>`;
  const repetible = j.tipo !== 'orden' && lista.some(c => c.b || c.t);
  if (j.tipo === 'reloj' || j.tipo === 'super') return pintarFinReloj(j, resumen, repetible && lista.length);
  $('#vJuegos').innerHTML = `<div class="panel jpanel">${cabeceraJuego()}
    <div class="jfin">${resumen}</div>
    ${lista.length ? `<h3 class="jh3">Para repasar (con su explicación)</h3><div class="jrep">${lista.map(c => `<div class="jrow mal">${c.s ? senalSVG(c.s) : ''}<div>${c.a ? `<small>${esc(c.a)}</small>` : ''}<b>${esc(c.b || (c.t ? `${c.t} → ${c.v ? 'Verdadero' : 'Falso'}` : ''))}</b>${c.e ? `<span>💡 ${esc(c.e)}</span>` : ''}${reglaDe(c) ? `<span class="jreg">🧠 ${esc(reglaDe(c))}</span>` : ''}</div></div>`).join('')}</div>` : `<p class="sub" style="text-align:center">Sin fallos. 💪</p>`}
    <div class="row" style="margin-top:12px">
      ${repetible && lista.length ? `<button class="btn primary" data-j="repfall">🔁 Repasar las falladas</button>` : ''}
      <button class="btn ${lista.length ? '' : 'primary'}" data-j="otra">▶️ Otra partida</button>
      <button class="btn" data-j="salir">← Juegos</button>
    </div></div>`;
}

function pintarFinReloj(j, resumen, hayFallos) {
  const h = j.hist || [];
  const fila = ({ r, k, ok }, n) => {
    const c = r.c;
    let preg, tuya, buena;
    if (r.v) {
      preg = `<p class="jhq">${esc(c.t)}</p>`;
      tuya = k === 0 ? 'Verdadero' : 'Falso';
      buena = c.v ? 'Verdadero' : 'Falso';
    } else {
      preg = `<p class="jhq">${esc(c.a || '¿Qué indica esta señal?')}</p>`;
      tuya = `${LETRAS[k]}) ${r.ops[k].b}`;
      buena = `${LETRAS[r.ops.indexOf(c)]}) ${c.b}`;
    }
    const no = !ok && !r.v ? porQueNo(c, r.ops[k], 'quiz') : '';
    return `<div class="jhrow ${ok ? 'ok' : 'mal'}">
      <div class="jhtop"><span class="jhn">${n + 1}</span>${c.s ? senalSVG(c.s) : ''}<div>${preg}</div><span class="jhres">${ok ? '✅' : '❌'}</span></div>
      ${ok ? `<p class="jhans ok">Tu respuesta: <b>${esc(tuya)}</b></p>` : `<p class="jhans mal">Tu respuesta: <b>${esc(tuya)}</b></p><p class="jhans ok">Correcta: <b>${esc(buena)}</b></p>`}
      ${c.e ? `<p class="jhex">💡 ${esc(c.e)}</p>` : ''}
      ${no ? `<p class="jhex no">❌ ${no}</p>` : ''}
      ${reglaDe(c) ? `<p class="jhex reg">🧠 ${esc(reglaDe(c))}</p>` : ''}</div>`;
  };
  $('#vJuegos').innerHTML = `<div class="panel jpanel">${cabeceraJuego()}
    <div class="jfin">${resumen}</div>
    ${h.length ? `<h3 class="jh3">Las ${h.length} preguntas que has respondido</h3><div class="jhist">${h.map(fila).join('')}</div>` : `<p class="sub" style="text-align:center">No respondiste ninguna a tiempo.</p>`}
    <div class="row" style="margin-top:12px">
      ${hayFallos ? `<button class="btn primary" data-j="repfall">🔁 Repasar las falladas</button>` : ''}
      <button class="btn ${hayFallos ? '' : 'primary'}" data-j="otra">▶️ Otra partida</button>
      <button class="btn" data-j="salir">← Juegos</button>
    </div></div>`;
}

// ---- Jugar ----
function jAcierto(id, ok) {
  if (ok) juego.ok++;
  else {
    juego.mal++;
    juego.fallados.push(id);
  }
  jReg(id, ok);
  marcarVista(id);
  jGuardar();
}
function autoSiguiente(j) {
  if (ajustes.autoSig)
    setTimeout(() => {
      if (juego === j && j.resp && !j.resp.ia) $('#vJuegos [data-j=sig]')?.click();
    }, 1200);
}
$('#vJuegos').addEventListener('click', e => {
  if (e.target.closest('[data-jia]')) return pedirJuegosIA();
  const gen = e.target.closest('[data-jgen]');
  if (gen) return generarPreguntasIA(gen.dataset.jgen);
  const b = e.target.closest('[data-j],[data-jg]');
  if (!b) return;
  if (b.dataset.jg) return nuevaPartida(b.dataset.jt, b.dataset.jg);
  const j = juego,
    a = b.dataset.j;
  if (!j) return;
  if (a === 'salir') {
    pararReloj();
    jGuardar();
    juego = null;
    return pintarListaJuegos();
  }
  if (a === 'otra') return nuevaPartida(j.tema, j.tipo);
  if (a === 'repfall') {
    const ids = [...new Set(j.fallados)],
      m = cartasDePartida(j);
    const tipo = ['quiz', 'senal', 'unir', 'mios', 'vf'].includes(j.tipo)
      ? j.tipo
      : j.tipo === 'super'
        ? 'quiz'
        : ids.every(id => m.get(id)?.t)
          ? 'vf'
          : 'quiz';
    return nuevaPartida(j.tema, tipo, ids);
  }
  if (a === 'iaexp') return explicarConIA();
  if (a === 'iamal') {
    const r0 = j.rondas[j.i];
    if (!r0?.c?.iaGen || !confirm('¿Eliminar esta pregunta creada por la IA? No volverá a salir.')) return;
    quitarPreguntaIA(r0.c);
    if (j.resp) {
      j.resp.ok ? j.ok-- : (j.mal--, j.fallados.pop());
      if (!j.resp.ok && j.tipo === 'super') j.vidas++;
      j.hist?.pop();
    }
    j.rondas.splice(j.i, 1);
    j.resp = null;
    if (j.i >= j.rondas.length) terminarPartida(j);
    return pintarJuego();
  }
  const r = j.rondas[j.i];
  if (a === 'sig') {
    j.resp = null;
    j.i++;
    if (j.i >= j.rondas.length || (j.tipo === 'super' && j.vidas <= 0)) terminarPartida(j);
    pintarJuego();
    return window.scrollTo({ top: 0 });
  }
  if (a === 'op' && !j.resp) {
    const k = +b.dataset.k,
      ok = r.ops[k] === r.c;
    j.resp = { k, ok };
    jAcierto(r.c.id, ok);
    (j.hist = j.hist || []).push({ r, k, ok });
    if (j.tipo === 'super' && !ok) j.vidas--;
    if (!ok && (j.tipo === 'senal' || j.tipo === 'quiz') && !r.ops[k].n && r.ops[k].n !== '')
      jReg(r.ops[k].id, false); // también apunta la que confundiste
    pintarJuego();
    if (ok) autoSiguiente(j);
    return;
  }
  if (a === 'vf' && !j.resp) {
    const v = b.dataset.v === 'true',
      ok = v === r.c.v;
    j.resp = { v, ok };
    jAcierto(r.c.id, ok);
    pintarJuego();
    if (ok) autoSiguiente(j);
    return;
  }
  if (a === 'cat' && !j.resp) {
    const cat = b.dataset.v,
      ok = cat === CAT[r.c.s];
    j.resp = { cat, ok };
    jAcierto(r.c.id, ok);
    pintarJuego();
    if (ok) autoSiguiente(j);
    return;
  }
  if (a === 'iz' || a === 'de') {
    const k = +b.dataset.k;
    r.flash = null;
    if (!r.sel || r.sel.l === a) {
      r.sel = { l: a, k };
      return pintarJuego();
    }
    const iz = a === 'iz' ? k : r.sel.k,
      de = a === 'de' ? k : r.sel.k;
    r.sel = null;
    const c = r.cs[iz];
    if (iz === de) {
      r.hechas.push(iz);
      r.error = null;
      if (!r.malas.has(c.id)) jAcierto(c.id, true);
    } else {
      if (!r.malas.has(c.id)) {
        r.malas.add(c.id);
        jAcierto(c.id, false);
      }
      r.error = { iz, de };
      r.flash = { iz, de };
      setTimeout(() => {
        if (r.flash?.iz === iz) {
          r.flash = null;
          pintarJuego();
        }
      }, 650);
    }
    return pintarJuego();
  }
  if (a === 'memo') {
    const k = +b.dataset.k;
    if (r.abiertas.length >= 2 || r.abiertas.includes(k)) return;
    r.abiertas.push(k);
    if (r.abiertas.length === 2) {
      r.intentos++;
      const [x, y] = r.abiertas.map(i => r.cartas[i]);
      if (x.p === y.p && x.l !== y.l) {
        r.hechas.add(x.p);
        r.abiertas = [];
        jAcierto(r.pares[x.p].id, !r.malas.has(r.pares[x.p].id));
      } else {
        for (const q of [x, y]) {
          const id = r.pares[q.p].id;
          if (!r.malas.has(id)) {
            r.malas.add(id);
          }
        }
        r.flash = r.abiertas.slice();
        setTimeout(() => {
          r.abiertas = [];
          r.flash = null;
          if (juego === j) pintarJuego();
        }, 1000);
      }
      if (r.hechas.size === r.pares.length) {
        /* las que costaron cuentan como fallo para repasarlas */ for (const c of r.pares)
          if (r.malas.has(c.id) && !j.fallados.includes(c.id)) {
            j.fallados.push(c.id);
          }
      }
    }
    return pintarJuego();
  }
  if (a === 'rel' && !j.flash) {
    const k = +b.dataset.k,
      ok = r.v ? [true, false][k] === r.c.v : r.ops[k] === r.c;
    (j.hist = j.hist || []).push({ r, k, ok });
    j.flash = { k };
    jAcierto(r.c.id, ok);
    pintarJuego();
    setTimeout(
      () => {
        if (juego !== j || j.fin) return;
        j.flash = null;
        j.i++;
        if (j.i >= j.rondas.length) terminarPartida(j);
        pintarJuego();
      },
      ok ? 350 : 900
    );
    return;
  }
  if (a === 'ord') {
    const k = +b.dataset.k;
    if (k === r.puestos.length) {
      r.puestos.push(k);
      r.error = null;
    } else {
      r.errores++;
      r.error = k;
      r.flash = k;
      setTimeout(() => {
        if (r.flash === k) {
          r.flash = null;
          pintarJuego();
        }
      }, 650);
    }
    if (r.puestos.length === r.c.items.length) jAcierto(r.c.id, r.errores === 0);
    return pintarJuego();
  }
});

// ============================================================================
// Imágenes importantes
// ============================================================================
let imps = [],
  impAbierta = null,
  impFiltro = '',
  impTema = '';
const impCargando = new Set(),
  impURLs = new Map();
async function cargarImps() {
  try {
    const idx = (await kvGet('impIdx')) || [];
    imps = (await Promise.all(idx.map(id => kvGet('imp:' + id)))).filter(Boolean);
  } catch {
    imps = [];
  }
}
async function guardarImp(x) {
  await kvSet('imp:' + x.id, x);
  await kvSet(
    'impIdx',
    imps.map(i => i.id)
  );
}
async function borrarImp(x) {
  imps = imps.filter(i => i !== x);
  impURLs.delete(x.id);
  await req(
    db
      .transaction('kv', 'readwrite')
      .objectStore('kv')
      .delete('imp:' + x.id)
  );
  await kvSet(
    'impIdx',
    imps.map(i => i.id)
  );
}
function impURL(x) {
  if (!impURLs.has(x.id)) impURLs.set(x.id, URL.createObjectURL(new Blob([x.buf], { type: 'image/jpeg' })));
  return impURLs.get(x.id);
}
const impB64 = x => blobToB64(new Blob([x.buf], { type: 'image/jpeg' }));
async function subirImps(files) {
  files = [...files].filter(
    f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name || '')
  );
  if (!files.length) return;
  let nuevas = 0,
    repes = 0;
  toast(`Guardando ${files.length} ${files.length > 1 ? 'imágenes' : 'imagen'}…`);
  for (const f of files) {
    try {
      const p = await procesarImagen(f);
      if (imps.some(i => i.sha === p.sha || hamming(i.hash, p.hash) <= 6)) {
        repes++;
        continue;
      }
      const x = {
        id: uid(),
        t: Date.now(),
        titulo:
          (f.name || '')
            .replace(/\.[a-z0-9]+$/i, '')
            .replace(/^(image|img|IMG|Screenshot|Captura)[\s_-]*/i, '')
            .slice(0, 60) || '',
        nota: '',
        tema: '',
        buf: await p.blob.arrayBuffer(),
        sha: p.sha,
        hash: p.hash,
        chat: [],
      };
      imps.unshift(x);
      await guardarImp(x);
      nuevas++;
    } catch (e) {
      toast('No se pudo guardar una imagen: ' + e.message, 3500);
    }
  }
  toast(
    `🖼️ ${nuevas} ${nuevas !== 1 ? 'imágenes' : 'imagen'} guardada${nuevas !== 1 ? 's' : ''}${repes ? ` · ${repes} ya la${repes > 1 ? 's' : ''} tenías` : ''}`,
    3500
  );
  if (nuevas === 1 && files.length === 1) impAbierta = imps[0].id;
  renderImagenes();
}
// Las imágenes que se ven ahora en la galería (con el tema y la búsqueda aplicados). Es la misma
// lista por la que te mueves con las flechas al abrir una, igual que en los fallos.
function impVisibles() {
  const q = norm(impFiltro);
  return imps.filter(
    i => (!impTema || i.tema === impTema) && (!q || norm(`${i.titulo} ${i.nota} ${i.tema}`).includes(q))
  );
}
function moverImp(d) {
  const l = impVisibles().map(i => i.id),
    k = l.indexOf(impAbierta);
  const sig = l[k + d];
  if (!sig) return;
  // si estabas escribiendo el título o una nota, el blur dispara el 'change' y se guarda antes de cambiar
  if (document.activeElement?.closest?.('#vImagenes')) document.activeElement.blur();
  impAbierta = sig;
  renderImagenes();
  window.scrollTo({ top: 0 });
}
// ---- Descargar imágenes: sueltas, en un ZIP o todas juntas en un PDF ----
// Todo se genera en el navegador, sin librerías: el ZIP y el PDF se escriben a mano (los dos son
// formatos bastante sencillos si no hace falta comprimir: el JPEG ya va comprimido).
let impSel = null, // Set con los ids elegidos mientras estás en modo "descargar"; null si no
  impArchivo = null; // { tipo: 'img' | 'pdf', files: [File] } ya preparado para guardar
const puedeCompartirArchivos = f =>
  !!navigator.canShare?.({ files: f }) && matchMedia('(pointer: coarse)').matches;
const fechaHoy = () => new Date().toISOString().slice(0, 10);
const nombreArchivo = (t, i) =>
  (t || 'imagen')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 50) || `imagen-${i + 1}`;
const archivoDeImagen = (x, i) =>
  new File([x.buf], `${nombreArchivo(x.titulo, i)}.jpg`, { type: 'image/jpeg' });

function bajarArchivo(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// CRC-32 (el que exige el formato ZIP). La tabla se calcula una vez.
let tablaCRC;
function crc32(b) {
  if (!tablaCRC) {
    tablaCRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tablaCRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = tablaCRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// ZIP "almacenado" (sin comprimir): cabecera local + datos de cada archivo y, al final, el
// directorio central que apunta a cada uno. Los nombres van en UTF-8 (bit 11 de las flags).
async function crearZip(files, nombre) {
  const enc = new TextEncoder(),
    partes = [],
    central = [],
    usados = new Set();
  let pos = 0;
  for (const f of files) {
    let n = f.name;
    for (let k = 2; usados.has(n); k++) n = f.name.replace(/(\.\w+)$/, `-${k}$1`);
    usados.add(n);
    const datos = new Uint8Array(await f.arrayBuffer()),
      nom = enc.encode(n),
      crc = crc32(datos);
    const cab = new DataView(new ArrayBuffer(30));
    cab.setUint32(0, 0x04034b50, true);
    cab.setUint16(4, 20, true);
    cab.setUint16(6, 0x0800, true);
    cab.setUint32(14, crc, true);
    cab.setUint32(18, datos.length, true);
    cab.setUint32(22, datos.length, true);
    cab.setUint16(26, nom.length, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, datos.length, true);
    cen.setUint32(24, datos.length, true);
    cen.setUint16(28, nom.length, true);
    cen.setUint32(42, pos, true);
    partes.push(cab, nom, datos);
    central.push(cen, nom);
    pos += 30 + nom.length + datos.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.byteLength, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, files.length, true);
  fin.setUint16(10, files.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, pos, true);
  return new File([...partes, ...central, fin], nombre, { type: 'application/zip' });
}

// Asegura que la imagen es un JPEG (las de la app ya lo son; por si acaso se convierte) y
// devuelve sus bytes y su tamaño en píxeles.
async function jpegDe(x) {
  let blob = new Blob([x.buf], { type: 'image/jpeg' });
  const bmp = await createImageBitmap(blob);
  const esJpeg = new Uint8Array(x.buf.slice(0, 2)).join() === '255,216';
  if (!esJpeg) {
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  }
  const r = { bytes: new Uint8Array(await blob.arrayBuffer()), w: bmp.width, h: bmp.height };
  bmp.close?.();
  return r;
}
// Texto para el PDF: la fuente estándar Helvetica solo tiene caracteres latinos (WinAnsi), así
// que los acentos y la ñ sirven, pero los emojis se quitan. Además hay que escapar \ ( ).
const textoPDF = t =>
  String(t || '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '')
    .replace(/[\\()]/g, '\\$&');
// Parte un texto en líneas que quepan en `ancho` puntos. Helvetica no es monoespaciada, pero
// tomar ~0,52 del tamaño de letra por carácter da un resultado razonable sin medir cada letra.
function lineasPDF(t, size, ancho, max) {
  const porLinea = Math.floor(ancho / (size * 0.52)),
    out = [];
  for (const parrafo of String(t || '').split(/\n+/)) {
    let l = '';
    for (const pal of parrafo.split(/\s+/)) {
      if ((l + ' ' + pal).trim().length > porLinea) {
        out.push(l);
        l = pal;
      } else l = (l + ' ' + pal).trim();
    }
    if (l) out.push(l);
  }
  return out.length > max ? [...out.slice(0, max - 1), out[max - 1].slice(0, porLinea - 1) + '…'] : out;
}
// PDF escrito a mano: una página A4 por imagen (apaisada si la imagen lo es), con su título,
// el tema y tus notas. Las JPEG se incrustan tal cual con el filtro DCTDecode, sin recomprimir.
async function crearPDF(lista, nombre) {
  const bin = s => Uint8Array.from(s, ch => ch.charCodeAt(0) & 0xff);
  const objs = []; // cada objeto: array de partes (string o Uint8Array)
  const nuevo = partes => (objs.push(partes), objs.length);
  const idCatalogo = nuevo(null),
    idPaginas = nuevo(null),
    idFuente = nuevo(['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']),
    idNegrita = nuevo([
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ]);
  const paginas = [];
  for (let i = 0; i < lista.length; i++) {
    const x = lista[i],
      img = await jpegDe(x);
    const apaisada = img.w > img.h * 1.15,
      W = apaisada ? 841.89 : 595.28,
      H = apaisada ? 595.28 : 841.89,
      M = 40;
    let y = H - M - 16,
      cont = '';
    cont += `BT /F2 16 Tf 0.1 0.12 0.18 rg ${M} ${y} Td (${textoPDF(x.titulo || `Imagen ${i + 1}`)}) Tj ET\n`;
    if (x.tema) {
      y -= 16;
      cont += `BT /F1 10 Tf 0.4 0.45 0.55 rg ${M} ${y} Td (${textoPDF(x.tema)}) Tj ET\n`;
    }
    const notas = x.nota ? lineasPDF(textoPDF(x.nota).replace(/\\([\\()])/g, '$1'), 10, W - 2 * M, 10) : [];
    const altoNotas = notas.length ? notas.length * 13 + 14 : 0;
    // la imagen ocupa el hueco que queda entre la cabecera y las notas, sin deformarse
    const cajaW = W - 2 * M,
      cajaH = y - 14 - (M + 14 + altoNotas);
    const k = Math.min(cajaW / img.w, cajaH / img.h),
      iw = img.w * k,
      ih = img.h * k;
    const ix = (W - iw) / 2,
      iy = y - 14 - ih;
    cont += `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} cm /Im${i} Do Q\n`;
    let ny = iy - 20;
    for (const l of notas) {
      cont += `BT /F1 10 Tf 0.15 0.17 0.22 rg ${M} ${ny.toFixed(2)} Td (${textoPDF(l)}) Tj ET\n`;
      ny -= 13;
    }
    cont += `BT /F1 8 Tf 0.55 0.58 0.65 rg ${W / 2 - 12} ${M - 18} Td (${i + 1} / ${lista.length}) Tj ET\n`;
    const idImg = nuevo([
      `<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
      img.bytes,
      '\nendstream',
    ]);
    const bc = bin(cont);
    const idCont = nuevo([`<< /Length ${bc.length} >>\nstream\n`, bc, '\nendstream']);
    paginas.push(
      nuevo([
        `<< /Type /Page /Parent ${idPaginas} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${idCont} 0 R /Resources << /Font << /F1 ${idFuente} 0 R /F2 ${idNegrita} 0 R >> /XObject << /Im${i} ${idImg} 0 R >> >> >>`,
      ])
    );
  }
  objs[idCatalogo - 1] = [`<< /Type /Catalog /Pages ${idPaginas} 0 R >>`];
  objs[idPaginas - 1] = [
    `<< /Type /Pages /Kids [${paginas.map(p => `${p} 0 R`).join(' ')}] /Count ${paginas.length} >>`,
  ];
  // Se escribe todo y se apunta dónde empieza cada objeto para la tabla xref del final
  const trozos = [bin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
  let pos = trozos[0].length;
  const offsets = [];
  objs.forEach((partes, i) => {
    offsets.push(pos);
    for (const p of [`${i + 1} 0 obj\n`, ...partes, '\nendobj\n']) {
      const b = typeof p === 'string' ? bin(p) : p;
      trozos.push(b);
      pos += b.length;
    }
  });
  const xref =
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objs.length + 1} /Root ${idCatalogo} 0 R >>\nstartxref\n${pos}\n%%EOF`;
  trozos.push(bin(xref));
  return new File(trozos, nombre, { type: 'application/pdf' });
}

async function prepararDescarga(tipo) {
  const lista = impVisibles().filter(i => impSel?.has(i.id));
  if (!lista.length) return toast('Elige al menos una imagen');
  impArchivo = { tipo, preparando: true };
  renderImagenes();
  try {
    if (tipo === 'pdf')
      impArchivo = { tipo, files: [await crearPDF(lista, `imagenes-autoescuela-${fechaHoy()}.pdf`)] };
    else impArchivo = { tipo, files: lista.map(archivoDeImagen) };
  } catch (e) {
    impArchivo = null;
    toast('No se pudo preparar: ' + e.message, 4000);
  }
  renderImagenes();
}
// Guardar: en el móvil se abre el menú de compartir (desde ahí, "Guardar imagen" las mete en
// Fotos y "Guardar en Archivos" guarda el PDF). En el PC se descargan; varias imágenes van en un
// ZIP, porque los navegadores bloquean muchas descargas seguidas.
async function guardarDescarga(modo) {
  const a = impArchivo;
  if (!a?.files) return;
  if (modo === 'compartir') {
    try {
      await navigator.share({ files: a.files, title: 'Imágenes de autoescuela' });
      return toast('📤 Listo');
    } catch (e) {
      if (e.name === 'AbortError') return;
      toast('No se pudo abrir el menú de compartir; se descarga', 3500);
    }
  }
  if (a.files.length === 1) bajarArchivo(a.files[0]);
  else bajarArchivo(await crearZip(a.files, `imagenes-autoescuela-${fechaHoy()}.zip`));
  toast('⬇️ Descargado', 2500);
}
function barraDescarga(lista) {
  if (!impSel)
    return `<div class="imdl"><span class="sub">${imps.length} ${imps.length !== 1 ? 'imágenes' : 'imagen'}</span><button class="btn" data-impd="modo">⬇️ Descargar</button></div>`;
  const n = lista.filter(i => impSel.has(i.id)).length;
  const kb = b => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.ceil(b / 1024) + ' KB');
  const a = impArchivo;
  const listo = a?.preparando
    ? `<div class="imlisto"><span class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></span> Preparando ${a.tipo === 'pdf' ? 'el PDF' : 'las imágenes'}…</div>`
    : a?.files
      ? `<div class="imlisto"><span>✅ ${a.tipo === 'pdf' ? `PDF con ${n} ${n !== 1 ? 'imágenes' : 'imagen'}` : `${a.files.length} ${a.files.length !== 1 ? 'imágenes' : 'imagen'}`} · ${kb(a.files.reduce((s, f) => s + f.size, 0))}</span>
        <div class="row">${puedeCompartirArchivos(a.files) ? `<button class="btn primary" data-impd="compartir">📤 Guardar o compartir</button>` : ''}<button class="btn ${puedeCompartirArchivos(a.files) ? '' : 'primary'}" data-impd="bajar">⬇️ ${a.files.length > 1 ? 'Descargar (ZIP)' : 'Descargar'}</button></div></div>`
      : '';
  return `<div class="imdl on">
      <div class="imdl-top"><b>${n} seleccionada${n !== 1 ? 's' : ''}</b><span><button class="mini" data-impd="todas">Todas</button><button class="mini" data-impd="ninguna">Ninguna</button><button class="mini" data-impd="salir">✕ Cancelar</button></span></div>
      <p class="sub" style="margin:0">Toca las imágenes para elegirlas.</p>
      <div class="row"><button class="btn primary" data-impd="img" ${n ? '' : 'disabled'}>🖼️ Como imágenes</button><button class="btn primary" data-impd="pdf" ${n ? '' : 'disabled'}>📄 Juntas en un PDF</button></div>
      ${listo}
    </div>`;
}

function renderImagenes() {
  const el = $('#vImagenes');
  if (!el) return;
  const x = impAbierta && imps.find(i => i.id === impAbierta);
  if (x) return pintarImp(x);
  impAbierta = null;
  const lista = impVisibles();
  const temas = [...new Set(imps.map(i => i.tema).filter(Boolean))];
  el.innerHTML = `
    <div class="panel">
      <h2>🖼️ Imágenes importantes</h2>
      <p class="sub">Guarda aquí lo que quieras repasar: esquemas de señales, apuntes, fotos de la autoescuela, tablas… y pregúntale a Gemini cualquier duda sobre cada una.</p>
      <div class="imup">
        <label class="btn primary big">📷 Subir imágenes<input type="file" id="impFile" accept="image/*" multiple hidden></label>
        <button class="btn big" id="impPegar">📋 Pegar</button>
      </div>
      <small class="sub" style="display:block;margin-top:6px">En el PC también puedes arrastrarlas aquí o pegarlas con Ctrl + V.</small>
    </div>
    ${
      imps.length
        ? `<div class="panel">
      <input class="imbus" id="impBus" type="search" placeholder="🔎 Buscar por título, notas o tema…" value="${esc(impFiltro)}">
      ${temas.length ? `<div class="chips" style="margin-top:10px"><button class="chip ${!impTema ? 'on' : ''}" data-imt="">Todas ${imps.length}</button>${temas.map(t => `<button class="chip ${impTema === t ? 'on' : ''}" data-imt="${esc(t)}">${esc(t)} ${imps.filter(i => i.tema === t).length}</button>`).join('')}</div>` : ''}
      ${barraDescarga(lista)}
      <div class="imgrid ${impSel ? 'eligiendo' : ''}">${
        lista
          .map(
            i => `<button class="imcard ${impSel?.has(i.id) ? 'sel' : ''}" data-imp-open="${i.id}">
          <span class="imfoto"><img src="${impURL(i)}" alt="" loading="lazy">${impSel ? `<span class="imcheck">${impSel.has(i.id) ? '✓' : ''}</span>` : ''}</span>
          <span class="imtit">${esc(i.titulo || 'Sin título')}</span>
          <span class="immeta">${i.tema ? esc(i.tema) + ' · ' : ''}${i.chat?.length ? `💬 ${i.chat.filter(m => m.rol === 'yo').length}` : new Date(i.t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>
        </button>`
          )
          .join('') || '<p class="sub">No hay ninguna con ese filtro.</p>'
      }</div>
    </div>`
        : `<div class="empty"><div class="big">🖼️</div><h3>Aún no tienes imágenes</h3><p>Sube las que quieras tener a mano para repasar.</p></div>`
    }`;
}
const IMP_RAPIDAS = [
  'Explícame esta imagen',
  '¿Qué tengo que saber de esto para el examen?',
  'Hazme una pregunta tipo DGT sobre esto',
  'Dame un truco para recordarlo',
];
function pintarImp(x) {
  const cargando = impCargando.has(x.id);
  const msgs = (x.chat || [])
    .map((m, k) => {
      if (m.quiz) {
        const qz = m.quiz,
          res = m.resp;
        return `<div class="cmsg ia quiz"><b>📝 Pregunta tipo DGT</b><p>${esc(qz.pregunta)}</p><div class="qopts">${qz.opciones
          .map((o, j) => {
            const L = LETRAS[j];
            const cls = res ? (L === qz.correcta ? 'ok' : res === L ? 'bad' : 'dim') : '';
            return `<button data-impq="${k}" data-l="${L}" class="${cls}" ${res ? 'disabled' : ''}><span class="l">${L}</span><span class="t">${esc(o)}</span></button>`;
          })
          .join('')}</div>
        ${res ? `<p class="qres ${res === qz.correcta ? 'good' : 'badf'}">${res === qz.correcta ? '✅ ¡Bien!' : `❌ Era la ${qz.correcta}.`} ${esc(qz.explicacion || '')}</p>` : ''}</div>`;
      }
      return `<div class="cmsg ${m.rol === 'yo' ? 'yo' : 'ia'}">${esc(m.texto).replace(/\n/g, '<br>')}</div>`;
    })
    .join('');
  $('#vImagenes').innerHTML = `
    <div class="panel impdet">
      ${(() => {
        const l = impVisibles(),
          k = l.indexOf(x);
        return `<div class="imhead2">
        <button class="btn" data-imp="volver">‹ Volver</button>
        <span class="impos">${k >= 0 ? `${k + 1} de ${l.length}` : ''}</span>
        <button class="icon-btn" data-imp="prev" title="Anterior (←)" ${k <= 0 ? 'disabled' : ''}>‹</button>
        <button class="icon-btn" data-imp="next" title="Siguiente (→)" ${k < 0 || k >= l.length - 1 ? 'disabled' : ''}>›</button>
        <button class="icon-btn" data-imp="bajar1" title="Descargar esta imagen">⬇️</button>
        <button class="icon-btn" data-imp="borrar" title="Borrar imagen">🗑️</button>
      </div>`;
      })()}
      <button class="imgrande" data-imp="zoom"><img src="${impURL(x)}" alt=""></button>
      <input class="imtitin" id="impTitulo" placeholder="Ponle un título (p. ej. Señales de prioridad)" value="${esc(x.titulo)}">
      <select id="impTemaSel" class="imsel"><option value="">Sin tema</option>${TEMAS.map(t => `<option ${x.tema === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <textarea id="impNota" class="imnota" rows="3" placeholder="Tus notas sobre esta imagen…">${esc(x.nota)}</textarea>
    </div>
    <div class="panel"><div class="chat impchat">
      <div class="chat-h"><h4>💬 Pregúntale a Gemini sobre esta imagen</h4>${x.chat?.length ? `<button class="mini" data-imp="limpiar">🗑 Borrar</button>` : ''}</div>
      ${msgs || cargando ? `<div class="chat-msgs">${msgs}${cargando ? '<div class="cmsg ia esc"><span></span><span></span><span></span></div>' : ''}</div>` : `<p class="chat-v">Pregunta lo que quieras: qué significa, cómo se aplica, que te lo explique más fácil o que te ponga a prueba. Cada mensaje gasta 1 consulta de Gemini.</p>`}
      <div class="chat-chips">${IMP_RAPIDAS.map(t => `<button class="mini ${/DGT/.test(t) ? 'qz' : ''}" data-imp-sug="${esc(t)}" ${cargando ? 'disabled' : ''}>${/DGT/.test(t) ? '📝 ' : ''}${esc(t)}</button>`).join('')}</div>
      <div class="chat-in"><input type="text" id="impPreg" placeholder="Escribe tu duda…" maxlength="500" ${cargando ? 'disabled' : ''}><button class="btn primary" data-imp="enviar" ${cargando ? 'disabled' : ''}>Enviar</button></div>
      <small class="iawarn mini">⚠️ Las respuestas de la IA no son 100% seguras y pueden tener errores. Ante la duda, consulta a tu profesor.</small>
    </div></div>`;
}
async function preguntarImp(x, texto) {
  texto = (texto || '').trim();
  if (!texto || impCargando.has(x.id)) return;
  if (!hayIA())
    return toast(
      getKey() ? `🪫 Sin cuota de Gemini hasta las ${horaReset()}` : 'Pon tu API key de Gemini en ⚙️'
    );
  const quiz = /pregunta tipo dgt|ponme a prueba|hazme una pregunta/i.test(texto);
  x.chat = x.chat || [];
  x.chat.push({ rol: 'yo', texto });
  impCargando.add(x.id);
  pintarImp(x);
  bajarImpChat();
  try {
    const hist = x.chat
      .filter(m => !m.quiz)
      .slice(-9, -1)
      .map(m => `${m.rol === 'yo' ? 'Alumno' : 'Profesor'}: ${m.texto}`)
      .join('\n');
    const base = `Eres un profesor de autoescuela en España, cercano y muy claro, preparando al alumno para el examen teórico del permiso B de la DGT. El alumno ha guardado esta imagen para repasar${x.titulo ? ` (título: "${x.titulo}")` : ''}${x.tema ? ` del tema ${x.tema}` : ''}${x.nota ? `. Sus notas: "${x.nota}"` : ''}.
Aplica la normativa española vigente, incluida la reforma del Reglamento General de Circulación de 2026. Si algo de la imagen está desactualizado, avísale. Si no estás seguro de algo, dilo. No uses HTML ni markdown.`;
    const parts = [{ inline_data: { mime_type: 'image/jpeg', data: await impB64(x) } }];
    if (quiz) {
      const o = await geminiJSON(
        [
          ...parts,
          {
            text: `${base}
Crea UNA pregunta tipo test como las del examen de la DGT sobre lo que aparece en la imagen: enunciado formal, 3 opciones creíbles y parecidas (nada obvias), solo una correcta.
Responde SOLO con JSON: {"pregunta":"...","opciones":["...","...","..."],"correcta":"A|B|C","explicacion":"por qué es la correcta y por qué no las otras, 2-3 frases"}`,
          },
        ],
        0.7
      );
      const ops = (Array.isArray(o.opciones) ? o.opciones : [])
        .map(t => limpiarIA(String(t).replace(/^[A-D][).:-]\s*/i, '')))
        .slice(0, 3);
      const L = String(o.correcta || '')
        .trim()
        .toUpperCase()[0];
      if (!o.pregunta || ops.length < 2 || !'ABC'.slice(0, ops.length).includes(L))
        throw new Error('La pregunta no ha salido bien, prueba otra vez');
      x.chat.push({
        rol: 'ia',
        quiz: {
          pregunta: limpiarIA(o.pregunta),
          opciones: ops,
          correcta: L,
          explicacion: limpiarIA(o.explicacion || ''),
        },
      });
    } else {
      const o = await geminiJSON(
        [
          ...parts,
          {
            text: `${base}
${hist ? `Conversación hasta ahora:\n${hist}\n` : ''}Nuevo mensaje del alumno: "${texto}"
Responde en español, sencillo y con ejemplos si ayudan (máximo 180 palabras).
Responde SOLO con JSON: {"respuesta":"..."}`,
          },
        ],
        0.5
      );
      x.chat.push({ rol: 'ia', texto: limpiarIA(o.respuesta || 'No he podido responder, prueba otra vez.') });
    }
    x.chat = x.chat.slice(-40);
    await guardarImp(x);
  } catch (e) {
    x.chat.pop();
    if (e.cuota) marcarSinCuota(e.cuota);
    else toast('No se pudo responder: ' + e.message, 3500);
  }
  impCargando.delete(x.id);
  if (impAbierta === x.id && document.body.dataset.v === 'imagenes') {
    pintarImp(x);
    bajarImpChat();
  }
  if (document.hidden) avisar('💬 Respuesta sobre tu imagen', x.titulo || 'Imagen importante');
}
function bajarImpChat() {
  setTimeout(() => {
    const c = document.querySelector('#vImagenes .chat-msgs');
    c?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, 60);
}
$('#vImagenes').addEventListener('click', async e => {
  const t = e.target;
  const dl = t.closest('[data-impd]')?.dataset.impd;
  if (dl) {
    if (dl === 'modo') impSel = new Set();
    if (dl === 'salir') impSel = null;
    if (dl === 'todas') impSel = new Set(impVisibles().map(i => i.id));
    if (dl === 'ninguna') impSel = new Set();
    if (['modo', 'salir', 'todas', 'ninguna'].includes(dl)) {
      impArchivo = null;
      return renderImagenes();
    }
    if (dl === 'img' || dl === 'pdf') return prepararDescarga(dl);
    if (dl === 'compartir' || dl === 'bajar') return guardarDescarga(dl);
    return;
  }
  const ab = t.closest('[data-imp-open]');
  if (ab && impSel) {
    // en modo descargar, tocar una imagen la marca o desmarca en vez de abrirla
    const id = ab.dataset.impOpen;
    impSel.has(id) ? impSel.delete(id) : impSel.add(id);
    impArchivo = null;
    return renderImagenes();
  }
  if (ab) {
    impAbierta = ab.dataset.impOpen;
    renderImagenes();
    return window.scrollTo({ top: 0 });
  }
  const tm = t.closest('[data-imt]');
  if (tm) {
    impTema = tm.dataset.imt;
    return renderImagenes();
  }
  if (t.closest('#impPegar')) {
    if (!navigator.clipboard?.read) return toast('Pulsa Ctrl + V para pegar la imagen', 3000);
    try {
      const fs = [];
      for (const it of await navigator.clipboard.read())
        for (const ty of it.types)
          if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'pegada.png', { type: ty }));
      return fs.length ? subirImps(fs) : toast('No hay ninguna imagen copiada');
    } catch {
      return toast('No se pudo leer el portapapeles. Prueba con Ctrl + V', 3500);
    }
  }
  const x = imps.find(i => i.id === impAbierta);
  const sug = t.closest('[data-imp-sug]');
  if (sug && x) return preguntarImp(x, sug.dataset.impSug);
  const qz = t.closest('[data-impq]');
  if (qz && x) {
    const m = x.chat[+qz.dataset.impq];
    if (m?.quiz && !m.resp) {
      m.resp = qz.dataset.l;
      await guardarImp(x);
      pintarImp(x);
    }
    return;
  }
  const a = t.closest('[data-imp]')?.dataset.imp;
  if (!a) return;
  if (a === 'volver') {
    impAbierta = null;
    renderImagenes();
    return window.scrollTo({ top: 0 });
  }
  if (a === 'prev' || a === 'next') return moverImp(a === 'prev' ? -1 : 1);
  if (a === 'bajar1') {
    // una sola imagen: en el móvil, menú de compartir (Guardar imagen → Fotos); en el PC, descarga
    const f = archivoDeImagen(x, 0);
    if (puedeCompartirArchivos([f]))
      return navigator.share({ files: [f] }).catch(e => e.name !== 'AbortError' && bajarArchivo(f));
    return bajarArchivo(f);
  }
  if (!x) return;
  if (a === 'zoom') {
    $('#lb img').src = impURL(x);
    $('#lb').classList.add('open');
  }
  if (a === 'enviar') {
    const inp = $('#impPreg');
    const v = inp.value;
    inp.value = '';
    preguntarImp(x, v);
  }
  if (a === 'limpiar' && confirm('¿Borrar la conversación de esta imagen?')) {
    x.chat = [];
    await guardarImp(x);
    pintarImp(x);
  }
  if (a === 'borrar' && confirm('¿Borrar esta imagen? No se puede deshacer.')) {
    await borrarImp(x);
    impAbierta = null;
    renderImagenes();
    toast('Imagen borrada');
  }
});
$('#vImagenes').addEventListener('change', async e => {
  if (e.target.id === 'impFile') {
    const fs = e.target.files;
    await subirImps(fs);
    e.target.value = '';
    return;
  }
  const x = imps.find(i => i.id === impAbierta);
  if (!x) return;
  if (e.target.id === 'impTitulo') {
    x.titulo = e.target.value.trim().slice(0, 80);
    await guardarImp(x);
  }
  if (e.target.id === 'impTemaSel') {
    x.tema = e.target.value;
    await guardarImp(x);
  }
  if (e.target.id === 'impNota') {
    x.nota = e.target.value.slice(0, 2000);
    await guardarImp(x);
  }
});
$('#vImagenes').addEventListener('input', e => {
  if (e.target.id === 'impBus') {
    impFiltro = e.target.value;
    clearTimeout(e.target._t);
    e.target._t = setTimeout(() => {
      renderImagenes();
      const i = $('#impBus');
      if (i) {
        i.focus();
        i.setSelectionRange(i.value.length, i.value.length);
      }
    }, 250);
  }
});
$('#vImagenes').addEventListener('keydown', e => {
  if (e.target.id === 'impPreg' && e.key === 'Enter') {
    e.preventDefault();
    $('#vImagenes [data-imp=enviar]')?.click();
  }
});
$('#vImagenes').addEventListener('dragover', e => {
  e.preventDefault();
});
$('#vImagenes').addEventListener('drop', e => {
  e.preventDefault();
  if (e.dataTransfer?.files?.length) subirImps(e.dataTransfer.files);
});

// ---- Navegación ----
function irVista(v) {
  document.body.dataset.v = v;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'errores') renderErrores();
  if (v === 'practicar') renderPracticar();
  if (v === 'examen') renderExamen();
  if (v === 'juegos') renderJuegos();
  if (v === 'imagenes') renderImagenes();
  if (v === 'fallos') pintarHoy();
  window.scrollTo({ top: 0 });
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) irVista(b.dataset.v);
});

// ---- Imagen de la pregunta (recorte sin las respuestas) ----
function validarCaja(b) {
  if (!Array.isArray(b) || b.length !== 4) return null;
  const n = b.map(Number);
  if (n.some(v => !isFinite(v) || v < 0 || v > 1000)) return null;
  const [y0, x0, y1, x1] = n;
  return y1 - y0 >= 30 && x1 - x0 >= 30 ? n : null;
}
function leerFigura(o) {
  const box = validarCaja(o.zona_imagen);
  return { necesita: !!o.necesita_imagen && !!box, box };
}
const PROMPT_FIGURA = `La imagen es una captura de una pregunta de test del carné de conducir (DGT).
¿Hace falta VER la imagen/figura de la pregunta para poder responder (una señal, una foto de una situación de tráfico o de la vía, marcas viales, gestos de un agente, un panel…)? Si el enunciado se refiere a ella (\"en esta vía\", \"esta señal\", \"en esta situación\", \"el vehículo rojo\"…) es SIEMPRE true. Solo es false si la imagen es decorativa o la pregunta se entiende solo con el texto.
Si hace falta, da la caja de SOLO esa figura como [ymin, xmin, ymax, xmax] normalizada de 0 a 1000, sin incluir el texto de la pregunta, las opciones ni las marcas de acierto/fallo.
Responde SOLO con JSON: {"necesita_imagen":true,"zona_imagen":[ymin,xmin,ymax,xmax]} o {"necesita_imagen":false,"zona_imagen":null}`;
const figCache = new Map();
async function figuraURL(it) {
  const box = it.figura?.box;
  if (!box || !it.img) return null;
  const k = it.id + '|' + box.join(',');
  if (figCache.has(k)) return figCache.get(k);
  const im = new Image();
  im.src = imgURL(it);
  await im.decode();
  const W = im.naturalWidth,
    H = im.naturalHeight,
    pad = Math.round(Math.min(W, H) * 0.01);
  const [y0, x0, y1, x1] = box;
  const sx = Math.max(0, (x0 / 1000) * W - pad),
    sy = Math.max(0, (y0 / 1000) * H - pad);
  const sw = Math.min(W, (x1 / 1000) * W + pad) - sx,
    sh = Math.min(H, (y1 / 1000) * H + pad) - sy;
  const c = document.createElement('canvas');
  c.width = Math.round(sw);
  c.height = Math.round(sh);
  c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const d = c.toDataURL('image/jpeg', 0.9);
  figCache.set(k, d);
  return d;
}
function cargarFiguras(root) {
  root.querySelectorAll('img[data-fig]').forEach(async im => {
    const it = items.find(i => i.id === im.dataset.fig);
    try {
      const u = it && (await figuraURL(it));
      if (u) {
        im.src = u;
        return;
      }
    } catch {}
    im.closest('.pfig')?.remove();
  });
}
/* Detección SIN IA: el texto de la pregunta dice si hace falta la imagen,
   y la figura se localiza buscando la zona de imagen más grande encima del enunciado */
const RE_FIG = new RegExp(
  [
    '\\b(esta|este|estas|estos|dicha|dicho) (senal|senales|marca|marcas|panel|paneles|semaforo|semaforos|situacion|vehiculo|vehiculos|cruce|interseccion|via|carril|carriles|agente|gesto|turismo|turismos|camion|motocicleta|conductor|glorieta|calzada|linea|lineas|flecha|flechas|indicacion|luz|luces|placa|baliza|imagen|figura|foto|fotografia|grafico)\\b',
    '\\b(la|en la|segun la|de la|observe la|vea la) (imagen|figura|fotografia|foto)\\b',
    '\\bvehiculo (rojo|azul|blanco|amarillo|verde|gris|negro|naranja)\\b',
    '\\b(senal|senales|marca vial|marcas viales) (que se muestra|mostrada|de la imagen|representada)',
  ].join('|')
);
const necesitaPorTexto = it => it.tema === 'Señales' || RE_FIG.test(norm(it.pregunta || ''));
// Busca la figura de la pregunta (señal, foto de la vía...) sin IA: binariza la captura, busca
// componentes conexas grandes por encima de la primera línea de texto que detecta el OCR y se
// queda con la caja que mejor encaja. No es perfecto, pero acierta en la mayoría de capturas de AEOL.
function cajaFigura(px, W, H, lineas, pregunta) {
  const txt = new Uint8Array(W * H);
  for (const l of lineas) {
    if (!l.text || l.text.trim().length < 2) continue;
    const { x0, y0, x1, y1 } = l.bbox;
    for (let y = Math.max(0, Math.floor(y0) - 1); y < Math.min(H, Math.ceil(y1) + 1); y++)
      for (let x = Math.max(0, Math.floor(x0) - 1); x < Math.min(W, Math.ceil(x1) + 1); x++)
        txt[y * W + x] = 1;
  }
  // la figura va encima del enunciado: busco la primera línea de la pregunta
  let tope = H;
  const pal = norm(pregunta)
    .split(' ')
    .filter(w => w.length > 3)
    .slice(0, 5);
  if (pal.length)
    for (const l of lineas) {
      const t = norm(l.text),
        hits = pal.filter(w => t.includes(w)).length;
      if (hits >= Math.min(2, pal.length)) tope = Math.min(tope, Math.floor(l.bbox.y0));
    }
  // color de fondo = el más repetido
  const hist = new Map();
  for (let i = 0; i < W * H; i++) {
    const k = ((px[i * 4] >> 4) << 8) | ((px[i * 4 + 1] >> 4) << 4) | (px[i * 4 + 2] >> 4);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  let bgk = 0,
    bgn = 0;
  hist.forEach((n, k) => {
    if (n > bgn) {
      bgn = n;
      bgk = k;
    }
  });
  const bg = [((bgk >> 8) & 15) * 16 + 8, ((bgk >> 4) & 15) * 16 + 8, (bgk & 15) * 16 + 8];
  // píxeles "de imagen" (distintos del fondo y que no son texto), con un pequeño engorde para unir trozos
  const raw = new Uint8Array(W * H);
  for (let y = 0; y < tope; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (txt[i]) continue;
      if (
        Math.abs(px[i * 4] - bg[0]) + Math.abs(px[i * 4 + 1] - bg[1]) + Math.abs(px[i * 4 + 2] - bg[2]) >
        60
      )
        raw[i] = 1;
    }
  const busy = new Uint8Array(W * H),
    R = 2;
  for (let y = 0; y < tope; y++)
    for (let x = 0; x < W; x++) {
      if (!raw[y * W + x]) continue;
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const yy = y + dy,
            xx = x + dx;
          if (yy >= 0 && yy < tope && xx >= 0 && xx < W) busy[yy * W + xx] = 1;
        }
    }
  // zonas conectadas: me quedo con la más grande que parezca una figura
  const vis = new Uint8Array(W * H);
  let mejor = null;
  for (let s = 0; s < W * H; s++) {
    if (!busy[s] || vis[s]) continue;
    let x0 = W,
      y0 = H,
      x1 = 0,
      y1 = 0,
      n = 0;
    const pila = [s];
    vis[s] = 1;
    while (pila.length) {
      const i = pila.pop(),
        x = i % W,
        y = (i / W) | 0;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= W * H || vis[j] || !busy[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue;
        vis[j] = 1;
        pila.push(j);
      }
    }
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1;
    if (h < H * 0.07 || w < W * 0.15 || w / h > 6 || h / w > 6) continue;
    const punt = n; // superficie ocupada
    if (!mejor || punt > mejor.punt) mejor = { punt, x0, y0, x1, y1 };
  }
  return {
    box: mejor
      ? [
          (mejor.y0 / H) * 1000,
          (mejor.x0 / W) * 1000,
          ((mejor.y1 + 1) / H) * 1000,
          ((mejor.x1 + 1) / W) * 1000,
        ].map(Math.round)
      : null,
    tope: tope < H ? Math.round((tope / H) * 1000) : null,
  };
}

async function figuraLocal(it, progreso, forzar) {
  if (!it.img || (!forzar && !necesitaPorTexto(it))) return { necesita: false, box: null, local: true };
  const im = new Image();
  im.src = imgURL(it);
  await im.decode();
  const W0 = im.naturalWidth,
    H0 = im.naturalHeight,
    W = 240,
    k = W / W0,
    H = Math.max(1, Math.round(H0 * k));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0, W, H);
  const px = x.getImageData(0, 0, W, H).data;
  let lineas = [];
  try {
    const d = await ocrDatos(it.img, progreso, 40000);
    lineas = (d.lines || []).map(l => ({
      text: l.text,
      bbox: { x0: l.bbox.x0 * k, y0: l.bbox.y0 * k, x1: l.bbox.x1 * k, y1: l.bbox.y1 * k },
    }));
    if (!it.ocr) it.ocr = d.text;
  } catch {}
  const r = cajaFigura(px, W, H, lineas, it.pregunta || '');
  let box = r.box;
  // si no encuentra una figura clara pero sí dónde empieza el enunciado, enseña todo lo que hay encima (ahí no están las respuestas)
  if (!box && r.tope && r.tope > 120) box = [0, 0, r.tope - 4, 1000];
  return { necesita: !!box, box, local: true, v: 2 };
}
const hayIA = () => !!getKey() && !cuotaAgotada();
const PROMPT_FIGURA_FORZADA = `La imagen es una captura de una pregunta de test del carné de conducir (DGT). Esta pregunta NECESITA ver su figura (foto de la vía, señal, situación…).
Da la caja de SOLO esa figura como [ymin, xmin, ymax, xmax] normalizada de 0 a 1000, sin el texto de la pregunta, las opciones ni las marcas de acierto/fallo.
Responde SOLO con JSON: {"zona_imagen":[ymin,xmin,ymax,xmax]}`;
async function buscarFiguraForzada(it) {
  if (hayIA()) {
    try {
      const o = await geminiJSON(
        [
          { inline_data: { mime_type: 'image/jpeg', data: await blobToB64(it.img) } },
          { text: PROMPT_FIGURA_FORZADA },
        ],
        0.1
      );
      const f = leerFigura({ necesita_imagen: true, zona_imagen: o.zona_imagen });
      if (f.necesita) return f;
    } catch (e) {
      if (e.cuota && e.cuota !== 'minuto') marcarSinCuota(e.cuota);
    }
  }
  return figuraLocal(it, null, true);
}
// Gemini dijo "no hace falta imagen" pero el enunciado dice claramente lo contrario ("en esta vía", "esta señal"…)
const dudaFigura = it =>
  !!it.figura &&
  !it.figura.necesita &&
  !it.figura.manual &&
  (it.figura.local ? !it.figura.v && necesitaPorTexto(it) : RE_FIG.test(norm(it.pregunta || ''))); // las búsquedas sin IA antiguas se repiten con el método mejorado
let revisandoFig = false,
  figProg = '';
async function revisarFiguras() {
  if (revisandoFig) return;
  let ia = hayIA();
  const lista = practicables()
    .filter(i => i.img && (i.figura === undefined || (ia && i.figura.local)))
    .sort((a, b) => (b.tema === 'Señales') - (a.tema === 'Señales'));
  if (!lista.length) return;
  const msg = ia
    ? `Voy a mirar con Gemini en ${lista.length} pregunta${lista.length > 1 ? 's' : ''} si hace falta ver su imagen (empiezo por las de señales). Gasta 1 consulta por pregunta. ¿Seguir?`
    : `Sin cuota de Gemini: voy a buscar las imágenes sin IA en ${lista.length} pregunta${lista.length > 1 ? 's' : ''}. Es gratis pero tarda unos segundos por pregunta y es algo menos preciso. ¿Seguir?`;
  if (!confirm(msg)) return;
  revisandoFig = true;
  let n = 0,
    con = 0;
  for (const it of lista) {
    if (ia && cuotaAgotada()) ia = false;
    if (!ia && it.figura?.local) continue;
    figProg = `${n}/${lista.length}${ia ? '' : ' sin IA'}`;
    if (!prac) renderPracticar();
    try {
      if (ia) {
        const o = await geminiJSON(
          [
            { inline_data: { mime_type: 'image/jpeg', data: await blobToB64(it.img) } },
            { text: PROMPT_FIGURA },
          ],
          0.1
        );
        it.figura = leerFigura(o);
      } else it.figura = await figuraLocal(it);
      await dbPut(it);
      n++;
      if (it.figura.necesita) con++;
    } catch (e) {
      if (e.cuota === 'minuto') {
        await sleep(e.espera * 1000 + 500);
        continue;
      }
      if (e.cuota) {
        // se acabó la cuota: sigo sin IA con el resto
        marcarSinCuota(e.cuota);
        ia = false;
        try {
          it.figura = await figuraLocal(it);
          await dbPut(it);
          n++;
          if (it.figura.necesita) con++;
        } catch {}
      }
    }
  }
  revisandoFig = false;
  if (!prac) renderPracticar();
  toast(
    `🖼 ${n} revisada${n !== 1 ? 's' : ''}: ${con} mostrará${con !== 1 ? 'n' : ''} su imagen al practicar`,
    4000
  );
  avisar('🖼 Revisión de imágenes terminada', `${con} preguntas mostrarán su imagen al practicar`);
}

// ---- Practicar (sin IA) ----
let prac = null;
let pracCfg = { tema: 'Todos', n: 10, orden: 'debiles', examen: false };
try {
  Object.assign(pracCfg, JSON.parse(ls.get('pracCfg') || '{}'));
} catch {}
const guardarCfg = () => ls.set('pracCfg', JSON.stringify(pracCfg));
const practicables = () =>
  items.filter(
    i => i.estado === 'ok' && (i.opciones || []).length >= 2 && i.opciones.some(o => o.letra === i.correcta)
  );
const debilidad = i => {
  const p = i.prac || {};
  return (
    ((i.veces || 1) - 1) * 3 +
    (p.fallos || 0) * 2 -
    (p.aciertos || 0) -
    (p.racha || 0) * 3 +
    (p.ultima ? 0 : 4) +
    Math.random()
  );
};
// Fisher–Yates: la forma correcta de barajar (sort con Math.random() da resultados sesgados).
const barajar = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
function statsPractica() {
  let a = 0,
    f = 0,
    dom = 0;
  items.forEach(i => {
    const p = i.prac;
    if (p) {
      a += p.aciertos || 0;
      f += p.fallos || 0;
      if (p.racha >= 3) dom++;
    }
  });
  return { a, f, dom, prec: a + f ? Math.round((a / (a + f)) * 100) : null };
}

/* Modo aleatorio por "vueltas": no repite una pregunta hasta que hayan salido todas */
function vistasAzar() {
  try {
    return new Set(JSON.parse(ls.get('vistasAzar') || '[]'));
  } catch {
    return new Set();
  }
}
const guardarVistas = v =>
  ls.set('vistasAzar', JSON.stringify([...v].filter(id => items.some(i => i.id === id))));
// Al practicar no tiene sentido que salgan dos versiones de la misma pregunta: se agrupan por
// huella de imagen parecida + texto casi igual.
function quitarRepetidas(lista) {
  const out = [];
  // repetida = misma captura (imagen casi igual) y mismo texto; preguntas con el mismo texto pero otra imagen (otra señal) se quedan
  const misma = (a, b) =>
    (a.sha && a.sha === b.sha) ||
    (hamming(a.hash, b.hash) <= 20 && jaccard(textoPregunta(a), textoPregunta(b)) >= 0.85);
  for (const it of lista) if (!out.some(o => misma(o, it))) out.push(it);
  return out;
}
function poolPractica() {
  let pool = practicables();
  if (pracCfg.tema !== 'Todos') pool = pool.filter(i => (i.tema || 'Otros') === pracCfg.tema);
  return quitarRepetidas(pool);
}
function empezarPractica(ids) {
  let pool = practicables();
  if (ids) pool = barajar(pool.filter(i => ids.includes(i.id)));
  else {
    pool = poolPractica();
    const n = pracCfg.n || pool.length;
    if (pracCfg.orden === 'tocan') {
      pool = pool
        .filter(tocaRepasar)
        .sort((a, b) => atraso(b) - atraso(a))
        .slice(0, n);
      if (!pool.length) return toast('✅ ¡Estás al día! Hoy no te toca repasar ninguna');
    } else if (pracCfg.orden === 'debiles')
      pool = pool.sort((a, b) => debilidad(b) - debilidad(a)).slice(0, n);
    else {
      const vistas = vistasAzar();
      let elegidas = barajar(pool.filter(i => !vistas.has(i.id))).slice(0, n);
      if (elegidas.length < n) {
        // vuelta completada: empieza otra, rellenando con las que hace más tiempo que no salen
        pool.forEach(i => vistas.delete(i.id));
        guardarVistas(vistas);
        const resto = pool
          .filter(i => !elegidas.includes(i))
          .sort((a, b) => (a.prac?.ultima || 0) - (b.prac?.ultima || 0));
        elegidas = elegidas.concat(resto.slice(0, n - elegidas.length));
        toast('🔀 Ya te habían salido todas: empieza una vuelta nueva');
      }
      pool = elegidas;
    }
    barajar(pool);
  }
  if (!pool.length) return toast('No hay preguntas con esos filtros');
  prac = {
    cola: pool.map(i => i.id),
    i: 0,
    resp: {},
    examen: ids ? false : pracCfg.examen,
    inicio: Date.now(),
  };
  prac.limite = prac.examen && pracCfg.tiempo ? Date.now() + pool.length * 60000 : null;
  renderPracticar();
  window.scrollTo({ top: 0 });
}
async function responder(letra) {
  if (!prac || prac.fin) return;
  const id = prac.cola[prac.i];
  if (prac.resp[id]) return;
  const it = items.find(x => x.id === id);
  if (!it) return;
  prac.resp[id] = letra;
  {
    const v = vistasAzar();
    v.add(id);
    guardarVistas(v);
  }
  const p = it.prac || { aciertos: 0, fallos: 0, racha: 0 };
  if (letra === it.correcta) {
    p.aciertos++;
    p.racha++;
  } else {
    p.fallos++;
    p.racha = 0;
  }
  if (!prac.examen && ajustes.autoSig && letra === it.correcta) {
    const yo = prac.i;
    setTimeout(() => {
      if (prac && !prac.fin && prac.i === yo) siguiente();
    }, 1300);
  }
  apuntarHistorial(letra === it.correcta, it.tema);
  pintarHoy();
  p.ultima = Date.now();
  it.prac = p;
  dbPut(it);
  renderPracticar();
  if (prac.examen)
    setTimeout(() => {
      // en examen: salta sola a la siguiente sin responder; si no queda ninguna, corrige
      if (!prac || prac.fin) return;
      const k = siguienteSinResponder(prac.i);
      k < 0 ? terminarPractica(true) : irPregunta(k);
    }, 350);
}
const sinResponder = () => prac.cola.filter(id => !prac.resp[id]).length;
function siguienteSinResponder(desde) {
  const n = prac.cola.length;
  for (let s = 1; s <= n; s++) {
    const k = (desde + s) % n;
    if (!prac.resp[prac.cola[k]]) return k;
  }
  return -1;
}
function irPregunta(k) {
  if (!prac || prac.fin) return;
  prac.i = Math.max(0, Math.min(prac.cola.length - 1, k));
  renderPracticar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function siguiente() {
  if (!prac) return;
  if (prac.i < prac.cola.length - 1) return irPregunta(prac.i + 1);
  const k = siguienteSinResponder(prac.i);
  if (k >= 0) {
    const f = sinResponder();
    toast(`Te falta${f > 1 ? 'n' : ''} ${f} por responder`);
    return irPregunta(k);
  }
  terminarPractica(true);
}
function terminarPractica(sinPreguntar) {
  const f = sinResponder();
  if (
    f &&
    !sinPreguntar &&
    !confirm(`Te quedan ${f} pregunta${f > 1 ? 's' : ''} sin responder y contarán como fallo. ¿Terminar ya?`)
  )
    return;
  prac.fin = true;
  prac.grid = false;
  prac.fin_t = Date.now();
  if (prac.examen) {
    // los simulacros se apuntan en Mi examen
    const mal = prac.cola.filter(id => prac.resp[id] !== items.find(i => i.id === id)?.correcta).length;
    apuntarExamen(mal, prac.cola.length, 'app');
  }
  renderPracticar();
  window.scrollTo({ top: 0 });
}

function renderPracticar() {
  const el = $('#vPracticar');
  if (!prac) {
    const pool = practicables(),
      sp = statsPractica(),
      sinIA = items.filter(i => i.estado === 'basico').length;
    const nuevas = pool.filter(i => !i.prac).length;
    const cabecera = `<div class="panel">
      <h2>✍️ Practicar</h2>
      <p class="sub">Responde tus fallos sin ayuda y comprueba si ya te los sabes. No usa IA ni gasta cuota.</p>
      <div class="kpis">
        <div class="kpi"><b>${pool.length}</b><small>preguntas</small></div>
        <div class="kpi"><b>${nuevas}</b><small>sin practicar</small></div>
        <div class="kpi"><b>${sp.prec === null ? '–' : sp.prec + '%'}</b><small>aciertos</small></div>
        <div class="kpi"><b>${sp.dom}</b><small>dominadas ⭐</small></div>
      </div></div>`;
    if (!pool.length) {
      el.innerHTML =
        cabecera +
        `<div class="panel empty"><div class="big">✍️</div><h3>Aún no hay preguntas para practicar</h3>
        Necesitas fallos analizados con la respuesta correcta.${sinIA ? `<br>Tienes ${sinIA} guardado${sinIA > 1 ? 's' : ''} sin IA: complétalos con Gemini para poder practicarlos.` : ''}</div>`;
      return;
    }
    const cnt = {};
    pool.forEach(i => {
      const t = i.tema || 'Otros';
      cnt[t] = (cnt[t] || 0) + 1;
    });
    const temas = ['Todos', ...TEMAS.filter(t => cnt[t])];
    if (!temas.includes(pracCfg.tema)) pracCfg.tema = 'Todos';
    const disp = poolPractica().length;
    const vistas = vistasAzar(),
      quedan = poolPractica().filter(i => !vistas.has(i.id)).length;
    const n = pracCfg.n ? Math.min(pracCfg.n, disp) : disp;
    const seg = (k, ops) =>
      `<div class="seg" data-cfg="${k}">${ops.map(([v, t]) => `<button data-val="${v}" class="${String(pracCfg[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    el.innerHTML =
      cabecera +
      `<div class="panel">
      <h3 class="lbl">Tema</h3>
      <div class="chips wrap" data-cfg="tema">${temas.map(t => `<button class="chip ${t === pracCfg.tema ? 'on' : ''}" data-val="${esc(t)}">${esc(t)}<b>${t === 'Todos' ? pool.length : cnt[t]}</b></button>`).join('')}</div>
      <h3 class="lbl">Número de preguntas</h3>
      ${seg('n', [
        [5, '5'],
        [10, '10'],
        [20, '20'],
        [30, '30'],
        [0, 'Todas'],
      ])}
      <h3 class="lbl">Qué preguntas</h3>
      ${seg('orden', [
        ['tocan', '📆 Las que tocan'],
        ['debiles', '🎯 Más falladas'],
        ['azar', '🔀 Al azar'],
      ])}
      ${pracCfg.orden === 'tocan' ? `<p class="sub" style="margin:10px 0 0">📆 Repaso espaciado: cada pregunta vuelve cuando toca (al día siguiente, a los 3 días, a la semana…) según cuántas veces seguidas la aciertes. Hoy te tocan <b style="color:var(--txt)">${poolPractica().filter(tocaRepasar).length}</b>.</p>` : ''}
      ${pracCfg.orden === 'azar' ? `<p class="sub" style="margin:10px 0 0">🔀 No se repite ninguna hasta que salgan todas. En esta vuelta te quedan <b style="color:var(--txt)">${quedan}</b> de ${disp} sin salir.${quedan < disp ? ' <button class="mini" data-pa="reiniciarVuelta">Empezar vuelta de cero</button>' : ''}</p>` : ''}
      <label class="switch"><input type="checkbox" id="cfgExamen" ${pracCfg.examen ? 'checked' : ''}><span></span>
        <div><b>Modo examen</b><small>No ves la solución hasta el final. Apto con un 90 % de aciertos, como en la DGT (máx. 3 fallos de 30).</small></div></label>
      ${
        pracCfg.examen
          ? `<label class="switch"><input type="checkbox" id="cfgTiempo" ${pracCfg.tiempo ? 'checked' : ''}><span></span>
        <div><b>⏱️ Con tiempo, como la DGT</b><small>1 minuto por pregunta (30 minutos para 30). Si se acaba, se corrige con lo que tengas.</small></div></label>`
          : ''
      }
      ${sinIA ? `<p class="sub" style="margin:14px 0 0">ℹ️ ${sinIA} fallo${sinIA > 1 ? 's' : ''} sin IA no entra${sinIA > 1 ? 'n' : ''} porque falta la respuesta correcta.</p>` : ''}
      ${(() => {
        const ia = hayIA(),
          conFig = pool.filter(i => i.figura?.necesita).length;
        const sinRev = pool.filter(i => i.figura === undefined && i.img).length,
          locales = pool.filter(i => i.figura?.local).length;
        const n = ia ? sinRev + locales : sinRev;
        return `<div class="figbox">🖼 <span><b>${conFig}</b> pregunta${conFig !== 1 ? 's' : ''} mostrará${conFig !== 1 ? 'n' : ''} su imagen (señales, situaciones…) sin enseñar la respuesta.${sinRev ? `<br>${sinRev} aún sin revisar.` : ''}${ia && locales ? `<br>${locales} revisada${locales !== 1 ? 's' : ''} sin IA: Gemini puede afinarlas.` : ''}${!ia && sinRev ? '<br>Sin cuota de Gemini: se buscarán sin IA.' : ''}</span>
          ${n ? `<button class="mini" data-pa="figs" ${revisandoFig ? 'disabled' : ''}>${revisandoFig ? `Revisando ${figProg}…` : `${ia ? '✨ Revisar' : '🔎 Revisar sin IA'} (${n})`}</button>` : ''}</div>`;
      })()}
      <button class="btn primary big" data-pa="start">Empezar · ${n} pregunta${n > 1 ? 's' : ''}</button>
    </div>`;
    return;
  }

  const total = prac.cola.length;
  if (prac.fin) {
    const lista = prac.cola.map(id => items.find(i => i.id === id)).filter(Boolean);
    const bien = lista.filter(i => prac.resp[i.id] === i.correcta),
      mal = lista.filter(i => prac.resp[i.id] !== i.correcta);
    const pct = Math.round((bien.length / lista.length) * 100),
      apto = pct >= 90;
    const titulo = prac.examen
      ? apto
        ? '🎉 ¡APTO!'
        : '😬 NO APTO'
      : pct >= 90
        ? '🎉 ¡Te lo sabes!'
        : pct >= 60
          ? '💪 ¡Vas bien!'
          : '📚 Toca repasar';
    const color = pct >= 90 ? 'var(--green)' : pct >= 60 ? 'var(--yellow)' : 'var(--red)';
    el.innerHTML = `<div class="panel res">
      <div class="ring" style="--p:${pct};--c:${color}"><div><b>${pct}%</b><small>${bien.length} de ${lista.length}</small></div></div>
      <h2>${titulo}</h2>
      ${prac.inicio ? `<p class="sub" style="margin:0">⏱️ Tiempo: ${fmtCrono((prac.fin_t || Date.now()) - prac.inicio)}${prac.limite ? ` de ${fmtCrono(prac.limite - prac.inicio)}` : ''}</p>` : ''}
      <p class="sub">${
        mal.length
          ? `Has fallado ${mal.length}${(() => {
              const f = mal.filter(i => !prac.resp[i.id]).length;
              return f ? ` (${f} sin responder)` : '';
            })()}. Repásalas abajo y vuelve a intentarlo.`
          : 'No has fallado ninguna. ¡Así se hace!'
      }</p>
      <div class="row">
        ${mal.length ? `<button class="btn primary" data-pa="repetir">🔁 Repetir las falladas</button>` : ''}
        <button class="btn" data-pa="nueva">Nueva práctica</button>
      </div></div>
      ${
        mal.length
          ? `<div class="panel"><h2>Repasa estas</h2>${mal
              .map(i => {
                const c = i.opciones.find(o => o.letra === i.correcta),
                  m = i.opciones.find(o => o.letra === prac.resp[i.id]);
                return `<div class="rev"><p>${esc(i.pregunta)}</p><small><i>✗ Tú: ${esc(m ? m.letra + ') ' + m.texto : 'Sin responder')}</i><br><b>✓ Correcta: ${esc(c.letra + ') ' + c.texto)}</b>${i.nota ? `<br>📌 ${esc(i.nota)}` : ''}</small></div>`;
              })
              .join('')}</div>`
          : ''
      }`;
    return;
  }

  const it = items.find(i => i.id === prac.cola[prac.i]);
  if (!it) {
    prac.cola.splice(prac.i, 1);
    return renderPracticar();
  }
  const r = prac.resp[it.id],
    respondida = !!r,
    ok = r === it.correcta,
    ver = respondida && !prac.examen;
  const opts = it.opciones
    .map(o => {
      let cls = '',
        mark = '';
      if (ver) {
        if (o.letra === it.correcta) {
          cls = 'ok';
          mark = '✓';
        } else if (o.letra === r) {
          cls = 'bad';
          mark = '✗';
        } else cls = 'dim';
      } else if (respondida && o.letra === r) cls = 'sel';
      return `<button data-letra="${esc(o.letra)}" class="${cls}" ${respondida ? 'disabled' : ''}><span class="l">${esc(o.letra)}</span><span class="t">${esc(o.texto)}</span><span class="s">${mark}</span></button>`;
    })
    .join('');
  const ultima = prac.i === total - 1;
  el.innerHTML = `<div class="panel pq">
    <div class="ptop"><span>Pregunta ${prac.i + 1} de ${total}${prac.examen ? ' · 📝 Examen' : ''}</span>${prac.limite ? `<span class="crono" id="crono">⏱️ ${fmtCrono(prac.limite - Date.now())}</span>` : ''}<button class="mini" data-pa="salir">✕ Salir</button></div>
    ${(() => {
      const resp = prac.cola.filter(id => prac.resp[id]);
      const bien = resp.filter(id => prac.resp[id] === items.find(x => x.id === id)?.correcta).length,
        mal = resp.length - bien;
      return prac.examen
        ? `<div class="marcador"><span class="m-resp">📝 <b>${resp.length}</b> respondidas</span><span class="m-falta">⏳ <b>${total - resp.length}</b> sin responder</span></div>`
        : `<div class="marcador"><span class="m-ok">✅ <b>${bien}</b> acertada${bien !== 1 ? 's' : ''}</span><span class="m-bad">❌ <b>${mal}</b> fallada${mal !== 1 ? 's' : ''}</span><span class="m-falta">⏳ <b>${total - resp.length}</b> sin responder</span></div>`;
    })()}
    <div class="pbar" style="margin-top:12px"><div style="width:${((total - sinResponder()) / total) * 100}%"></div></div>
    <div class="pills"><span class="tag">${esc(it.tema || 'Otros')}</span>${it.prac?.racha >= 3 ? '<span class="pill gold">⭐ Dominada</span>' : ''}</div>
    ${
      !ajustes.figuras
        ? ''
        : figBuscando.has(it.id) ||
            (!it.figura?.necesita && ((it.figura === undefined && necesitaPorTexto(it)) || dudaFigura(it)))
          ? `<div class="pfig cargando" data-figlocal="${it.id}"><div class="spin"></div>Buscando la imagen…</div>`
          : it.figura?.necesita
            ? `<button class="pfig" data-pa="fig"><img data-fig="${it.id}" alt="Imagen de la pregunta"></button>
          <div class="figacts"><button class="mini" data-pa="figquitar">✕ Esta pregunta no necesita imagen</button><button class="mini" data-pa="figforzar">↻ Buscar otra vez</button></div>`
            : `<div class="figacts"><button class="mini" data-pa="figforzar">🖼 ¿Le falta la imagen?</button></div>`
    }
    <h2 class="pq-q">${esc(it.pregunta)}</h2>
    <div class="popts">${opts}</div>
    ${
      ver
        ? `
      <div class="pfeed ${ok ? 'good' : 'badf'}"><b>${ok ? '✅ ¡Correcto!' : `❌ No era esa. La correcta es la ${esc(it.correcta)}.`}</b></div>
      ${avisosCorreccion(it)}
      ${it.discrepancia ? `<div class="aviso"><b>⚖️ Ojo: AEOL marca la ${esc(it.correctaCaptura)}</b><span>${esc(it.motivoDiscrepancia || 'La normativa actual ha cambiado esta respuesta.')}</span></div>` : ''}
      <div class="expl"><h4>💡 Por qué es así</h4><p>${esc(sinTags(it.explicacion))}</p></div>
      ${it.nota ? `<div class="note"><h4>📌 Para acordarme</h4><p>${esc(sinTags(it.nota))}</p></div>` : ''}
      <div class="row acts">
        <button class="btn" data-pa="captura" style="flex:none" title="Ver la captura">🖼</button>
        <button class="btn" data-pa="corr" style="flex:none" title="La respuesta está mal">✏️</button>
        <button class="btn" data-pa="chat" style="flex:none" title="Preguntar sobre esta pregunta">💬</button>
        <button class="btn" data-pa="gpt" style="flex:none" title="Segunda opinión de otra IA">🔍</button>
        <button class="btn primary" data-pa="sig">${ultima && !sinResponder() ? 'Ver resultado' : 'Siguiente →'}</button>
      </div>`
        : ''
    }
    <div class="pnav">
      <button class="icon-btn" data-pa="ant" ${prac.i === 0 ? 'disabled' : ''} title="Anterior (←)">‹</button>
      <button class="pnum ${prac.grid ? 'on' : ''}" data-pa="grid" title="Ver todas las preguntas"><b>${prac.i + 1}</b> / ${total}<span>▦</span></button>
      <button class="icon-btn" data-pa="sigq" ${ultima ? 'disabled' : ''} title="Siguiente (→)">›</button>
    </div>
    ${
      prac.grid
        ? `<div class="pgrid">${prac.cola
            .map((id, k) => {
              const q = items.find(x => x.id === id),
                rr = prac.resp[id];
              const c = k === prac.i ? ' cur' : '',
                st = !rr ? '' : prac.examen ? 'resp' : q && rr === q.correcta ? 'ok' : 'bad';
              return `<button data-pa="ir" data-k="${k}" class="${st}${c}">${k + 1}</button>`;
            })
            .join('')}</div>
      <div class="pleyenda">${prac.examen ? '<span><i class="resp"></i>Respondida</span>' : '<span><i class="ok"></i>Acertada</span><span><i class="bad"></i>Fallada</span>'}<span><i></i>Sin responder</span></div>
      <button class="btn big" data-pa="terminar" style="margin-top:12px">${prac.examen ? '✅ Corregir examen' : '🏁 Terminar y ver resultado'}${sinResponder() ? ` · faltan ${sinResponder()}` : ''}</button>`
        : ''
    }
  </div>`;
  cargarFiguras(el);
  const pend = el.querySelector('[data-figlocal]');
  if (pend && !figBuscando.has(it.id)) buscarFiguraDe(it, false);
}
function buscarFiguraDe(it, forzar) {
  figBuscando.add(it.id);
  renderPracticar();
  (forzar ? buscarFiguraForzada(it) : figuraLocal(it, null, dudaFigura(it)))
    .then(async f => {
      if (forzar && !f.necesita) {
        f.manual = true;
        toast('No encuentro la figura en esta captura. Después de responder puedes verla entera con 🖼', 4000);
      }
      it.figura = f;
      await dbPut(it);
    })
    .catch(() => {
      it.figura = { necesita: false, box: null, local: true, manual: forzar };
    })
    .finally(() => {
      figBuscando.delete(it.id);
      if (prac && prac.cola[prac.i] === it.id) renderPracticar();
    });
}
const figBuscando = new Set();

$('#vPracticar').addEventListener('click', e => {
  const cfg = e.target.closest('[data-cfg] [data-val]');
  if (cfg) {
    const k = cfg.parentElement.dataset.cfg,
      v = cfg.dataset.val;
    pracCfg[k] = k === 'n' ? +v : v;
    guardarCfg();
    renderPracticar();
    return;
  }
  const op = e.target.closest('[data-letra]');
  if (op) return responder(op.dataset.letra);
  const a = e.target.closest('[data-pa]')?.dataset.pa;
  if (!a) return;
  if (a === 'start') empezarPractica();
  if (a === 'reiniciarVuelta') {
    const v = vistasAzar();
    poolPractica().forEach(i => v.delete(i.id));
    guardarVistas(v);
    renderPracticar();
    toast('🔀 Vuelta reiniciada');
  }
  if (a === 'figs') revisarFiguras();
  if (a === 'figforzar') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it && !figBuscando.has(it.id)) buscarFiguraDe(it, true);
  }
  if (a === 'figquitar') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it) {
      it.figura = { necesita: false, box: null, manual: true };
      dbPut(it);
      renderPracticar();
    }
  }
  if (a === 'fig') {
    const im = e.target.closest('.pfig')?.querySelector('img');
    if (im?.src) {
      $('#lb img').src = im.src;
      $('#lb').classList.add('open');
    }
  }
  if (a === 'sig') siguiente();
  if (a === 'gpt') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it) {
      abrir(it.id);
      setTimeout(() => revisarConGPT(it), 300);
    }
  }
  if (a === 'chat') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it) abrirChat(it.id);
  }
  if (a === 'corr') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it) abrirCorreccion(it);
  }
  if (a === 'ant') irPregunta(prac.i - 1);
  if (a === 'sigq') irPregunta(prac.i + 1);
  if (a === 'grid') {
    prac.grid = !prac.grid;
    renderPracticar();
  }
  if (a === 'ir') {
    prac.grid = false;
    irPregunta(+e.target.closest('[data-k]').dataset.k);
  }
  if (a === 'terminar') terminarPractica();
  if (a === 'salir' && (!Object.keys(prac.resp).length || confirm('¿Salir de la práctica?'))) {
    prac = null;
    renderPracticar();
  }
  if (a === 'nueva') {
    prac = null;
    renderPracticar();
    window.scrollTo({ top: 0 });
  }
  if (a === 'repetir') {
    const ids = prac.cola.filter(id => prac.resp[id] !== items.find(i => i.id === id)?.correcta);
    empezarPractica(ids);
  }
  if (a === 'captura') {
    const it = items.find(i => i.id === prac.cola[prac.i]);
    if (it) {
      $('#lb img').src = imgURL(it);
      $('#lb').classList.add('open');
    }
  }
});
{
  let x0 = 0,
    y0 = 0;
  $('#vPracticar').addEventListener(
    'touchstart',
    e => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true }
  );
  $('#vPracticar').addEventListener(
    'touchend',
    e => {
      if (!prac || prac.fin) return;
      const dx = e.changedTouches[0].clientX - x0,
        dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) irPregunta(prac.i + (dx < 0 ? 1 : -1));
    },
    { passive: true }
  );
}
$('#vPracticar').addEventListener('change', e => {
  if (e.target.id === 'cfgExamen') {
    pracCfg.examen = e.target.checked;
    guardarCfg();
    renderPracticar();
  }
  if (e.target.id === 'cfgTiempo') {
    pracCfg.tiempo = e.target.checked;
    guardarCfg();
  }
});
const fmtCrono = ms => {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
setInterval(() => {
  if (!prac || prac.fin || !prac.limite) return;
  const r = prac.limite - Date.now(),
    c = $('#crono');
  if (c) {
    c.textContent = '⏱️ ' + fmtCrono(r);
    c.classList.toggle('poco', r < 120000);
  }
  if (r <= 0) {
    toast('⏱️ ¡Se acabó el tiempo! Corrijo con lo que tienes', 4000);
    terminarPractica(true);
  }
}, 1000);
document.addEventListener('keydown', e => {
  if (
    document.body.dataset.v !== 'practicar' ||
    !prac ||
    prac.fin ||
    e.target.matches('input,select,textarea') ||
    $('#dlg').open ||
    $('#lb').classList.contains('open')
  )
    return;
  if (e.key === 'ArrowLeft') return irPregunta(prac.i - 1);
  if (e.key === 'ArrowRight') return irPregunta(prac.i + 1);
  const k = e.key.toUpperCase(),
    id = prac.cola[prac.i];
  const map = { 1: 'A', 2: 'B', 3: 'C', 4: 'D' };
  if (/^[A-D1-4]$/.test(k) && !prac.resp[id]) {
    const it = items.find(i => i.id === id);
    const l = map[k] || k;
    if (it?.opciones.some(o => o.letra === l)) responder(l);
  }
  if (e.key === 'Enter' && prac.resp[id] && !prac.examen) siguiente();
});

// ---- Chat sobre un fallo: preguntas a la IA y preguntas parecidas para practicar ----
const CHIPS = [
  '¿Por qué no es la que marqué?',
  'Explícamelo más fácil',
  'Ponme un ejemplo real',
  '¿Qué norma lo dice?',
];
const chatCargando = new Set();
// Quita markdown y restos de formato que a veces se cuelan en las respuestas de la IA.
const limpiarIA = t =>
  sinTags(t)
    .replace(/\*\*|__|`/g, '')
    .replace(/^#+\s*/gm, '')
    .trim();
function chatHTML(it) {
  const msgs = it.chat || [],
    cargando = chatCargando.has(it.id);
  const burbuja = (m, k) => {
    if (m.quiz) {
      const q = m.quiz,
        r = m.respondida;
      return `<div class="cmsg ia quiz"><b>🧩 Pregunta parecida</b><p>${esc(q.pregunta)}</p>
        <div class="qopts">${q.opciones
          .map((o, j) => {
            const L = 'ABCD'[j],
              cls = !r ? '' : L === q.correcta ? 'ok' : L === r ? 'bad' : 'dim';
            return `<button data-qz="${k}|${L}" class="${cls}" ${r ? 'disabled' : ''}><span class="l">${L}</span><span class="t">${esc(o)}</span></button>`;
          })
          .join('')}</div>
        ${r ? `<p class="qres ${r === q.correcta ? 'good' : 'badf'}">${r === q.correcta ? '✅ ¡Bien!' : `❌ Era la ${q.correcta}.`} ${esc(q.explicacion || '')}</p>` : ''}</div>`;
    }
    if (m.imagen || m.svg) {
      const src = m.imagen || svgURL(m.svg);
      return `<div class="cmsg ia cimg">${plegable('chat:' + it.id + ':' + k, `<button class="cimgb ${m.svg ? 'svg' : ''}" data-zoom="${src}"><img src="${src}" alt="Imagen generada"></button>`)}
        <small>${m.imagen ? '🖼️ Imagen generada con IA' : '✏️ Dibujo esquemático de la IA'}${m.texto ? ' · ' + esc(m.texto) : ''}</small></div>`;
    }
    return `<div class="cmsg ${m.rol}">${esc(m.texto).replace(/\n/g, '<br>')}</div>`;
  };
  return `<div class="chat" data-chat="${it.id}">
    <div class="chat-h"><h4>💬 Pregúntale sobre este fallo</h4>${msgs.length ? `<button class="mini" data-act="chatborrar">🗑 Borrar</button>` : ''}</div>
    ${
      msgs.length
        ? `<div class="chat-msgs">${msgs.map(burbuja).join('')}${cargando ? '<div class="cmsg ia esc"><span></span><span></span><span></span></div>' : ''}</div>`
        : `<p class="chat-v">Pregunta lo que no te haya quedado claro o pídele una imagen (“dibújame…” o el botón 🖼️). Cada mensaje gasta 1 consulta de Gemini.</p>${cargando ? '<div class="chat-msgs"><div class="cmsg ia esc"><span></span><span></span><span></span></div></div>' : ''}`
    }
    <div class="chat-chips">${CHIPS.map(c => `<button class="mini" data-chip="${esc(c)}" ${cargando ? 'disabled' : ''}>${esc(c)}</button>`).join('')}
      <button class="mini qz" data-act="chatquiz" ${cargando ? 'disabled' : ''}>🧩 Hazme una pregunta parecida</button>
      <button class="mini qz" data-act="chatimg" ${cargando ? 'disabled' : ''}>🖼️ Hazme una imagen que lo explique</button></div>
    <div class="chat-in"><input type="text" placeholder="Escribe tu pregunta…" maxlength="400" ${cargando ? 'disabled' : ''}>
      <button class="btn" data-act="chatimgtxt" title="Generar una imagen de lo que escribas" ${cargando ? 'disabled' : ''}>🖼️</button>
      <button class="btn primary" data-act="chatsend" ${cargando ? 'disabled' : ''}>Enviar</button></div>
    <small class="iawarn mini">⚠️ Las respuestas de la IA no son 100% seguras y pueden tener errores.</small>
  </div>`;
}
function contextoFallo(it) {
  const op = L => (it.opciones || []).find(o => o.letra === L);
  const c = op(it.correcta),
    m = op(it.marcada);
  return `Pregunta: ${it.pregunta}
Opciones: ${(it.opciones || []).map(o => `${o.letra}) ${o.texto}`).join(' | ')}
Correcta: ${c ? `${c.letra}) ${c.texto}` : it.correctaTexto || '?'}${it.correctaManual ? ' (confirmada por el alumno)' : ''}${m ? ` | El alumno marcó: ${m.letra}) ${m.texto}` : ''}
Explicación que ya tiene: ${it.explicacion || '-'}
Truco que ya tiene: ${it.nota || '-'}`;
}
/* Imágenes en el chat: primero el modelo de imágenes de Google (si la cuenta lo permite);
   si no, un dibujo SVG hecho por el modelo de texto (funciona con la cuenta gratuita) */
const RE_PIDE_IMG =
  /\b(haz|hazme|genera|generame|crea|creame|dibuja|dibujame|muestrame|ensename|pinta|pintame)\b.*\b(imagen|imagenes|foto|fotos|dibujo|ilustracion|esquema|grafico)\b|^dibuj/;
const imgIANo = () => +ls.get('imgIA_no', 0) > Date.now();
async function modeloImagen() {
  const c = jsonDe('modeloImagen');
  if (c && Date.now() - c.t < 7 * 864e5) return c.m;
  const r = await fetchT(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    { headers: { 'x-goog-api-key': getKey() } },
    10000
  );
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.status);
  const l = (j.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''))
    .filter(n => /^gemini.*image/.test(n) && !/imagen/.test(n));
  const m = l.find(n => /flash-image$/.test(n)) || l.find(n => /flash.*image/.test(n)) || l[0] || '';
  ls.set('modeloImagen', JSON.stringify({ m, t: Date.now() }));
  return m;
}
// Redimensiona una imagen en un canvas antes de mandarla a la IA: menos datos, menos tiempo y
// menos tokens, y para leer una pregunta 1024 px sobran.
async function reducirImagen(dataURL, max = 1024) {
  const im = new Image();
  im.src = dataURL;
  await im.decode();
  const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)),
    c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * k);
  c.height = Math.round(im.naturalHeight * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}
async function imagenReal(prompt, max = 1024) {
  const m = await modeloImagen();
  if (!m) {
    const e = new Error('Tu clave no tiene modelo de imágenes');
    e.sinPermiso = true;
    throw e;
  }
  const res = await fetchT(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getKey() },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }),
    },
    60000
  ).catch(err => {
    throw Object.assign(
      new Error(err.name === 'AbortError' ? 'El modelo de imágenes tardaba demasiado' : 'Sin conexión'),
      { sinPermiso: false }
    );
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(j.error?.message || `Error ${res.status}`);
    e.sinPermiso = res.status !== 429 || /limit: 0|free_tier|billing/i.test(JSON.stringify(j));
    throw e;
  }
  const parts = j.candidates?.[0]?.content?.parts || [],
    p = parts.find(x => x.inlineData || x.inline_data);
  if (!p) throw new Error('No ha devuelto ninguna imagen');
  const d = p.inlineData || p.inline_data;
  return {
    imagen: await reducirImagen(`data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`, max),
    texto: limpiarIA(
      parts
        .filter(x => x.text)
        .map(x => x.text)
        .join(' ')
    ).slice(0, 200),
  };
}
async function chatEnviar(it, texto, quiz, imagen) {
  if (!texto && !quiz && !imagen) return;
  if (!quiz && !imagen && RE_PIDE_IMG.test(norm(texto))) imagen = true; // "dibújame…", "hazme una imagen de…"
  if (imagen) return chatImagen(it, texto);
  if (!hayIA())
    return toast(getKey() ? `🪫 Sin cuota de Gemini hasta las ${horaReset()}` : 'Pon tu API key en ⚙️');
  it.chat = it.chat || [];
  if (!quiz) it.chat.push({ rol: 'yo', texto });
  chatCargando.add(it.id);
  pintarDetalle();
  bajarChat();
  try {
    const parts = it.img ? [{ inline_data: { mime_type: 'image/jpeg', data: await blobToB64(it.img) } }] : [];
    const hist = it.chat
      .filter(m => !m.quiz && !m.imagen && !m.svg)
      .slice(-9, quiz ? undefined : -1)
      .map(m => `${m.rol === 'yo' ? 'Alumno' : 'Profesor'}: ${m.texto}`)
      .join('\n');
    const base = `Eres un profesor de autoescuela en España, cercano y muy claro. El alumno falló esta pregunta del test teórico de la DGT (la imagen es su captura):
${contextoFallo(it)}
Aplica siempre la normativa española vigente, incluida la reforma del Reglamento General de Circulación de octubre de 2026. Si no estás seguro de algo, dilo. No uses HTML ni markdown.`;
    if (quiz) {
      const o = await geminiJSON(
        [
          ...parts,
          {
            text: `${base}
Crea UNA pregunta nueva tipo test de la DGT que practique el MISMO concepto que ha fallado, pero con otra situación o redacción (no repitas la misma pregunta). 3 opciones, solo una correcta. Que no dependa de ver una imagen.
Responde SOLO con JSON: {"pregunta":"...","opciones":["...","...","..."],"correcta":"A|B|C","explicacion":"1-2 frases sencillas"}`,
          },
        ],
        0.7
      );
      const ops = (Array.isArray(o.opciones) ? o.opciones : [])
        .map(x => limpiarIA(String(x).replace(/^[A-D][).:-]\s*/i, '')))
        .slice(0, 4);
      const L = String(o.correcta || '')
        .trim()
        .toUpperCase()[0];
      if (!o.pregunta || ops.length < 2 || !'ABCD'.slice(0, ops.length).includes(L))
        throw new Error('La pregunta no ha salido bien, prueba otra vez');
      it.chat.push({
        rol: 'ia',
        quiz: {
          pregunta: limpiarIA(o.pregunta),
          opciones: ops,
          correcta: L,
          explicacion: limpiarIA(o.explicacion || ''),
        },
      });
    } else {
      const o = await geminiJSON(
        [
          ...parts,
          {
            text: `${base}
${hist ? `Conversación hasta ahora:\n${hist}\n` : ''}Nuevo mensaje del alumno: "${texto}"
Responde en español, breve (máximo 120 palabras), sencillo y con un ejemplo si ayuda.
Responde SOLO con JSON: {"respuesta":"..."}`,
          },
        ],
        0.5
      );
      it.chat.push({
        rol: 'ia',
        texto: limpiarIA(o.respuesta || 'No he podido responder, prueba otra vez.'),
      });
    }
    it.chat = it.chat.slice(-30);
    await dbPut(it);
  } catch (e) {
    if (!quiz) it.chat.pop();
    if (e.cuota) marcarSinCuota(e.cuota);
    else toast('No se pudo responder: ' + e.message, 3500);
  }
  chatCargando.delete(it.id);
  pintarDetalle();
  bajarChat();
  if (document.hidden) avisar('💬 Respuesta lista', it.pregunta, it.id);
}
async function chatImagen(it, pedido) {
  if (!getKey()) return toast('Pon tu API key en ⚙️');
  it.chat = it.chat || [];
  it.chat.push({ rol: 'yo', texto: pedido || '🖼️ Hazme una imagen que lo explique' });
  chatCargando.add(it.id);
  pintarDetalle();
  bajarChat();
  const op = L => (it.opciones || []).find(o => o.letra === L),
    c = op(it.correcta);
  const tema = `Pregunta del test: ${it.pregunta}\nRespuesta correcta: ${c ? c.texto : it.correctaTexto || ''}\nRegla a recordar: ${it.nota || it.explicacion || ''}`;
  const pide = pedido
    ? `Lo que pide el alumno: ${pedido}`
    : 'Ilustra la situación de la pregunta y la regla para que se entienda de un vistazo.';
  let nota = '';
  try {
    let hecho = false;
    if (ajustes.imagenesReales && !imgIANo()) {
      try {
        const r =
          await imagenReal(`Ilustración didáctica y clara, estilo infografía de autoescuela, para que un alumno en España entienda y recuerde esto.
${tema}
${pide}
Usa señales con su forma y colores reales de España, vista sencilla (desde arriba si es una maniobra), colores vivos, sin personas reconocibles, muy poco texto y en español.`);
        it.chat.push({ rol: 'ia', imagen: r.imagen, texto: r.texto });
        hecho = true;
      } catch (e) {
        if (e.sinPermiso) {
          ls.set('imgIA_no', String(proximoReset()));
          nota = 'Tu cuenta gratuita de Google no permite imágenes realistas; te he hecho un dibujo.';
        } else nota = 'El modelo de imágenes está ocupado; te he hecho un dibujo.';
      }
    }
    if (!hecho) {
      if (!hayIA()) throw Object.assign(new Error('sin cuota'), { cuota: 'dia' });
      const o = await geminiJSON(
        [
          {
            text: `Eres profesor de autoescuela en España. Dibuja en SVG una ilustración sencilla y muy clara que ayude a un alumno a entender esto:
${tema}
${pide}
Requisitos: <svg viewBox="0 0 480 300"> con fondo blanco; formas simples (carreteras vistas desde arriba, coches como rectángulos redondeados, señales con su forma y colores reales españoles); como mucho 6 textos cortos en español (máx. 5 palabras), font-family="Arial", font-size entre 14 y 20, sin que se salgan ni se pisen; sin imágenes externas ni scripts.
Responde SOLO con JSON: {"svg":"<svg ...>...</svg>","pie":"una frase corta que explique el dibujo"}`,
          },
        ],
        0.5
      );
      const svg = svgSeguro(o.svg);
      if (!svg) throw new Error('El dibujo no ha salido bien, prueba otra vez');
      it.chat.push({ rol: 'ia', svg, texto: limpiarIA(o.pie || '') });
      if (nota) it.chat.push({ rol: 'ia', texto: 'ℹ️ ' + nota });
    }
    it.chat = it.chat.slice(-30);
    await dbPut(it);
  } catch (e) {
    it.chat.pop();
    if (e.cuota) {
      if (e.cuota !== 'dia' || !cuotaAgotada()) marcarSinCuota(e.cuota);
      toast(`🪫 Sin cuota de Gemini hasta las ${horaReset()}`);
    } else toast('No se pudo crear la imagen: ' + e.message, 3500);
  }
  chatCargando.delete(it.id);
  pintarDetalle();
  bajarChat();
  if (document.hidden) avisar('🖼️ Imagen lista', it.pregunta, it.id);
}
function bajarChat() {
  const m = document.querySelector('#dbody .chat-msgs');
  if (m) m.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function abrirChat(id) {
  abrir(id);
  setTimeout(() => {
    const c = document.querySelector('#dbody .chat');
    c?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    c?.querySelector('input')?.focus();
  }, 250);
}

// ---- Segunda opinión gratis: Groq u OpenRouter revisan la respuesta de Gemini ----
const PROV = {
  groq: {
    nombre: 'Groq',
    url: 'https://api.groq.com/openai/v1',
    key: () => ls.get('groqKey').trim(),
    respaldo: [
      'qwen/qwen3.6-27b',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
    ],
  },
  or: {
    nombre: 'OpenRouter',
    url: 'https://openrouter.ai/api/v1',
    key: () => ls.get('orKey').trim(),
    respaldo: [
      'google/gemma-4-31b-it:free',
      'mistralai/mistral-small-3.2-24b-instruct:free',
      'qwen/qwen2.5-vl-72b-instruct:free',
    ],
  },
};
const hayRevisor = () => !!(PROV.groq.key() || PROV.or.key());
const VISION_GROQ = /(qwen\d+(\.\d+)?-\d+b|scout|maverick|vision|-vl\b|-vl-|gemma-?[34])/i;
const BUENOS_OR = /(gemma-[34]|qwen.*(vl|3\.\d)|mistral-small|llama-4|nemotron.*vl|kimi.*vl)/i;
function ordenarRev(p, ids) {
  const pref = PROV[p].respaldo,
    pos = id => {
      const i = pref.indexOf(id);
      return i < 0 ? 99 : i;
    };
  return ids.sort((a, b) => pos(a) - pos(b) || (p === 'or' ? BUENOS_OR.test(b) - BUENOS_OR.test(a) : 0));
}
async function modelosRev(p, forzar) {
  const P = PROV[p],
    c = jsonLS('revModelos_' + p, null);
  if (!forzar && c?.lista?.length && Date.now() - c.t < 864e5) return c.lista;
  try {
    const r = await fetchT(P.url + '/models', { headers: { Authorization: 'Bearer ' + P.key() } }, 10000);
    if (r.status === 401)
      throw Object.assign(new Error(`La clave de ${P.nombre} no es válida`), { fatal: true });
    const j = await r.json();
    const ids =
      p === 'or'
        ? (j.data || [])
            .filter(m => /:free$/.test(m.id) && (m.architecture?.input_modalities || []).includes('image'))
            .map(m => m.id)
        : (j.data || []).filter(m => m.active !== false && VISION_GROQ.test(m.id)).map(m => m.id);
    const lista = ordenarRev(p, ids);
    if (lista.length) {
      ls.set('revModelos_' + p, JSON.stringify({ t: Date.now(), lista }));
      return lista;
    }
  } catch (e) {
    if (e.fatal) throw e;
  }
  return c?.lista?.length ? c.lista : P.respaldo;
}
function sacarJSON(t) {
  t = String(t || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(json)?/gi, '');
  const a = t.indexOf('{'),
    b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('sin JSON');
  return JSON.parse(t.slice(a, b + 1));
}
async function llamarRevisor(texto, imagenDataURL) {
  const provs = ['groq', 'or'].filter(p => PROV[p].key());
  if (!provs.length)
    throw Object.assign(new Error('Falta una clave gratuita (Groq u OpenRouter)'), { sinClave: true });
  let ultimo = null;
  for (const p of provs) {
    const P = PROV[p];
    let lista;
    try {
      lista = await modelosRev(p);
    } catch (e) {
      ultimo = e;
      continue;
    }
    for (const m of lista.slice(0, 4)) {
      const content = [
        { type: 'text', text: texto },
        ...(imagenDataURL ? [{ type: 'image_url', image_url: { url: imagenDataURL } }] : []),
      ];
      let r, j;
      try {
        r = await fetchT(
          P.url + '/chat/completions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + P.key(),
              ...(p === 'or' ? { 'X-Title': 'Mis fallos autoescuela' } : {}),
            },
            body: JSON.stringify({
              model: m,
              messages: [{ role: 'user', content }],
              temperature: 0.2,
              max_tokens: 2000,
            }),
          },
          90000
        );
        j = await r.json().catch(() => ({}));
      } catch (e) {
        ultimo = new Error(
          e.name === 'AbortError' ? `${m} tardaba demasiado` : `Sin conexión con ${P.nombre}`
        );
        continue;
      }
      if (r.ok) {
        try {
          return { o: sacarJSON(j.choices?.[0]?.message?.content), modelo: m, prov: P.nombre };
        } catch {
          ultimo = new Error(`${m} respondió algo raro`);
          continue;
        }
      }
      const msg = j.error?.message || `Error ${r.status} de ${P.nombre}`;
      if (r.status === 401) {
        ultimo = new Error(`La clave de ${P.nombre} no es válida. Revísala en ⚙️`);
        break;
      }
      if (/data policy|privacy/i.test(msg)) {
        ultimo = new Error(
          'En OpenRouter → Settings → Privacy activa los modelos gratuitos (free endpoints)'
        );
        continue;
      }
      if (r.status === 429)
        ultimo = new Error(`Has llegado al límite gratuito de ${P.nombre} por ahora. Prueba en un rato`);
      else ultimo = new Error(msg); // modelo sin visión, retirado, petición grande…: probar con otro
    }
  }
  throw ultimo || new Error('No hay ningún modelo gratuito disponible');
}

const gptCargando = new Set();
function revisionGPTHTML(it) {
  if (gptCargando.has(it.id))
    return `<div class="gptbox"><div class="pending" style="padding:0;background:none"><div class="spin"></div>🔍 Otra IA está revisando la respuesta…</div></div>`;
  const r = it.revisionGPT;
  if (!r || r.descartada) return '';
  const quien = r.prov ? `${r.prov} · ${r.modelo}` : r.modelo || '';
  if (r.aplicada)
    return `<div class="gptbox ok"><b>🔍 Estás usando la corrección de la segunda opinión</b>${r.que_estaba_mal ? `<span>Antes fallaba: ${esc(r.que_estaba_mal)}</span>` : ''}</div>`;
  const op = (it.opciones || []).find(o => o.letra === r.correcta);
  if (r.de_acuerdo && r.correcta === it.correcta)
    return `<div class="gptbox ok"><b>✅ La segunda opinión está de acuerdo${r.confianza ? ` (confianza ${esc(r.confianza)})` : ''}</b>${r.explicacion ? `<span>${esc(r.explicacion)}</span>` : ''}<small>${esc(quien)}</small></div>`;
  return `<div class="gptbox">
    <b>🔍 La segunda opinión ${r.correcta !== it.correcta ? `dice que la correcta es la ${esc(r.correcta)}${op ? `: “${esc(op.texto)}”` : ''}` : 'corrige la explicación'}${r.confianza ? ` · confianza ${esc(r.confianza)}` : ''}</b>
    ${r.que_estaba_mal ? `<span><b>Qué fallaba:</b> ${esc(r.que_estaba_mal)}</span>` : ''}
    <span><b>Su explicación:</b> ${esc(r.explicacion)}</span>
    ${r.nota ? `<span><b>Su truco:</b> ${esc(r.nota)}</span>` : ''}
    <div class="row" style="margin-top:6px"><button class="btn primary" data-act="gptusar">✅ Usar esta</button><button class="btn" data-act="gptno">Quedarme con la actual</button></div>
    <small>${esc(quien)} · Es una IA: no es 100% segura y puede equivocarse. Si dudas, compruébalo en AEOL o con tu profesor de la autoescuela.</small></div>`;
}
async function revisarConGPT(it) {
  if (gptCargando.has(it.id)) return;
  if (!hayRevisor()) {
    abrirAjustes();
    setTimeout(() => $('#groqKey')?.scrollIntoView({ block: 'center' }), 200);
    return toast('Pon una clave gratuita de Groq (o OpenRouter) en ⚙️ para la segunda opinión', 5000);
  }
  const comentario = prompt('¿Qué no te convence? (opcional, ayuda a la otra IA)', '');
  if (comentario === null) return;
  gptCargando.add(it.id);
  pintarDetalle();
  const op = L => (it.opciones || []).find(o => o.letra === L);
  const normativa = PROMPT.slice(PROMPT.indexOf('NORMATIVA VIGENTE'));
  try {
    let foto = null;
    if (it.img) {
      try {
        foto = await reducirImagen('data:image/jpeg;base64,' + (await blobToB64(it.img)), 1024);
      } catch {}
    }
    const { o, modelo, prov } = await llamarRevisor(
      `Eres un profesor experto del examen teórico del carné B de la DGT (España). Otra IA ha resuelto y explicado esta pregunta que el alumno falló, pero al alumno no le convence. Revísala con mucho cuidado. Responde en español.
Mira la captura: suele ser de la app AEOL Cloud, con las opciones en orden A, B, C de arriba abajo; el círculo con ✓ verde es la correcta según la app y el de ✗ roja la que marcó el alumno. Si hay una imagen (señal, situación), fíjate bien en ella (cuenta franjas, carriles, vehículos…).
Pregunta: ${it.pregunta}
Opciones: ${(it.opciones || []).map(o => `${o.letra}) ${o.texto}`).join(' | ')}
Respuesta de la otra IA: ${op(it.correcta) ? `${it.correcta}) ${op(it.correcta).texto}` : it.correcta}
Explicación de la otra IA: ${it.explicacion}
Truco de la otra IA: ${it.nota || '-'}
${comentario.trim() ? `El alumno dice: "${comentario.trim()}"` : ''}
Aplica la normativa española vigente hoy:
${normativa}

Responde SOLO con un objeto JSON, sin nada más:
{"de_acuerdo": true si la respuesta Y la explicación de la otra IA son correctas, "correcta": "letra correcta", "explicacion": "explicación correcta, sencilla y cercana (2-4 frases)", "nota": "truco corto y correcto (máx. 25 palabras)", "que_estaba_mal": "qué fallaba en la respuesta o explicación anterior (vacío si nada)", "confianza": "alta|media|baja"}`,
      foto
    );
    const L = String(o.correcta || '')
      .trim()
      .toUpperCase()[0];
    it.revisionGPT = {
      fecha: Date.now(),
      modelo,
      prov,
      de_acuerdo: o.de_acuerdo === true || o.de_acuerdo === 'true',
      correcta: (it.opciones || []).some(x => x.letra === L) ? L : it.correcta,
      explicacion: limpiarIA(o.explicacion || ''),
      nota: limpiarIA(o.nota || ''),
      que_estaba_mal: limpiarIA(o.que_estaba_mal || ''),
      confianza: String(o.confianza || '')
        .toLowerCase()
        .slice(0, 8),
    };
    await dbPut(it);
    toast(
      it.revisionGPT.de_acuerdo && it.revisionGPT.correcta === it.correcta
        ? '✅ La segunda opinión está de acuerdo'
        : '🔍 La segunda opinión propone una corrección'
    );
  } catch (e) {
    toast('Segunda opinión: ' + e.message, 6000);
  }
  gptCargando.delete(it.id);
  pintarDetalle();
  render();
  setTimeout(
    () => document.querySelector('#dbody .gptbox')?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    100
  );
  if (document.hidden) avisar('🔍 Segunda opinión lista', it.pregunta, it.id);
}
async function usarRevisionGPT(it) {
  const r = it.revisionGPT;
  if (!r) return;
  const antes = it.correcta;
  Object.assign(it, {
    correcta: r.correcta,
    explicacion: r.explicacion || it.explicacion,
    nota: r.nota || it.nota,
    fuente: 'revision',
    correctaManual: true,
    discrepancia: false,
    incoherente: false,
    explicacionPendiente: false,
  });
  r.aplicada = true;
  const tu = prac?.resp?.[it.id]; // si la estabas practicando, recoloca el acierto/fallo
  if (tu && it.prac && r.correcta !== antes) {
    if (tu === antes) {
      it.prac.aciertos = Math.max(0, it.prac.aciertos - 1);
      it.prac.fallos++;
      it.prac.racha = 0;
    } else if (tu === r.correcta) {
      it.prac.fallos = Math.max(0, it.prac.fallos - 1);
      it.prac.aciertos++;
    }
  }
  await dbPut(it);
  pintarDetalle();
  render();
  toast('✅ Guardada la respuesta de la segunda opinión');
}
async function comprobarRevisores() {
  const info = $('#revInfo');
  if (!info) return;
  const partes = [];
  for (const p of ['groq', 'or']) {
    if (!PROV[p].key()) continue;
    try {
      const l = await modelosRev(p, true);
      partes.push(`✅ ${PROV[p].nombre}: usará ${l[0]}`);
    } catch (e) {
      partes.push('❌ ' + e.message);
    }
  }
  info.textContent = partes.length ? partes.join(' · ') : '';
}
// Las primeras versiones usaban la API de OpenAI (de pago); se borran sus claves antiguas si quedan
try {
  ['oaKey', 'oaModel', 'oaModelos'].forEach(k => localStorage.removeItem(k));
} catch {}

// ---- Corregir la respuesta a mano ----
function avisosCorreccion(it) {
  return (
    (it.incoherente
      ? `<div class="aviso"><b>⚠️ La explicación no cuadra con la respuesta marcada</b><span>Revísala en tu captura o en AEOL y corrígela con ✏️.</span></div>`
      : '') +
    (it.explicacionPendiente
      ? `<div class="aviso"><b>✏️ Respuesta corregida por ti (${esc(it.correcta)})</b><span>La explicación es de antes de corregir; se rehará cuando haya cuota de Gemini.</span></div>`
      : '') +
    (it.correctaManual && !it.explicacionPendiente && !['chatgpt', 'revision'].includes(it.fuente)
      ? `<div class="aviso ok"><b>✏️ Respuesta corregida por ti</b></div>`
      : '')
  );
}
let corrId = null;
function abrirCorreccion(it) {
  corrId = it.id;
  $('#corrQ').textContent = it.pregunta;
  $('#corrOpts').innerHTML = (it.opciones || [])
    .map(
      o =>
        `<button data-l="${esc(o.letra)}" class="${o.letra === it.correcta ? 'ok' : ''}"><span class="l">${esc(o.letra)}</span><span class="t">${esc(o.texto)}</span><span class="s">${o.letra === it.correcta ? '✓' : ''}</span></button>`
    )
    .join('');
  $('#dlgCorr').showModal();
}
$('#corrCerrar').addEventListener('click', () => $('#dlgCorr').close());
$('#corrOpts').addEventListener('click', async e => {
  const b = e.target.closest('[data-l]');
  if (!b) return;
  const it = items.find(i => i.id === corrId);
  $('#dlgCorr').close();
  if (!it) return;
  const L = b.dataset.l,
    antes = it.correcta,
    cambia = L !== antes || it.incoherente;
  // si la estabas practicando, recoloca el acierto/fallo de esa respuesta
  const tu = prac?.resp?.[it.id];
  if (tu && it.prac && L !== antes) {
    if (tu === antes && tu !== L) {
      it.prac.aciertos = Math.max(0, it.prac.aciertos - 1);
      it.prac.fallos++;
      it.prac.racha = 0;
    } else if (tu !== antes && tu === L) {
      it.prac.fallos = Math.max(0, it.prac.fallos - 1);
      it.prac.aciertos++;
      it.prac.racha++;
    }
  }
  Object.assign(it, { correcta: L, correctaManual: true, discrepancia: false, incoherente: false });
  if (!cambia) {
    await dbPut(it);
    render();
    if (prac) renderPracticar();
    return toast('✓ Confirmada como correcta');
  }
  if (hayIA()) {
    it.forzar = true;
    it.explicacionPendiente = true;
    await dbPut(it);
    toast(`✏️ Guardada la ${L}. Rehaciendo la explicación…`);
    if (prac) renderPracticar();
    await analizar(it);
    if (prac) renderPracticar();
  } else {
    it.explicacionPendiente = true;
    await dbPut(it);
    render();
    if (prac) renderPracticar();
    toast(`✏️ Guardada la ${L}. La explicación se rehará cuando vuelva la cuota (${horaReset()})`, 4000);
  }
});

// ---- Reemplazar imagen ----
$('#fileReemplazo').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  const it = items.find(i => i.id === reemplazarId);
  reemplazarId = null;
  if (f && it) reemplazarImagen(it, f);
});
async function reemplazarImagen(it, f) {
  try {
    const { blob, hash, sha } = await procesarImagen(f);
    olvidarURL(it.id);
    reintentadas.delete(it.id);
    Object.assign(it, { img: blob, hash, sha, imgRota: false });
    delete it._legacy;
    await dbPut(it);
    render();
    toast('✓ Imagen actualizada');
    if (it.estado === 'error' || it.estado === 'basico') {
      it.forzar = true;
      analizar(it);
    }
  } catch (err) {
    toast('No se pudo usar esa imagen: ' + (err.message || ''));
  }
}

// ---- Revisión por normativa nueva ----
function afectadosNormativa() {
  return items.filter(
    i =>
      i.estado === 'ok' &&
      i.normativa !== NORMATIVA &&
      (() => {
        const t = norm(textoPregunta(i) + ' ' + (i.ocr || ''));
        return REGLAS.some(r => r.nueva && r.req.test(t));
      })()
  );
}
function pintarBotonNormativa() {
  const n = afectadosNormativa().length,
    b = $('#revisarNormativa');
  b.textContent = n
    ? `⚖️ Revisar ${n} fallo${n > 1 ? 's' : ''} afectado${n > 1 ? 's' : ''} por la normativa 2026`
    : '⚖️ Ningún fallo pendiente de revisar por la normativa 2026';
  b.disabled = !n;
}
$('#revisarNormativa').addEventListener('click', async () => {
  const lista = afectadosNormativa();
  if (!lista.length) return;
  if (!getKey()) return toast('Pon primero tu API key');
  if (
    !confirm(
      `Se volverán a explicar ${lista.length} fallo${lista.length > 1 ? 's' : ''} con la normativa actual. Cada uno gasta 1 consulta de Gemini. ¿Seguir?`
    )
  )
    return;
  $('#dlg').close();
  ls.set('cuotaHasta', 0);
  let hechos = 0;
  for (const it of lista) {
    if (cuotaAgotada()) break;
    it.forzar = true;
    await analizar(it);
    if (it.normativa === NORMATIVA) hechos++;
  }
  const quedan = afectadosNormativa().length;
  toast(
    quedan
      ? `⚖️ ${hechos} revisados. Quedan ${quedan}: vuelve a pulsar cuando haya cuota`
      : `⚖️ ${hechos} fallos revisados con la normativa actual`,
    4000
  );
});

// ---- Ajustes ----
function pintarAjustes() {
  document.querySelectorAll('[data-aj]').forEach(i => (i.checked = !!ajustes[i.dataset.aj]));
  document
    .querySelectorAll('#ajZoom [data-z]')
    .forEach(b => b.classList.toggle('on', +b.dataset.z === +ajustes.zoom));
  const ult = +ls.get('ultimaCopia', 0);
  $('#infoCopia').textContent = ult
    ? `Última copia: ${new Date(ult).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}`
    : 'Aún no has hecho ninguna copia.';
}
$('#dlg').addEventListener('change', e => {
  const k = e.target.dataset?.aj;
  if (!k) return;
  ajustes[k] = e.target.checked;
  guardarAjustes();
  if (k === 'imgMin') {
    plegEstado.clear();
    repintarTodo();
  } else render();
  if (k === 'autoIA' && ajustes.autoIA) completarPendientes();
});
$('#ajZoom').addEventListener('click', e => {
  const b = e.target.closest('[data-z]');
  if (!b) return;
  ajustes.zoom = +b.dataset.z;
  guardarAjustes();
  aplicarZoom();
  pintarAjustes();
});
$('#borrarProgreso').addEventListener('click', async () => {
  if (
    !confirm(
      'Se borran tus aciertos y fallos al practicar, las dominadas ⭐, la evolución y las vueltas del modo al azar. Tus fallos y tus tests de examen se quedan. ¿Seguir?'
    )
  )
    return;
  for (const it of items)
    if (it.prac) {
      delete it.prac;
      await dbPut(it);
    }
  ls.set('historial', '[]');
  ls.set('vistasAzar', '[]');
  prac = null;
  render();
  toast('🔄 Práctica empezada de cero');
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-copia]');
  if (!b) return;
  if (b.dataset.copia === 'hacer') $('#exportar').click();
  else {
    ls.set('copiaSnooze', String(Date.now() + 3 * 864e5));
    render();
  }
});
function abrirAjustes() {
  pintarAjustes();
  $('#groqKey').value = PROV.groq.key();
  $('#orKey').value = PROV.or.key();
  comprobarRevisores();
  {
    const n = porArreglar().filter(i => !sinImagen(i)).length,
      b = $('#btnRecargar');
    b.textContent = n
      ? `🔄 Recargar ${n} fallo${n > 1 ? 's' : ''} sin terminar o con error`
      : '✅ No hay fallos sin terminar';
    b.disabled = !n;
  }
  pintarBotonNormativa();
  pintarBotonAvisos();
  $('#limite').value = estadoCuota().limite || '';
  pintarCuota();
  $('#key').value = getKey();
  const m = getModel();
  if (!$('#model').options.length) {
    const sel = ls.get('gemModel') || 'auto';
    $('#model').innerHTML =
      `<option value="auto">⚡ Automático</option>` +
      (sel !== 'auto' ? `<option selected>${esc(sel)}</option>` : '');
  }
  pintarEstadoModelos();
  pintarLimite();
  $('#dlg').showModal();
  if (getKey() && $('#model').options.length <= 1) cargarModelos(true);
}
$('#btnAjustes').addEventListener('click', abrirAjustes);
$('#cerrar').addEventListener('click', () => $('#dlg').close());
$('#cargarModelos').addEventListener('click', () => cargarModelos());
for (const [id, k] of [
  ['groqKey', 'groq'],
  ['orKey', 'or'],
])
  $('#' + id).addEventListener('change', () => {
    ls.set(id, $('#' + id).value.trim());
    ls.set('revModelos_' + k, '');
    comprobarRevisores();
  });
$('#model').addEventListener('change', () => {
  $('#limite').value = +ls.get('lim2_' + $('#model').value) || '';
  pintarLimite();
});
$('#key').addEventListener('change', () => cargarModelos(true));
$('#guardar').addEventListener('click', () => {
  ls.set('gemKey', $('#key').value.trim());
  ls.set('groqKey', $('#groqKey').value.trim());
  ls.set('orKey', $('#orKey').value.trim());
  if ($('#model').value) ls.set('gemModel', $('#model').value);
  const lim = parseInt($('#limite').value, 10);
  ls.set('lim2_' + getModel(), lim > 0 ? lim : '');
  $('#dlg').close();
  toast('✓ Ajustes guardados');
  render();
  items.filter(i => i.estado === 'error' && /API key/.test(i.error || '')).forEach(i => analizar(i));
});

// ---- Pasar a otro dispositivo: exportar / importar todo ----
let archivoListo = null;
const jsonDe = k => {
  try {
    return JSON.parse(ls.get(k) || 'null');
  } catch {
    return null;
  }
};
async function construirExport(conKey) {
  const data = await Promise.all(
    items.map(async i => {
      const o = { ...i };
      delete o._legacy;
      delete o.imgRota;
      delete o.forzar;
      o.img = i.img ? await blobToB64(i.img).catch(() => null) : null;
      return o;
    })
  );
  const imagenes = await Promise.all(
    imps.map(async x => ({ ...x, buf: undefined, img: await impB64(x).catch(() => null) }))
  );
  const paquete = {
    app: 'mis-fallos',
    v: 2,
    exportado: Date.now(),
    items: data,
    imagenes,
    examenes: examenes(),
    historial: historial(),
    fechaExamen: fechaExamen(),
    aprobado: ls.get('aprobado') || '',
    tutor,
    analisis: jsonDe('analisis'),
    vistasAzar: jsonDe('vistasAzar') || [],
    juegosStats: jStats(),
    juegosIA: juegosIA(),
    dgtIA: dgtIA(),
    ...(conKey
      ? { gemKey: getKey(), gemModel: ls.get('gemModel'), groqKey: PROV.groq.key(), orKey: PROV.or.key() }
      : {}),
  };
  const nombre = `mis-fallos-${new Date().toLocaleDateString('en-CA')}.json`;
  return new File([JSON.stringify(paquete)], nombre, { type: 'application/json' });
}
const tamano = b =>
  b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
function pintarPasar() {
  const listo = archivoListo,
    puedeCompartir = listo && navigator.canShare?.({ files: [listo] });
  $('#pasarExport').innerHTML = listo
    ? `<p class="sub" style="margin:0 0 10px">✅ Archivo listo: <b style="color:var(--txt)">${esc(listo.name)}</b> (${tamano(listo.size)}) con ${items.length} fallos.</p>
       <div class="row">${puedeCompartir ? `<button class="btn primary" data-pas="compartir">📤 Enviar…</button>` : ''}<button class="btn ${puedeCompartir ? '' : 'primary'}" data-pas="descargar">⬇️ Descargar</button></div>
       ${puedeCompartir ? '<small class="pasnota">“Enviar” abre AirDrop, WhatsApp, correo, Drive…</small>' : ''}`
    : `<label class="switch" style="margin:0 0 10px"><input type="checkbox" id="pasarKey"><span></span><div><b>Incluir mis claves (Gemini, Groq y OpenRouter)</b><small>Así no tienes que ponerla otra vez. No la actives si vas a enviar el archivo a otra persona.</small></div></label>
       <button class="btn primary big" data-pas="preparar" style="margin-top:0">📦 Preparar archivo (${items.length} fallos)</button>`;
}
function abrirPasar() {
  archivoListo = null;
  pintarPasar();
  if ($('#dlg').open) $('#dlg').close();
  $('#dlgPasar').showModal();
}
$('#dlgPasar').addEventListener('click', async e => {
  const b = e.target.closest('[data-pas]');
  if (!b) return;
  const a = b.dataset.pas;
  if (a === 'cerrar') return $('#dlgPasar').close();
  if (a === 'preparar') {
    if (!items.length) return toast('Aún no tienes fallos que pasar');
    b.disabled = true;
    b.textContent = 'Preparando…';
    try {
      archivoListo = await construirExport($('#pasarKey')?.checked);
    } catch (err) {
      toast('No se pudo preparar: ' + err.message);
    }
    pintarPasar();
  }
  if (a === 'compartir' && archivoListo) {
    try {
      await navigator.share({ files: [archivoListo], title: 'Mis fallos de autoescuela' });
      ls.set('ultimaCopia', String(Date.now()));
      render();
      toast('📤 Enviado');
    } catch (err) {
      if (err.name !== 'AbortError') toast('No se pudo compartir; usa “Descargar”');
    }
  }
  if (a === 'descargar' && archivoListo) {
    const l = document.createElement('a');
    l.href = URL.createObjectURL(archivoListo);
    l.download = archivoListo.name;
    l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 5000);
    ls.set('ultimaCopia', String(Date.now()));
    render();
    toast('⬇️ Descargado. Pásalo al otro dispositivo e impórtalo allí', 4000);
  }
});

const b64aBlob = s => new Blob([Uint8Array.from(atob(s), c => c.charCodeAt(0))], { type: 'image/jpeg' });
// ---- Importar desde otra sesión: primero se mira qué ya tienes y solo se añaden las nuevas ----
// Criterios para decidir si dos preguntas son la misma al importar: misma captura, captura casi
// igual o mismo texto. Se combinan porque cada uno por separado falla en algún caso.
function mismaPregunta(a, b) {
  if (a.sha && b.sha && a.sha === b.sha) return 'la misma captura';
  const h = hamming(a.hash, b.hash);
  if (h <= 8) return 'una captura casi igual';
  const ta = textoPregunta(a),
    tb = textoPregunta(b);
  if (!a.pregunta || !b.pregunta) return '';
  const jac = jaccard(ta, tb);
  if (h <= 20 && jac >= 0.85) return 'la misma pregunta';
  if (
    jac >= 0.95 &&
    opcionCorrecta(a) &&
    norm(opcionCorrecta(a)) === norm(opcionCorrecta(b)) &&
    !(a.necesita_imagen || b.necesita_imagen)
  )
    return 'la misma pregunta (mismo texto)';
  return '';
}
let importPend = null;
async function importarArchivo(f) {
  let j;
  try {
    j = JSON.parse(await f.text());
  } catch {
    return toast('Ese archivo no es una copia de Mis Fallos');
  }
  if (!Array.isArray(j.items)) return toast('Ese archivo no es una copia de Mis Fallos');
  const nuevos = [],
    ya = [],
    enArchivo = [];
  for (const i of j.items) {
    let motivo = '',
      con = null;
    for (const x of items) {
      motivo = mismaPregunta(i, x);
      if (motivo) {
        con = x;
        break;
      }
    }
    if (con) {
      ya.push({ i, con, motivo });
      continue;
    }
    const rep = nuevos.find(n => mismaPregunta(i, n.i));
    if (rep) {
      enArchivo.push({ i, con: rep.i });
      continue;
    }
    nuevos.push({ i, sel: true });
  }
  const exNuevos = (j.examenes || []).filter(e => !examenes().some(x => x.id === e.id)).length;
  const imgsNuevas = (j.imagenes || []).filter(
    x => x.img && !imps.some(i => i.sha === x.sha || hamming(i.hash, x.hash) <= 6)
  ).length;
  importPend = { j, nuevos, ya, enArchivo, exNuevos, imgsNuevas };
  pintarImport();
  if ($('#dlgPasar').open) $('#dlgPasar').close();
  $('#dlgImport').showModal();
}
function pintarImport() {
  const { j, nuevos, ya, enArchivo, exNuevos, imgsNuevas } = importPend,
    n = nuevos.filter(x => x.sel).length;
  const desde = j.exportado
    ? `Exportado el ${new Date(j.exportado).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })} · `
    : '';
  const mini = (i, extra = '') =>
    `<span class="imth">${i.img ? `<img src="data:image/jpeg;base64,${i.img}" alt="">` : '🖼️'}</span><span class="imtx"><b>${esc((i.pregunta || 'Pregunta sin analizar').slice(0, 120))}</b><small>${esc(i.tema || '')}${extra}</small></span>`;
  $('#impBody').innerHTML = `
    <p class="sub" style="margin:0">${desde}${j.items.length} preguntas en el archivo. Ya he comparado cada una con las tuyas (captura y texto).</p>
    <div class="imchips"><span class="ok">🆕 ${nuevos.length} nueva${nuevos.length !== 1 ? 's' : ''}</span><span>♻️ ${ya.length} ya las tienes</span>${enArchivo.length ? `<span>📄 ${enArchivo.length} repetida${enArchivo.length !== 1 ? 's' : ''} en el archivo</span>` : ''}${imgsNuevas ? `<span class="ok">🖼️ ${imgsNuevas} ${imgsNuevas !== 1 ? 'imágenes' : 'imagen'} importante${imgsNuevas !== 1 ? 's' : ''} nueva${imgsNuevas !== 1 ? 's' : ''}</span>` : ''}</div>
    ${
      nuevos.length
        ? `<div class="imhead"><b>Se añadirán:</b><span><button class="mini" data-imp="todas">Todas</button><button class="mini" data-imp="ninguna">Ninguna</button></span></div>
      <div class="imlist">${nuevos.map((x, k) => `<label class="imrow"><input type="checkbox" data-impk="${k}" ${x.sel ? 'checked' : ''}>${mini(x.i)}</label>`).join('')}</div>`
        : `<div class="listo ok">✅ No hay preguntas nuevas: ya tienes todas las de este archivo.</div>`
    }
    ${ya.length ? `<details class="imdet"><summary>♻️ Ver las ${ya.length} que ya tienes (no se añaden)</summary><div class="imlist">${ya.map(x => `<div class="imrow">${mini(x.i, ` · ya la tienes: ${x.motivo}`)}</div>`).join('')}</div></details>` : ''}
    <label class="switch" style="margin:4px 0 0"><input type="checkbox" id="impTodo" ${importPend.todo ? 'checked' : ''}><span></span><div><b>Traer también progreso y demás datos</b><small>Aciertos al practicar, chats, tests de examen${exNuevos ? ` (${exNuevos} nuevos)` : ''}, fecha del examen, juegos y claves. Actívalo solo si el archivo es tuyo; si es de otra persona, déjalo apagado y solo se copian las preguntas con su explicación.</small></div></label>
    <button class="btn primary big" data-imp="ok" ${n || imgsNuevas || importPend.todo ? '' : 'disabled'}>📥 ${n ? `Añadir ${n} pregunta${n !== 1 ? 's' : ''} nueva${n !== 1 ? 's' : ''}${imgsNuevas ? ' e imágenes' : ''}` : imgsNuevas ? 'Añadir las imágenes nuevas' : 'Solo juntar progreso'}</button>`;
}
$('#dlgImport').addEventListener('click', async e => {
  const b = e.target.closest('[data-imp]');
  if (!b || !importPend) return;
  const a = b.dataset.imp;
  if (a === 'cerrar') {
    importPend = null;
    return $('#dlgImport').close();
  }
  if (a === 'todas' || a === 'ninguna') {
    importPend.nuevos.forEach(x => (x.sel = a === 'todas'));
    return pintarImport();
  }
  if (a === 'ok') {
    b.disabled = true;
    b.textContent = 'Importando…';
    await aplicarImport();
  }
});
$('#dlgImport').addEventListener('change', e => {
  if (!importPend) return;
  if (e.target.dataset.impk != null) {
    importPend.nuevos[+e.target.dataset.impk].sel = e.target.checked;
    pintarImport();
  }
  if (e.target.id === 'impTodo') {
    importPend.todo = e.target.checked;
    pintarImport();
  }
});
async function aplicarImport() {
  const { j, nuevos, ya, todo } = importPend;
  let añadidos = 0,
    juntados = 0,
    imgsN = 0;
  for (const x of j.imagenes || []) {
    if (!x.img || imps.some(i => i.sha === x.sha || hamming(i.hash, x.hash) <= 6)) continue;
    const n = {
      ...x,
      id: !x.id || imps.some(i => i.id === x.id) ? uid() : x.id,
      buf: await b64aBlob(x.img).arrayBuffer(),
      chat: todo ? x.chat || [] : [],
    };
    delete n.img;
    imps.unshift(n);
    await guardarImp(n);
    imgsN++;
  }
  for (const { i, sel } of nuevos) {
    if (!sel) continue;
    const it = { ...i, img: i.img ? b64aBlob(i.img) : null };
    if (!it.img) it.imgRota = true;
    if (!it.id || items.some(x => x.id === it.id)) it.id = uid();
    if (!todo) {
      delete it.prac;
      delete it.chat;
      delete it.revisionGPT;
    } // de otra persona: solo la pregunta y su explicación
    await dbPut(it);
    items.push(it);
    añadidos++;
  }
  if (todo) {
    for (const { i, con: ex } of ya) {
      let cambio = false;
      const n = p => (p ? (p.aciertos || 0) + (p.fallos || 0) : 0);
      if (n(i.prac) > n(ex.prac)) {
        ex.prac = i.prac;
        cambio = true;
      }
      if (i.chat?.length > (ex.chat?.length || 0)) {
        ex.chat = i.chat;
        cambio = true;
      }
      if ((i.veces || 1) > (ex.veces || 1)) {
        ex.veces = i.veces;
        cambio = true;
      }
      if (ex.estado !== 'ok' && i.estado === 'ok') {
        const img = ex.img || (i.img ? b64aBlob(i.img) : null);
        Object.assign(ex, i, { id: ex.id, img });
        cambio = true;
      }
      if (i.correctaManual && !ex.correctaManual) {
        Object.assign(ex, {
          correcta: i.correcta,
          correctaManual: true,
          explicacion: i.explicacion,
          nota: i.nota,
          discrepancia: false,
          incoherente: false,
        });
        cambio = true;
      }
      if (!ex.figura && i.figura) {
        ex.figura = i.figura;
        cambio = true;
      }
      if ((!ex.img || ex.imgRota) && i.img) {
        ex.img = b64aBlob(i.img);
        ex.imgRota = false;
        olvidarURL(ex.id);
        cambio = true;
      }
      if (cambio) {
        await dbPut(ex);
        juntados++;
      }
    }
    if (Array.isArray(j.examenes)) {
      const l = examenes();
      j.examenes.forEach(e => {
        if (!l.some(x => x.id === e.id)) l.push(e);
      });
      l.sort((a, b) => a.t - b.t);
      guardarExamenes(l);
    }
    if (Array.isArray(j.historial)) {
      const h = historial(),
        ks = new Set(h.map(x => x.t + '|' + x.ok));
      j.historial.forEach(x => {
        if (!ks.has(x.t + '|' + x.ok)) h.push(x);
      });
      h.sort((a, b) => a.t - b.t);
      ls.set('historial', JSON.stringify(h.slice(-3000)));
    }
    if (Array.isArray(j.vistasAzar)) {
      const v = vistasAzar();
      j.vistasAzar.forEach(id => v.add(id));
      guardarVistas(v);
    }
    if (j.fechaExamen && !fechaExamen()) ls.set('fechaExamen', JSON.stringify(j.fechaExamen));
    if (j.aprobado && !ls.get('aprobado')) ls.set('aprobado', j.aprobado);
    if (j.analisis && (!jsonDe('analisis') || (j.analisis.fecha || 0) > (jsonDe('analisis').fecha || 0)))
      ls.set('analisis', JSON.stringify(j.analisis));
    if (Array.isArray(j.tutor) && j.tutor.length && !tutor.length) {
      tutor = j.tutor;
      await guardarTutor();
    }
    if (j.juegosIA?.temas && !juegosIA()) {
      ls.set('juegosIA', JSON.stringify(j.juegosIA));
      cargarJuegosIA();
    }
    if (j.juegosStats?.c && !Object.keys(jStats().c).length)
      ls.set('juegosStats', JSON.stringify(j.juegosStats));
    if (j.groqKey && !PROV.groq.key()) ls.set('groqKey', j.groqKey);
    if (j.orKey && !PROV.or.key()) ls.set('orKey', j.orKey);
    if (j.gemKey && !getKey()) {
      ls.set('gemKey', j.gemKey);
      if (j.gemModel) ls.set('gemModel', j.gemModel);
    }
  }
  if (j.dgtIA) {
    const d = dgtIA();
    for (const [t, l] of Object.entries(j.dgtIA)) {
      const q = new Set((d[t] || []).map(c => norm(c.q)));
      d[t] = [...(d[t] || []), ...(l || []).filter(c => !q.has(norm(c.q)))];
    }
    ls.set('dgtIA', JSON.stringify(d));
    cargarDgtIA();
  }
  importPend = null;
  $('#dlgImport').close();
  items.sort((a, b) => b.created - a.created);
  render();
  irVista('fallos');
  if (imgsN)
    setTimeout(
      () =>
        toast(
          `🖼️ ${imgsN} ${imgsN !== 1 ? 'imágenes' : 'imagen'} importante${imgsN !== 1 ? 's' : ''} añadida${imgsN !== 1 ? 's' : ''}`,
          3500
        ),
      4600
    );
  toast(
    añadidos
      ? `📥 ${añadidos} pregunta${añadidos !== 1 ? 's' : ''} nueva${añadidos !== 1 ? 's' : ''} añadida${añadidos !== 1 ? 's' : ''}${juntados ? ` · ${juntados} actualizada${juntados !== 1 ? 's' : ''}` : ''}`
      : juntados
        ? `🔄 ${juntados} actualizada${juntados !== 1 ? 's' : ''}`
        : 'No había nada nuevo',
    4500
  );
}
$('#importar3').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importarArchivo(f);
});
$('#importar').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importarArchivo(f);
});
$('#importar2').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importarArchivo(f);
});
$('#exportar').addEventListener('click', abrirPasar);
// en el PC: arrastrar el archivo .json a la ventana también lo importa
document.addEventListener('dragover', e => {
  if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) e.preventDefault();
});
document.addEventListener('drop', e => {
  const f = [...(e.dataTransfer?.files || [])].find(x => /json/.test(x.type) || /\.json$/i.test(x.name));
  if (f) {
    e.preventDefault();
    importarArchivo(f);
  }
});

$('#borrarTodo').addEventListener('click', async () => {
  if (!confirm('¿Seguro que quieres borrar TODOS tus fallos? No se puede deshacer.')) return;
  await dbClear();
  items = [];
  urls.forEach(u => URL.revokeObjectURL(u));
  urls.clear();
  render();
  $('#dlg').close();
  toast('Todo borrado');
});

// ---- Icono (con señal en la pestaña) ----
const FAVICON = $('#favIcon').href;
const imgIcono = new Image();
imgIcono.src = FAVICON;
// Dibuja un circulito encima del favicon (verde, rojo o azul) para ver desde otra pestaña si ya ha
// terminado de analizar. Si el navegador no deja exportar el canvas, se queda el icono normal.
function dibujarIcono(marca) {
  if (!marca) return FAVICON;
  const c = document.createElement('canvas');
  c.width = c.height = 180;
  const x = c.getContext('2d');
  try {
    x.drawImage(imgIcono, 0, 0, 180, 180);
  } catch {}
  if (marca) {
    x.beginPath();
    x.arc(136, 44, 40, 0, Math.PI * 2);
    x.fillStyle = marca === 'ok' ? '#2fd27a' : marca === 'off' ? '#ff5d5d' : '#4c8dff';
    x.fill();
    x.lineWidth = 10;
    x.strokeStyle = '#0b1322';
    x.stroke();
    x.fillStyle = '#fff';
    x.font = '900 46px -apple-system,Arial';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(marca === 'ok' ? '✓' : marca === 'off' ? '!' : '…', 136, marca === 'proc' ? 36 : 46);
  }
  try {
    return c.toDataURL('image/png');
  } catch {
    return FAVICON;
  }
}
const ICONO = $('#touchIcon').href; // también se usa en los avisos del sistema

// ---- Cuota de Gemini (estimada: Google no informa de lo que queda) ----
// El "día" de la cuota se cuenta en la zona horaria de Google, no en la nuestra.
const diaCuota = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const horaDe = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
// Google no dice cuántas consultas te quedan, así que la app lleva su propia cuenta y aprende el
// límite real cada vez que un modelo responde "sin cuota".
function estadoCuota() {
  let u = {};
  try {
    u = JSON.parse(ls.get('uso') || '{}');
  } catch {}
  if (u.dia !== diaCuota()) u = { dia: diaCuota(), m: {} };
  if (esAuto()) return { u, usados: Object.values(u.m || {}).reduce((a, b) => a + b, 0), limite: null }; // en automático: total de todos los modelos
  const m = getModel();
  const v = +ls.get('lim2_' + m);
  return { u, usados: u.m?.[m] || 0, limite: v > 0 ? v : null }; // null = aún no se sabe
}
function registrarUso(m = getModel()) {
  const { u } = estadoCuota();
  u.m = u.m || {};
  u.m[m] = (u.m[m] || 0) + 1;
  ls.set('uso', JSON.stringify(u));
  const { usados, limite } = estadoCuota();
  if (!esAuto() && limite && usados > limite) {
    // Google sigue dejando: el límite real es mayor
    ls.set('lim2_' + m, '');
    toast(
      `Llevas ${usados} y Gemini te sigue dejando: tu límite real es mayor. Lo sabré en cuanto Google corte.`,
      4500
    );
  }
  pintarCuota();
  comprobarAvisosCuota();
}
function comprobarAvisosCuota() {
  if (!ajustes.avisoCuota) return;
  const { usados, limite } = estadoCuota();
  if (!limite) return;
  const resto = limite - usados;
  const nivel = resto <= 0 ? 'fin' : resto <= Math.max(2, Math.ceil(limite * 0.2)) ? 'poca' : '';
  if (!nivel) return;
  const clave = diaCuota() + getModel() + nivel;
  if (ls.get('avisoCuota') === clave) return;
  ls.set('avisoCuota', clave);
  const msg =
    nivel === 'fin'
      ? `Has usado tus ${limite} consultas de hoy. Vuelves a tener cuota a las ${horaDe(proximoReset())}.`
      : `Te quedan ${resto} consulta${resto > 1 ? 's' : ''} de Gemini hoy (de ${limite}).`;
  toast((nivel === 'fin' ? '🪫 ' : '🔋 ') + msg, 4500);
  avisar(nivel === 'fin' ? '🪫 Cuota de Gemini agotada' : '🔋 La cuota de Gemini se está acabando', msg);
}
function marcarSinCuota(tipo) {
  ls.set('cuotaHasta', tipo === 'dia' ? proximoReset() : Date.now() + 15 * 60000);
  if (tipo === 'dia' && !esAuto()) {
    const { usados, limite } = estadoCuota();
    if (usados > 0 && usados !== limite) {
      ls.set('lim2_' + getModel(), usados);
      setTimeout(
        () =>
          toast(
            `📏 Tu límite real con ${getModel()} es de ${usados} consultas al día. Lo he guardado.`,
            4500
          ),
        4800
      );
    }
  }
  avisar(
    '🪫 Sin cuota de Gemini',
    `Vuelves a tener cuota a las ${horaReset()}. Mientras, los fallos se guardan sin IA.`
  );
  render();
}
function pintarCuota() {
  const el = $('#cuota');
  if (!el) return;
  if (!getKey()) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const { usados, limite } = estadoCuota(),
    agot = cuotaAgotada();
  const resto = limite ? Math.max(0, limite - usados) : null;
  const clase =
    agot || resto === 0 ? 'off' : limite && resto <= Math.max(2, Math.ceil(limite * 0.2)) ? 'low' : 'ok';
  el.className = 'cuota ' + clase;
  el.innerHTML = agot
    ? `🪫 <b>${horaReset()}</b>`
    : limite
      ? `${clase === 'ok' ? '🔋' : '🪫'} <b>${resto}</b><small>/${limite}</small>`
      : `⚡ <b>${usados}</b><small> hoy</small>`;
  el.title = agot
    ? `Sin cuota de Gemini hasta las ${horaReset()}`
    : limite
      ? `Te quedan unas ${resto} de ${limite} consultas hoy`
      : `Llevas ${usados} consultas hoy (límite aún desconocido)`;
  const f = $('#cbarFill');
  if (f) {
    const pct = agot ? 100 : limite ? Math.min(100, (usados / limite) * 100) : 0;
    f.style.width = pct + '%';
    f.style.background = clase === 'ok' ? 'var(--green)' : clase === 'low' ? 'var(--yellow)' : 'var(--red)';
    $('#cuotaInfo').textContent = agot
      ? `Sin cuota. Vuelve a las ${horaReset()}.`
      : limite
        ? `Hoy llevas ${usados} de ${limite} con ${getModel()}. Se reinicia a las ${horaDe(proximoReset())}.`
        : esAuto()
          ? `Hoy llevas ${usados} consultas entre todos los modelos. Cada modelo tiene su propia cuota gratuita: cuando uno se acaba, la app usa otro.`
          : `Hoy llevas ${usados} con ${getModel()}. Tu límite aún no se sabe: la app lo averigua la primera vez que Google te corte (o ponlo tú abajo).`;
  }
}
$('#cuota').addEventListener('click', () => {
  const { usados, limite } = estadoCuota();
  toast(
    cuotaAgotada()
      ? `🪫 Sin cuota de Gemini. Vuelves a tener a las ${horaReset()}`
      : limite
        ? `🔋 Te quedan unas ${Math.max(0, limite - usados)} de ${limite} consultas hoy. Se reinicia a las ${horaDe(proximoReset())}`
        : `⚡ Llevas ${usados} consultas hoy. Aún no sé tu límite: lo sabré cuando Google corte por primera vez`,
    4500
  );
});

// ---- Avisos al terminar (útil si estás en otra pestaña) ----
let avisosSinVer = 0,
  marcaIcono = null;
function actualizarTitulo() {
  const proc = items.filter(i => i.estado === 'pendiente').length;
  let t = 'Mis Fallos · Autoescuela',
    marca = null;
  if (proc) {
    t = `⏳ Analizando ${proc}… · Mis Fallos`;
    marca = 'proc';
  } else if (avisosSinVer) {
    t = `(${avisosSinVer}) ✓ Listo · Mis Fallos`;
    marca = 'ok';
  } else if (cuotaAgotada()) marca = null;
  document.title = t;
  if (marca !== marcaIcono) {
    marcaIcono = marca;
    $('#favIcon').href = dibujarIcono(marca);
  }
}
// Pitido corto generado con Web Audio, sin archivos de sonido.
function sonar() {
  if (!ajustes.sonido) return;
  try {
    const ctx = sonar.ctx || (sonar.ctx = new (window.AudioContext || window.webkitAudioContext)());
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator(),
        g = ctx.createGain(),
        t = ctx.currentTime + i * 0.13;
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.3);
    });
  } catch {}
}
function avisar(titulo, cuerpo, id) {
  if (!document.hidden) return; // si estás mirando la app ya ves los mensajes normales
  avisosSinVer++;
  actualizarTitulo();
  sonar();
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const n = new Notification(titulo, {
        body: String(cuerpo || '').slice(0, 140),
        icon: ICONO,
        tag: 'mis-fallos-' + (id || titulo),
      });
      n.onclick = () => {
        window.focus();
        if (id && items.some(i => i.id === id)) irA(id);
        n.close();
      };
    } catch {}
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    avisosSinVer = 0;
    actualizarTitulo();
  }
});
async function pedirPermisoAvisos(silencioso) {
  if (!('Notification' in window)) {
    if (!silencioso) toast('Este navegador no permite avisos del sistema');
    return;
  }
  if (Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {}
  }
  pintarBotonAvisos();
  if (!silencioso)
    toast(
      Notification.permission === 'granted'
        ? '🔔 Avisos activados'
        : '🔕 Avisos bloqueados: actívalos en los ajustes del navegador',
      3500
    );
}
function pintarBotonAvisos() {
  const b = $('#btnAvisos');
  if (!b) return;
  const p = 'Notification' in window ? Notification.permission : 'no';
  b.textContent =
    p === 'granted'
      ? '🔔 Avisos del sistema activados'
      : p === 'denied'
        ? '🔕 Avisos bloqueados en el navegador'
        : p === 'no'
          ? '🔕 Este navegador no permite avisos'
          : '🔔 Activar avisos del sistema';
  b.disabled = p !== 'default';
}
$('#btnAvisos').addEventListener('click', () => pedirPermisoAvisos(false));

// ---- Inicio ----
(async () => {
  try {
    db = await openDB();
    await cargarImps();
    const raw = await dbAll(),
      migrar = [];
    for (const r of raw) {
      if (r.imgBuf) {
        r.img = new Blob([r.imgBuf], { type: 'image/jpeg' });
        delete r.imgBuf;
      } else if (r.img) {
        try {
          r.img = new Blob([await r.img.arrayBuffer()], { type: 'image/jpeg' });
          migrar.push(r);
        } catch {
          r._legacy = r.img;
          r.img = null;
          r.imgRota = true;
        }
      } else r.imgRota = true;
    }
    items = raw.sort((a, b) => b.created - a.created);
    try {
      tutor = (await kvGet('tutor')) || [];
    } catch {
      tutor = [];
    }
    if (!ls.get('migrAuto')) {
      ls.set('gemModel', 'auto');
      ls.set('migrAuto', '1');
    }
    (async () => {
      for (const r of migrar) {
        try {
          await dbPut(r);
        } catch {}
      }
    })();
    items
      .filter(i => i.estado === 'pendiente')
      .forEach(i => {
        i.estado = 'error';
        i.error = 'Se interrumpió el análisis';
      });
    try {
      navigator.storage?.persist?.();
    } catch {}
  } catch (e) {
    toast('No se pudo abrir el almacenamiento local');
  }
  render();
  if (!getKey()) setTimeout(() => toast('⚙️ Añade tu API key de Gemini para empezar', 4000), 600);
  completarPendientes();
  setInterval(completarPendientes, 10 * 60000);
  setInterval(() => {
    pintarCuota();
    actualizarTitulo();
  }, 60000);
})();

// Cuando vuelve la cuota, completa con IA los fallos que se guardaron sin ella
let completando = false;
async function completarPendientes() {
  if (completando || !getKey() || cuotaAgotada()) return;
  const pend = items
    .filter(i => (i.estado === 'basico' && ajustes.autoIA) || (i.estado === 'ok' && i.explicacionPendiente))
    .slice(0, 10);
  if (!pend.length) return;
  completando = true;
  for (const it of pend) {
    if (cuotaAgotada()) break;
    it.forzar = true;
    await analizar(it);
  }
  completando = false;
  const hechos = pend.filter(i => i.estado === 'ok' && !i.explicacionPendiente).length;
  if (hechos) toast(`✨ ${hechos} fallo${hechos > 1 ? 's' : ''} completado${hechos > 1 ? 's' : ''} con IA`);
}

// ---- Moverse entre imágenes con las flechas del teclado o deslizando (como en los fallos) ----
document.addEventListener('keydown', e => {
  if (document.body.dataset.v !== 'imagenes' || !impAbierta) return;
  if ($('#lb').classList.contains('open') || document.querySelector('dialog[open]')) return;
  if (e.target.matches?.('input, textarea, select')) return; // las flechas mueven el cursor al escribir
  if (e.key === 'ArrowLeft') moverImp(-1);
  if (e.key === 'ArrowRight') moverImp(1);
  if (e.key === 'Escape') $('#vImagenes [data-imp=volver]')?.click();
});
{
  let x0 = 0,
    y0 = 0,
    vale = false;
  $('#vImagenes').addEventListener(
    'touchstart',
    e => {
      // solo sobre la parte de la imagen: en el chat se puede querer seleccionar texto
      vale = !!impAbierta && !!e.target.closest('.impdet') && !e.target.closest('input, textarea, select');
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true }
  );
  $('#vImagenes').addEventListener(
    'touchend',
    e => {
      if (!vale) return;
      const dx = e.changedTouches[0].clientX - x0,
        dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) moverImp(dx < 0 ? 1 : -1);
    },
    { passive: true }
  );
}
