/*
 * Banco de preguntas de los juegos (normativa vigente, incluida la reforma de 2026).
 *
 * BANCO[tema] tiene:
 *   - pares: tarjetas pregunta/respuesta para Une, Memoria y ¿Cuál es la señal?
 *       { a: pregunta o s: clave de señal, b: respuesta, g: grupo, k: palabras clave, e: explicación }
 *       `g` agrupa tarjetas parecidas (las balizas, las velocidades...) para que las opciones falsas
 *       se parezcan de verdad; `k` se cruza con el texto de tus fallos para que salgan más las que
 *       tienen que ver con lo que fallas.
 *   - vf: afirmaciones de verdadero o falso.
 *   - orden: listas para ordenar (prioridad de las señales, P.A.S.).
 *
 * DGT[tema] son las preguntas tipo examen: { q, c (correcta), m (2 incorrectas), e, n }.
 * `n` explica por qué es falsa cada incorrecta, en el mismo orden que `m`. Las incorrectas están
 * pensadas como trampas típicas: la norma antigua, la de otro tipo de vía, un número cercano...
 *
 * Importante: los ids se generan por posición, así que las preguntas nuevas se añaden al final
 * (DGT_MAS) para no mezclar las estadísticas guardadas de cada una.
 */
/* ---- Banco de juegos: datos comprobados (normativa 2026) ---- */
// a = lo que se pregunta (o s = señal dibujada), b = respuesta, g = grupo (para que las opciones falsas se parezcan), k = palabras para relacionarlo con tus fallos, e = explicación
const BANCO = {
  Señales: {
    ico: '🚦',
    pares: [
      {
        s: 'ceda',
        b: 'Ceda el paso: debe ceder el paso a los vehículos de la vía a la que se aproxima.',
        g: 'pri',
        k: /ceda/,
        e: 'Triángulo invertido: obliga a ceder el paso, pero si no viene nadie no es obligatorio detenerse.',
      },
      {
        s: 'stop',
        b: 'Detención obligatoria: debe detenerse siempre y ceder el paso.',
        g: 'pri',
        k: /stop|detencion obligatoria/,
        e: 'Es la única señal octogonal: hay que detenerse por completo en la línea aunque no venga nadie.',
      },
      {
        s: 'prio',
        b: 'Calzada con prioridad: tiene prioridad en las intersecciones.',
        g: 'pri',
        k: /calzada con prioridad/,
        e: 'Rombo amarillo: mientras dure, los que llegan a su vía deben cederle el paso.',
      },
      {
        s: 'finprio',
        b: 'Fin de la calzada con prioridad.',
        g: 'pri',
        k: /fin de (la )?calzada|prioridad/,
        e: 'Las franjas negras sobre una señal indican siempre el final de lo que esa señal establecía.',
      },
      {
        s: 'r5',
        b: 'Prioridad al sentido contrario: debe ceder el paso a los que vienen de frente.',
        g: 'est',
        k: /sentido contrario|estrechamiento/,
        e: 'Señal redonda = obligación para usted. Su flecha es la roja (hacia arriba): la roja es siempre la que cede.',
      },
      {
        s: 'r6',
        b: 'Prioridad respecto al sentido contrario: tiene prioridad sobre los que vienen de frente.',
        g: 'est',
        k: /sentido contrario|estrechamiento/,
        e: 'Señal cuadrada azul = le informa de una ventaja. Su flecha es la blanca; la roja (los de enfrente) cede.',
      },
      {
        s: 'dirprohib',
        b: 'Entrada prohibida: no puede entrar en esa vía.',
        g: 'pro',
        k: /direccion prohibida|entrada prohibida/,
        e: 'Disco rojo con franja blanca: se coloca a la entrada de una vía por la que no se puede circular en ese sentido.',
      },
      {
        s: 'circprohib',
        b: 'Circulación prohibida a toda clase de vehículos en ambos sentidos.',
        g: 'pro',
        k: /circulacion prohibida/,
        e: 'Disco blanco con borde rojo y vacío: nadie puede circular por esa vía, en ningún sentido.',
      },
      {
        s: 'vmax50',
        b: 'Velocidad máxima: prohíbe circular a más de 50 km/h.',
        g: 'vel',
        k: /velocidad maxima/,
        e: 'Borde rojo = prohibición: prohíbe superar la velocidad indicada.',
      },
      {
        s: 'vmin60',
        b: 'Velocidad mínima: obliga a circular, como mínimo, a 60 km/h.',
        g: 'vel',
        k: /velocidad minima/,
        e: 'Redonda azul = obligación: debe ir al menos a esa velocidad, si las circunstancias lo permiten.',
      },
      {
        s: 'vacons',
        b: 'Velocidad aconsejada: recomienda no superar los 60 km/h.',
        g: 'vel',
        k: /aconsejad/,
        e: 'Cuadrada azul = indicación: solo aconseja. La que obliga es la redonda.',
      },
      {
        s: 'noadel',
        b: 'Adelantamiento prohibido.',
        g: 'pro',
        k: /adelantamiento prohibido|prohibido adelantar/,
        e: 'El turismo rojo (el que adelantaría) es el que tiene prohibido adelantar al negro.',
      },
      {
        s: 'noest',
        b: 'Estacionamiento prohibido; sí se permite la parada.',
        g: 'par',
        k: /estacionamiento|estacionar|parada/,
        e: 'Una franja = no estacionar. Aspa (dos franjas) = ni parar ni estacionar.',
      },
      {
        s: 'noparar',
        b: 'Parada y estacionamiento prohibidos.',
        g: 'par',
        k: /estacionamiento|estacionar|parada/,
        e: 'El aspa prohíbe las dos cosas: la parada y el estacionamiento.',
      },
      {
        s: 'finprohib',
        b: 'Fin de prohibiciones: terminan las prohibiciones señalizadas antes.',
        g: 'par',
        k: /fin de (las )?prohibiciones|fin de (todas )?las restricciones/,
        e: 'Disco blanco con franjas negras: deja sin efecto las prohibiciones anteriores.',
      },
      {
        s: 'oblig',
        b: 'Sentido obligatorio: debe circular en la dirección que indica la flecha.',
        g: 'obl',
        k: /sentido obligatorio/,
        e: 'Redonda azul = obligación: solo puede seguir en la dirección de la flecha.',
      },
      {
        s: 'glorieta',
        b: 'Intersección de sentido giratorio obligatorio.',
        g: 'obl',
        k: /glorieta|giratorio|rotonda/,
        e: 'Las flechas en círculo obligan a circular alrededor, en sentido contrario a las agujas del reloj.',
      },
      {
        s: 'inter',
        b: 'Peligro por la proximidad de una intersección con una vía cuyos usuarios deben ceder el paso.',
        g: 'pel',
        k: /interseccion con prioridad/,
        e: 'La línea gruesa es su vía (con prioridad); la fina es la vía que cruza y debe cederle el paso.',
      },
      {
        s: 'semaf',
        b: 'Peligro por la proximidad de una intersección regulada por semáforos.',
        g: 'pel',
        k: /semaforo/,
        e: 'Triángulo = advertencia de peligro: le prepara para un semáforo que quizá aún no ve.',
      },
      {
        s: 'peat',
        b: 'Peligro por la proximidad de un paso para peatones.',
        g: 'pel',
        k: /peaton/,
        e: 'Triángulo rojo = peligro: avisa de que el paso está más adelante. La cuadrada azul indica que está justo ahí.',
      },
      {
        s: 'pasopeat',
        b: 'Situación de un paso para peatones.',
        g: 'obl',
        k: /paso (para|de) peatones/,
        e: 'Cuadrada azul = indicación: el paso está justo donde está la señal.',
      },
      {
        s: 'curva',
        b: 'Peligro por la proximidad de una curva peligrosa hacia la derecha.',
        g: 'pel',
        k: /curva/,
        e: 'La flecha dibuja hacia dónde gira la curva. Reduzca la velocidad antes de entrar en ella.',
      },
      {
        s: 'estrecha',
        b: 'Peligro por estrechamiento de la calzada por ambos lados.',
        g: 'pel',
        k: /estrechamiento/,
        e: 'Las líneas se juntan: más adelante la calzada se estrecha.',
      },
      {
        s: 'bal3',
        b: 'Proximidad de un paso a nivel, puente móvil o muelle, a unos 200 metros.',
        g: 'bal',
        k: /franja|baliza|paso a nivel|puente movil|muelle/,
        e: '3 franjas = 200 m, 2 = 150 m, 1 = 100 m. Empiece en 200 y baje de 50 en 50.',
      },
      {
        s: 'bal2',
        b: 'Proximidad de un paso a nivel, puente móvil o muelle, a unos 150 metros.',
        g: 'bal',
        k: /franja|baliza|paso a nivel|puente movil|muelle/,
        e: '3 franjas = 200 m, 2 = 150 m, 1 = 100 m. Empiece en 200 y baje de 50 en 50.',
      },
      {
        s: 'bal1',
        b: 'Proximidad de un paso a nivel, puente móvil o muelle, a unos 100 metros.',
        g: 'bal',
        k: /franja|baliza|paso a nivel|puente movil|muelle/,
        e: '3 franjas = 200 m, 2 = 150 m, 1 = 100 m. La de 1 franja es la última, a 100 m.',
      },
      {
        s: 'nogirizq',
        b: 'Giro a la izquierda prohibido.',
        g: 'pro',
        k: /giro a la izquierda/,
        e: 'Flecha cruzada por una franja roja: prohíbe justo ese movimiento.',
      },
      {
        s: 'nocambio',
        b: 'Cambio de sentido prohibido.',
        g: 'pro',
        k: /cambio de sentido/,
        e: 'La flecha en forma de U cruzada prohíbe dar la vuelta para circular en sentido contrario.',
      },
    ],
    vf: [
      {
        t: 'La señal cuadrada azul con un número obliga a no superar esa velocidad.',
        v: false,
        s: 'vacons',
        e: 'Es una velocidad aconsejada: solo recomienda. La obligatoria es la redonda con borde rojo.',
      },
      {
        t: 'Las señales triangulares con borde rojo advierten de un peligro.',
        v: true,
        s: 'curva',
        e: 'Triangular = peligro; circular = prohibición u obligación; cuadrada = indicación.',
      },
      {
        t: 'La señal azul con una franja roja prohíbe la parada.',
        v: false,
        s: 'noest',
        e: 'Una franja solo prohíbe estacionar. Para prohibir la parada lleva aspa.',
      },
      {
        t: 'Una baliza con 2 franjas rojas indica que el paso a nivel está a unos 150 metros.',
        v: true,
        s: 'bal2',
        k: /franja|baliza|paso a nivel/,
        e: '3 franjas = 200 m, 2 = 150 m, 1 = 100 m.',
      },
      {
        t: 'Una baliza con 1 franja roja indica que el paso a nivel está a unos 50 metros.',
        v: false,
        s: 'bal1',
        e: '1 franja = 100 m (3 = 200 m, 2 = 150 m).',
        k: /franja|baliza|paso a nivel/,
      },
      {
        t: 'Ante una señal de detención obligatoria, puede continuar sin detenerse si no se aproxima ningún vehículo.',
        v: false,
        s: 'stop',
        e: 'Con STOP hay que detenerse siempre por completo.',
      },
      {
        t: 'Desde el 1 de julio de 2025 está en vigor un nuevo catálogo de señales.',
        v: true,
        e: 'Entró en vigor un catálogo renovado: algunas señales cambiaron de dibujo y se añadieron otras nuevas.',
      },
    ],
    orden: [
      {
        titulo: '¿En qué orden prevalecen las indicaciones? (de mayor a menor)',
        items: [
          'Agentes de la circulación',
          'Señalización circunstancial (conos, paneles…)',
          'Semáforos',
          'Señales verticales',
          'Marcas viales',
        ],
        k: /agente|semaforo|prevalec|obedecer/,
        e: 'Prevalece lo más reciente y concreto: el agente ve la situación en ese momento; las marcas pintadas son lo más permanente.',
      },
    ],
  },
  Velocidad: {
    ico: '⏱️',
    pares: [
      {
        a: '¿Cuál es la velocidad máxima a la que puede circular un turismo por una autovía?',
        b: '120 km/h.',
        g: 'kmh',
        k: /autopista|autovia/,
        e: 'Es el límite genérico más alto para turismos y motocicletas.',
      },
      {
        a: '¿A qué velocidad mínima debe circular un turismo por una autopista, salvo causa justificada?',
        b: '60 km/h.',
        g: 'kmh',
        k: /minima/,
        e: 'No se puede circular por debajo de la mitad del límite genérico: la mitad de 120 son 60.',
      },
      {
        a: '¿Cuál es la velocidad máxima de un turismo en una carretera convencional?',
        b: '90 km/h.',
        g: 'kmh',
        k: /convencional/,
        e: 'Desde 2019 el máximo en carreteras convencionales es 90 km/h para turismos y motocicletas.',
      },
      {
        a: 'En una vía urbana con dos o más carriles por sentido, ¿cuál es la velocidad máxima genérica?',
        b: '50 km/h.',
        g: 'kmh',
        k: /urbana|poblado|ciudad|calle/,
        e: 'Con más carriles por sentido la vía es más ancha y separada: se permite algo más, 50 km/h.',
      },
      {
        a: 'En una vía urbana con un único carril por sentido, ¿cuál es la velocidad máxima genérica?',
        b: '30 km/h.',
        g: 'kmh',
        k: /urbana|poblado|ciudad|calle/,
        e: 'Con un solo carril por sentido hay más riesgo de atropello: 30 km/h.',
      },
      {
        a: 'En una vía urbana de plataforma única de calzada y acera, ¿cuál es la velocidad máxima?',
        b: '20 km/h.',
        g: 'kmh',
        k: /plataforma unica/,
        e: 'Acera y calzada al mismo nivel: los peatones tienen prioridad y se circula a 20 km/h.',
      },
      {
        a: 'Al adelantar a un ciclista en una vía interurbana, ¿cómo debe adecuar su velocidad?',
        b: 'Reduciéndola al menos 20 km/h por debajo del límite.',
        g: 'reg',
        k: /ciclista/,
        e: 'Novedad de 2026: además de 1,5 m de separación, hay que reducir al menos 20 km/h.',
      },
      {
        a: 'En vía urbana, ¿a partir de qué exceso de velocidad se comete un delito?',
        b: 'Más de 60 km/h por encima del límite.',
        g: 'del',
        k: /delito|penal/,
        e: 'Por ejemplo, circular a más de 110 km/h en una vía limitada a 50 ya es delito, no solo infracción.',
      },
      {
        a: 'En vía interurbana, ¿a partir de qué exceso de velocidad se comete un delito?',
        b: 'Más de 80 km/h por encima del límite.',
        g: 'del',
        k: /delito|penal/,
        e: 'Por ejemplo, circular a más de 200 km/h por una autovía (120 + 80) ya es delito.',
      },
      {
        a: 'Con carácter general, ¿está permitido circular a una velocidad anormalmente reducida?',
        b: 'No, salvo causa justificada; nunca por debajo de la mitad del límite genérico.',
        g: 'reg',
        k: /minima|lento|reducida/,
        e: 'Circular demasiado despacio sin motivo también es peligroso y se sanciona.',
      },
      {
        a: 'Al adelantar en una carretera convencional, ¿puede superar el límite de velocidad?',
        b: 'No, en ningún caso.',
        g: 'reg',
        k: /adelant/,
        e: 'Antes se permitía superarlo en 20 km/h para adelantar; desde 2019 ya no.',
      },
    ],
    vf: [
      {
        t: 'Para adelantar en una carretera convencional se puede circular a 110 km/h.',
        v: false,
        e: 'No se puede superar el límite ni siquiera para adelantar.',
      },
      {
        t: 'En una vía urbana con un único carril por sentido, la velocidad máxima es de 30 km/h.',
        v: true,
        e: '1 carril por sentido = 30; 2 o más = 50; plataforma única = 20.',
      },
      {
        t: 'En una vía urbana de plataforma única, la velocidad máxima es de 20 km/h.',
        v: true,
        e: 'Acera y calzada al mismo nivel: el peatón tiene prioridad y se circula a 20.',
      },
      {
        t: 'En una autovía, circular a 50 km/h sin causa justificada es una velocidad anormalmente reducida.',
        v: true,
        e: 'La mínima es 60 km/h (la mitad de 120).',
      },
      {
        t: 'Un turismo puede circular a 100 km/h por una carretera convencional.',
        v: false,
        e: 'El máximo es 90 km/h.',
      },
      {
        t: 'Al adelantar a un ciclista en vía interurbana debe reducir la velocidad al menos 20 km/h por debajo del límite.',
        v: true,
        e: 'Novedad de 2026, además de dejar 1,5 m de separación.',
      },
    ],
  },
  Prioridad: {
    ico: '🔀',
    pares: [
      {
        a: 'En una intersección sin señalizar, ¿quién tiene prioridad de paso?',
        b: 'Los vehículos que se aproximan por la derecha.',
        k: /sin senal|derecha/,
        s: 'cruce',
        e: 'Regla general: tiene prioridad el que viene por su derecha. En el dibujo, debe cederle el paso al turismo rojo.',
      },
      {
        a: 'En una glorieta, ¿quién tiene prioridad de paso?',
        b: 'Los vehículos que ya circulan por la glorieta.',
        k: /glorieta|rotonda/,
        s: 'glorieta',
        e: 'Los que circulan por la glorieta tienen prioridad sobre los que pretenden entrar.',
      },
      {
        a: 'En una intersección sin señalizar entre una vía pavimentada y otra sin pavimentar, ¿quién tiene prioridad?',
        b: 'Los que circulan por la vía pavimentada.',
        k: /pavimentad|tierra/,
        e: 'La vía pavimentada tiene preferencia sobre la que no lo está.',
      },
      {
        a: 'En una intersección sin señalizar, ¿tienen prioridad los vehículos que circulan sobre raíles?',
        b: 'Sí, tienen prioridad sobre los demás.',
        k: /tranvia|railes/,
        e: 'Los vehículos que circulan sobre raíles no pueden apartarse, por eso tienen preferencia.',
      },
      {
        a: 'En un estrechamiento sin señalizar, ¿quién tiene prioridad?',
        b: 'El vehículo que haya entrado primero.',
        k: /estrechamiento/,
        e: 'Si ninguna señal dice otra cosa, pasa el que ya ha entrado en el tramo estrecho.',
      },
      {
        a: 'En un tramo estrecho de gran pendiente, ¿quién tiene prioridad, como norma general?',
        b: 'El que circula en sentido ascendente, salvo que tenga un apartadero más cerca.',
        k: /pendiente|subida|bajada/,
        e: 'Arrancar cuesta arriba es más difícil, así que cede el que baja, salvo que el que sube tenga un apartadero más próximo.',
      },
      {
        a: 'Al girar para entrar en otra vía, ¿debe ceder el paso a los peatones que la cruzan?',
        b: 'Sí, aunque no exista paso para peatones.',
        k: /peaton/,
        e: 'Al girar debe ceder el paso a los peatones que cruzan la calzada a la que se incorpora.',
      },
      {
        a: 'En una calle de plataforma única, ¿quién tiene prioridad?',
        b: 'Los peatones.',
        k: /plataforma unica/,
        e: 'Novedad de 2026: en las calles de plataforma única el peatón tiene prioridad.',
      },
      {
        a: 'Un vehículo de urgencia circula en servicio con señales luminosas y acústicas. ¿Qué debe hacer?',
        b: 'Facilitarle el paso, apartándose con precaución.',
        k: /emergencia|urgencia|ambulancia|sirena/,
        e: 'En servicio de urgencia (luz y sonido) tienen prioridad; apártese sin maniobras bruscas.',
      },
      {
        a: 'Al incorporarse a una autovía desde el carril de aceleración, ¿quién tiene prioridad?',
        b: 'Los vehículos que ya circulan por la autovía.',
        k: /incorpora|aceleracion/,
        e: 'Quien se incorpora cede el paso; el carril de aceleración sirve para alcanzar velocidad y buscar hueco.',
      },
      {
        a: 'Va a girar a la derecha y un ciclista continúa recto por el carril bici. ¿Quién tiene prioridad?',
        b: 'El ciclista.',
        k: /ciclista|carril bici/,
        e: 'Al girar debe ceder el paso a los ciclistas que siguen recto por su carril o arcén.',
      },
    ],
    vf: [
      {
        t: 'Si un agente le ordena detenerse con el semáforo en verde, debe detenerse.',
        v: true,
        e: 'Las órdenes de los agentes prevalecen sobre cualquier otra señal.',
      },
      {
        t: 'En una glorieta tienen prioridad los vehículos que pretenden entrar en ella.',
        v: false,
        s: 'glorieta',
        e: 'Tienen prioridad los que ya circulan por la glorieta.',
      },
      {
        t: 'Ante una señal de ceda el paso es obligatorio detenerse siempre.',
        v: false,
        s: 'ceda',
        e: 'Solo si es necesario para ceder el paso. La que obliga a detenerse siempre es el STOP.',
      },
      {
        t: 'Las marcas viales prevalecen sobre las señales verticales.',
        v: false,
        e: 'Al revés: las señales verticales prevalecen sobre las marcas viales.',
      },
      {
        t: 'Los semáforos prevalecen sobre las señales verticales.',
        v: true,
        e: 'Orden: agentes > señalización circunstancial > semáforos > señales verticales > marcas viales.',
      },
      {
        t: 'En una intersección sin señalizar tienen prioridad los vehículos que se aproximan por la izquierda.',
        v: false,
        s: 'cruce',
        e: 'Tienen prioridad los que se aproximan por la derecha.',
      },
    ],
    orden: [
      {
        titulo: '¿En qué orden prevalecen las indicaciones? (de mayor a menor)',
        items: [
          'Agentes de la circulación',
          'Señalización circunstancial (conos, paneles…)',
          'Semáforos',
          'Señales verticales',
          'Marcas viales',
        ],
        k: /agente|semaforo|prevalec|obedecer/,
        e: 'Prevalece lo más reciente y concreto: el agente ve la situación en ese momento; las marcas pintadas son lo más permanente.',
      },
    ],
  },
  Adelantamientos: {
    ico: '🚗',
    pares: [
      {
        a: 'Como norma general, ¿por qué lado se debe adelantar?',
        b: 'Por la izquierda.',
        k: /izquierda/,
        e: 'Se circula por la derecha, así que el adelantamiento se hace por la izquierda.',
      },
      {
        a: 'Al adelantar a un ciclista en vía interurbana, ¿qué separación lateral mínima debe dejar?',
        b: '1,5 metros.',
        k: /ciclista|separacion/,
        e: 'El ciclista puede desequilibrarse con el desplazamiento de aire; 1,5 m le da margen.',
      },
      {
        a: 'Al rebasar un vehículo detenido por avería o accidente, ¿qué debe hacer?',
        b: 'Dejar 1,5 m de separación y reducir al menos 20 km/h.',
        k: /averia|accidente|detenido|inmovilizado/,
        e: 'Novedad de 2026 para proteger a quien está fuera del vehículo o trabajando en la vía.',
      },
      {
        a: 'En vía urbana, ¿qué distancia debe mantener con un ciclista que circula delante?',
        b: 'Al menos 5 metros.',
        k: /ciclista/,
        e: 'Novedad de 2026: el ciclista suele circular por el centro del carril y debe dejarle 5 m.',
      },
      {
        a: '¿En qué caso está permitido adelantar por la derecha?',
        b: 'Cuando el vehículo de delante indica que va a girar a la izquierda y se ha desplazado.',
        k: /derecha/,
        e: 'Si se ha desplazado a la izquierda para girar, puede pasar por su derecha.',
      },
      {
        a: 'Si está siendo adelantado, ¿qué debe hacer?',
        b: 'Ceñirse a la derecha y no aumentar la velocidad.',
        k: /adelantado/,
        e: 'Facilitar el adelantamiento es obligatorio: no aumente la velocidad.',
      },
      {
        a: 'Para adelantar a un ciclista en una vía con dos carriles por sentido, ¿qué debe hacer?',
        b: 'Cambiar completamente de carril.',
        k: /ciclista|carril/,
        e: 'Novedad de 2026: si hay más de un carril por sentido, ocupe completamente el otro carril.',
      },
    ],
    vf: [
      {
        t: 'Está permitido adelantar en un cambio de rasante de visibilidad reducida si se hace con rapidez.',
        v: false,
        e: 'Sin visibilidad no puede ver lo que viene de frente: está prohibido.',
      },
      {
        t: 'Está prohibido adelantar en los pasos para peatones señalizados.',
        v: true,
        s: 'pasopeat',
        e: 'Podría tapar a un peatón que está cruzando.',
      },
      {
        t: 'El conductor que va a ser adelantado no debe aumentar su velocidad.',
        v: true,
        e: 'Si acelera, alarga el adelantamiento y lo hace peligroso.',
      },
      {
        t: 'En una vía con dos carriles por sentido, para adelantar a un ciclista basta con dejar 1 metro de separación.',
        v: false,
        e: 'Desde 2026 debe cambiar completamente de carril.',
      },
      {
        t: 'Para adelantar en una carretera convencional puede superar el límite de velocidad en 20 km/h.',
        v: false,
        e: 'Ya no está permitido.',
      },
    ],
  },
  'Alcohol y drogas': {
    ico: '🍺',
    pares: [
      {
        a: 'Con carácter general, ¿cuál es la tasa máxima de alcohol en aire espirado?',
        b: '0,25 miligramos por litro.',
        g: 'aire',
        k: /aire/,
        e: 'En aire la cifra es la mitad que en sangre: 0,5 en sangre = 0,25 en aire.',
      },
      {
        a: 'Con carácter general, ¿cuál es la tasa máxima de alcohol en sangre?',
        b: '0,5 gramos por litro.',
        g: 'sangre',
        k: /sangre/,
        e: 'Es el doble que en aire: 0,25 × 2 = 0,5.',
      },
      {
        a: '¿Qué tasa máxima de alcohol en aire espirado pueden tener los conductores noveles y profesionales?',
        b: '0,15 miligramos por litro.',
        g: 'aire',
        k: /novel|profesional/,
        e: 'Es más estricta para quien tiene menos experiencia o conduce por trabajo.',
      },
      {
        a: '¿Qué tasa máxima de alcohol en sangre pueden tener los conductores noveles y profesionales?',
        b: '0,3 gramos por litro.',
        g: 'sangre',
        k: /novel|profesional/,
        e: 'El doble que en aire: 0,15 × 2 = 0,3.',
      },
      {
        a: '¿A partir de qué tasa de alcohol en aire espirado se comete un delito?',
        b: 'Más de 0,60 miligramos por litro.',
        g: 'aire',
        k: /delito|penal/,
        e: 'Por encima ya no es solo una infracción administrativa: es delito contra la seguridad vial.',
      },
      {
        a: '¿A partir de qué tasa de alcohol en sangre se comete un delito?',
        b: 'Más de 1,2 gramos por litro.',
        g: 'sangre',
        k: /delito|penal/,
        e: 'Es el equivalente en sangre de 0,60 en aire (el doble).',
      },
      {
        a: '¿Qué cantidad de drogas está permitida al conducir?',
        b: 'Ninguna: basta con dar positivo.',
        k: /droga/,
        e: 'No hay tasa permitida: cualquier presencia en el organismo se sanciona.',
      },
      {
        a: '¿Durante cuánto tiempo se aplica a los conductores noveles la tasa de alcohol reducida?',
        b: 'Durante los 2 primeros años.',
        k: /novel/,
        e: 'Durante los 2 primeros años de permiso se aplica la tasa reducida (0,15 en aire).',
      },
    ],
    vf: [
      {
        t: 'Tomar café o ducharse con agua fría reduce la tasa de alcohol.',
        v: false,
        e: 'Solo el tiempo elimina el alcohol del organismo.',
      },
      {
        t: 'Existe una cantidad mínima de drogas permitida para conducir.',
        v: false,
        e: 'Basta con dar positivo.',
      },
      {
        t: 'Un conductor novel puede conducir con una tasa de 0,20 mg/l en aire espirado.',
        v: false,
        e: 'Su máximo es 0,15 mg/l.',
      },
      {
        t: 'Conducir con más de 0,60 mg/l de alcohol en aire espirado es delito.',
        v: true,
        e: 'A partir de esa tasa es un delito, no solo una infracción.',
      },
      {
        t: 'Con carácter general, la tasa máxima de alcohol en sangre es de 0,5 g/l.',
        v: true,
        e: 'Y en aire espirado, la mitad: 0,25 mg/l.',
      },
    ],
  },
  Alumbrado: {
    ico: '💡',
    pares: [
      {
        a: 'Al circular por un túnel, ¿qué alumbrado debe llevar como mínimo?',
        b: 'La luz de cruce.',
        k: /tunel/,
        e: 'Aunque el túnel esté iluminado, la luz de cruce hace que los demás le vean bien.',
      },
      {
        a: '¿Cuándo debe utilizar la luz antiniebla trasera?',
        b: 'Solo con niebla espesa o lluvia o nieve muy intensas.',
        k: /antiniebla|niebla/,
        e: 'Es muy potente y deslumbra al que va detrás si se usa sin necesidad.',
      },
      {
        a: 'Circulando de noche con luz de carretera, se cruza con otro vehículo. ¿Qué debe hacer?',
        b: 'Cambiar a la luz de cruce para no deslumbrar.',
        k: /deslumbr|cruce/,
        e: 'La luz de carretera deslumbra al que viene de frente; por eso se llama luz "de cruce".',
      },
      {
        a: '¿Cuándo deben llevar encendida la luz de cruce las motocicletas?',
        b: 'Siempre, también de día.',
        k: /moto/,
        e: 'Las motocicletas se ven peor, por eso llevan siempre la luz de cruce encendida.',
      },
      {
        a: 'Su vehículo queda inmovilizado en la calzada. ¿Cómo debe señalizarlo?',
        b: 'Con la señal de emergencia y la baliza V-16.',
        k: /inmoviliz|averia/,
        s: 'v16',
        e: 'Los demás deben verle desde lejos; la V-16 sustituye a los triángulos desde 2026.',
      },
      {
        a: '¿En qué casos puede utilizar la luz antiniebla delantera?',
        b: 'Con niebla, lluvia, nieve, humo o en vías estrechas con muchas curvas.',
        k: /antiniebla|niebla/,
        e: 'La delantera ilumina el borde de la vía, por eso también se permite en vías estrechas con curvas.',
      },
    ],
    vf: [
      {
        t: 'En un túnel bien iluminado puede circular sin luces.',
        v: false,
        e: 'En los túneles debe llevar, como mínimo, la luz de cruce.',
      },
      {
        t: 'La luz antiniebla trasera puede utilizarse con lluvia débil.',
        v: false,
        e: 'Solo con niebla espesa o lluvia o nieve muy intensas.',
      },
      {
        t: 'Las motocicletas deben circular con la luz de cruce encendida también de día.',
        v: true,
        e: 'Así se las ve mejor, de día y de noche.',
      },
      {
        t: 'Si de noche se cruza con otro vehículo, debe sustituir la luz de carretera por la de cruce.',
        v: true,
        e: 'Para no deslumbrar al que viene de frente.',
      },
    ],
  },
  Estacionamiento: {
    ico: '🅿️',
    pares: [
      {
        a: '¿Qué se considera una parada?',
        b: 'Una inmovilización de hasta 2 minutos sin que el conductor abandone el vehículo.',
        k: /parada|parar/,
        e: 'La parada es una detención breve: máximo 2 minutos y el conductor no se baja.',
      },
      {
        a: '¿Cuándo una inmovilización se considera estacionamiento?',
        b: 'Si dura más de 2 minutos o el conductor abandona el vehículo.',
        k: /estacion/,
        e: 'Basta con una de las dos cosas: más de 2 minutos o bajarse del vehículo.',
      },
      {
        a: '¿Qué indica una línea amarilla continua junto al bordillo?',
        b: 'Prohibidas la parada y el estacionamiento.',
        k: /amarilla|bordillo/,
        s: 'amacont',
        e: 'Continua = ni parar ni estacionar.',
      },
      {
        a: '¿Qué indica una línea amarilla discontinua junto al bordillo?',
        b: 'Prohibido el estacionamiento; se permite la parada.',
        k: /amarilla|bordillo/,
        s: 'amadisc',
        e: 'Discontinua = puede parar un momento, pero no estacionar.',
      },
      {
        a: '¿Qué prohíbe esta señal?',
        b: 'Solo el estacionamiento.',
        k: /estacionamiento prohibido/,
        s: 'noest',
        e: 'Una franja = una prohibición (estacionar). Dos franjas en aspa = dos (parar y estacionar).',
      },
      {
        a: '¿Qué prohíbe esta señal?',
        b: 'La parada y el estacionamiento.',
        k: /parada y estacionamiento/,
        s: 'noparar',
        e: 'El aspa prohíbe las dos cosas.',
      },
      {
        a: '¿Está permitido estacionar en doble fila?',
        b: 'No, está prohibido.',
        k: /doble fila/,
        e: 'Bloquea a los vehículos estacionados y estrecha la calzada.',
      },
    ],
    vf: [
      {
        t: 'Si permanece 5 minutos dentro del vehículo detenido, se considera una parada.',
        v: false,
        e: 'Más de 2 minutos ya es estacionamiento.',
      },
      {
        t: 'Junto a una línea amarilla discontinua está permitida la parada.',
        v: true,
        s: 'amadisc',
        e: 'Discontinua: se puede parar, pero no estacionar.',
      },
      {
        t: 'Si el conductor abandona el vehículo, aunque sea un minuto, se considera estacionamiento.',
        v: true,
        e: 'Abandonar el vehículo convierte la parada en estacionamiento.',
      },
      {
        t: 'Junto a una línea amarilla continua se permite la parada, pero no el estacionamiento.',
        v: false,
        s: 'amacont',
        e: 'La continua prohíbe las dos cosas.',
      },
    ],
  },
  Documentación: {
    ico: '🪪',
    pares: [
      {
        a: '¿Con cuántos puntos comienza un conductor novel?',
        b: 'Con 8 puntos.',
        g: 'pt',
        k: /punto/,
        e: 'Se empieza con menos puntos porque aún no hay experiencia.',
      },
      {
        a: 'Si un conductor novel no pierde puntos durante 2 años, ¿cuántos tendrá?',
        b: '12 puntos.',
        g: 'pt',
        k: /punto/,
        e: 'Si conduce 2 años sin perder puntos, pasa de 8 a 12.',
      },
      {
        a: '¿Cuál es el saldo máximo de puntos que se puede alcanzar?',
        b: '15 puntos.',
        g: 'pt',
        k: /punto/,
        e: 'Se suman puntos extra por buena conducta hasta llegar a 15.',
      },
      {
        a: '¿Durante cuánto tiempo es obligatorio llevar la señal de conductor novel (L)?',
        b: 'Durante el primer año.',
        k: /\bl\b|novel/,
        e: 'La L se lleva el primer año; la tasa de alcohol reducida dura 2 años.',
      },
      {
        a: '¿Cuándo debe pasar la primera ITV un turismo particular?',
        b: 'A los 4 años.',
        g: 'itv',
        k: /itv/,
        e: 'Un turismo nuevo no pasa la ITV hasta cumplir 4 años.',
      },
      {
        a: 'Un turismo particular de entre 4 y 10 años, ¿cada cuánto debe pasar la ITV?',
        b: 'Cada 2 años.',
        g: 'itv',
        k: /itv/,
        e: 'Truco: a los 4 años, luego cada 2 hasta los 10 y después cada año.',
      },
      {
        a: 'Un turismo particular de más de 10 años, ¿cada cuánto debe pasar la ITV?',
        b: 'Cada año.',
        g: 'itv',
        k: /itv/,
        e: 'Cuanto más antiguo es el vehículo, más a menudo se inspecciona.',
      },
    ],
    vf: [
      {
        t: 'Al obtener el permiso de conducción se comienza con 12 puntos.',
        v: false,
        e: 'Se empieza con 8; a los 2 años sin perder ninguno, 12.',
      },
      {
        t: 'El saldo máximo de puntos que puede tener un conductor es de 15.',
        v: true,
        e: 'Se consiguen puntos extra por no cometer infracciones.',
      },
      {
        t: 'Un turismo particular nuevo pasa su primera ITV a los 4 años.',
        v: true,
        e: 'Luego cada 2 años hasta los 10, y después cada año.',
      },
      {
        t: 'La señal L es obligatoria durante los 2 primeros años de permiso.',
        v: false,
        e: 'La L es obligatoria durante el primer año.',
      },
    ],
  },
  'Seguridad vial': {
    ico: '🛡️',
    pares: [
      {
        a: '¿Qué sanción conlleva utilizar el teléfono móvil sujetándolo con la mano mientras conduce?',
        b: '200 euros y la pérdida de 6 puntos.',
        k: /movil|telefono/,
        e: 'Es una de las distracciones más peligrosas; por eso se pierden tantos puntos.',
      },
      {
        a: '¿Cuántos puntos se pierden por no utilizar el cinturón de seguridad?',
        b: '4 puntos.',
        k: /cinturon/,
        e: 'También 4 puntos por no llevar casco o sistema de retención infantil.',
      },
      {
        a: 'Los menores de 135 cm de estatura, ¿cómo deben viajar en un turismo?',
        b: 'En un sistema de retención infantil adecuado.',
        k: /nino|menor|135|silla/,
        e: 'El cinturón de adulto no les sujeta bien; necesitan una silla o un elevador.',
      },
      {
        a: 'Como referencia práctica, ¿qué distancia de seguridad debe mantener con el vehículo de delante?',
        b: 'Al menos 2 segundos.',
        k: /distancia/,
        e: 'Cuente 2 segundos desde que el de delante pasa un punto hasta que lo pasa usted; con lluvia, el doble.',
      },
      {
        a: 'Desde 2026, ¿con qué debe señalizar su vehículo inmovilizado en la vía?',
        b: 'Con la baliza V-16 conectada.',
        k: /v ?16|triangulo|averia/,
        s: 'v16',
        e: 'Se coloca en el techo sin salir a la calzada; por eso sustituye a los triángulos.',
      },
      {
        a: 'En una retención en una vía de 3 carriles, ¿cómo se forma el pasillo de emergencia?',
        b: 'Carril izquierdo hacia la izquierda; central y derecho hacia la derecha.',
        g: 'pas',
        k: /pasillo|retencion|atasco/,
        s: 'pasillo3',
        e: 'El hueco queda entre el carril izquierdo y el central (línea roja del dibujo).',
      },
      {
        a: 'En una retención en una vía de 2 carriles, ¿cómo se forma el pasillo de emergencia?',
        b: 'Cada carril hacia su lado, dejando libre el centro.',
        g: 'pas',
        k: /pasillo|retencion|atasco/,
        s: 'pasillo2',
        e: 'El izquierdo se desplaza a la izquierda y el derecho a la derecha; el pasillo queda en el centro.',
      },
      {
        a: '¿Es obligatorio el casco para los ciclistas en vías interurbanas?',
        b: 'Sí, siempre y sin excepciones.',
        k: /casco/,
        e: 'Desde 2026 ya no hay excepciones (antes no era obligatorio en rampas prolongadas o con calor extremo).',
      },
      {
        a: '¿Cuál es la edad mínima para circular con un vehículo de movilidad personal (patinete eléctrico)?',
        b: '15 años.',
        k: /patinete|vmp/,
        e: 'Novedad de 2026: además, casco obligatorio y chaleco reflectante de noche.',
      },
    ],
    vf: [
      {
        t: 'Desde 2026, los triángulos de preseñalización sustituyen a la baliza V-16.',
        v: false,
        s: 'v16',
        e: 'Es al revés: la V-16 sustituye a los triángulos.',
      },
      {
        t: 'Con el pavimento mojado, la distancia de seguridad debe ser mayor.',
        v: true,
        e: 'Sobre mojado se frena peor: deje al menos el doble.',
      },
      {
        t: 'Está permitido conducir con auriculares conectados al móvil si no lo sujeta con la mano.',
        v: false,
        e: 'Están prohibidos: le aíslan de los sonidos del tráfico.',
      },
      {
        t: 'En una retención en vía de 2 carriles, cada carril se desplaza hacia su lado dejando libre el centro.',
        v: true,
        s: 'pasillo2',
        e: 'Así los vehículos de emergencia pasan por el centro.',
      },
      {
        t: 'Los patinetes eléctricos pueden circular por el arcén de las vías interurbanas.',
        v: false,
        e: 'Fuera de poblado solo por vías segregadas del tráfico a motor.',
      },
    ],
  },
  'Primeros auxilios': {
    ico: '🩹',
    pares: [
      {
        a: 'Ante un accidente, ¿qué significa la conducta P.A.S.?',
        b: 'Proteger, Avisar y Socorrer.',
        k: /pas|proteger/,
        e: 'Primero evite más accidentes, luego avise y después atienda a los heridos.',
      },
      {
        a: '¿A qué número de teléfono debe llamar para avisar de un accidente?',
        b: 'Al 112.',
        k: /112|telefono/,
        e: 'Es gratuito y funciona en toda la Unión Europea, incluso sin saldo.',
      },
      {
        a: 'Si un motorista herido lleva puesto el casco, ¿se le debe quitar?',
        b: 'No, no se le debe quitar.',
        k: /casco/,
        e: 'Quitarlo puede agravar una posible lesión en el cuello.',
      },
      {
        a: 'Un herido inconsciente que respira, ¿en qué posición debe colocarse?',
        b: 'En posición lateral de seguridad.',
        k: /inconsciente|respira/,
        e: 'De lado se evita que se ahogue con la lengua o con un vómito.',
      },
      {
        a: 'En la reanimación cardiopulmonar de un adulto, ¿qué secuencia se recomienda?',
        b: '30 compresiones torácicas y 2 insuflaciones.',
        k: /rcp|reanimacion|compresion/,
        e: 'Si no respira: 30 compresiones en el centro del pecho y 2 insuflaciones, y repetir.',
      },
    ],
    vf: [
      {
        t: 'En un accidente, lo primero que debe hacer es socorrer a los heridos.',
        v: false,
        e: 'Primero Proteger, luego Avisar y después Socorrer.',
      },
      {
        t: 'Hay que sacar rápidamente a los heridos de los vehículos.',
        v: false,
        e: 'No se les debe mover salvo peligro inminente (fuego…).',
      },
      { t: 'No se debe quitar el casco a un motorista herido.', v: true, e: 'Podría dañarle la columna.' },
      {
        t: 'El teléfono de emergencias es el 112.',
        v: true,
        e: 'Gratuito y válido en toda la Unión Europea.',
      },
    ],
    orden: [
      {
        titulo: 'Ante un accidente, ¿en qué orden debe actuar?',
        items: ['Proteger', 'Avisar', 'Socorrer'],
        k: /accidente|herido|auxilio/,
        e: 'P.A.S.: si no protege primero el lugar, puede producirse otro accidente.',
      },
    ],
  },
  Maniobras: {
    ico: '↩️',
    pares: [
      {
        a: '¿Qué distancia máxima se puede recorrer marcha atrás?',
        b: '15 metros.',
        k: /marcha atras/,
        e: 'Es una maniobra con poca visibilidad: máximo 15 m y sin invadir un cruce de vías.',
      },
      {
        a: '¿Está permitido circular marcha atrás en autopistas y autovías?',
        b: 'No, está prohibido.',
        k: /marcha atras/,
        e: 'Con tráfico rápido sería muy peligroso.',
      },
      {
        a: 'En caso de congestión, ¿pueden las motocicletas circular por el arcén?',
        b: 'Sí, a 30 km/h como máximo y solo si está señalizado.',
        k: /arcen/,
        e: 'Novedad de 2026, solo en tramos señalizados y en situaciones de congestión.',
      },
      {
        a: '¿Dónde está prohibido efectuar un cambio de sentido?',
        b: 'En curvas y cambios de rasante de visibilidad reducida, entre otros lugares.',
        k: /cambio de sentido/,
        e: 'No vería a quien se aproxima, ni él a usted.',
      },
      {
        a: 'En una retención en una vía de 3 carriles, ¿cómo se forma el pasillo de emergencia?',
        b: 'Carril izquierdo hacia la izquierda; central y derecho hacia la derecha.',
        k: /pasillo|retencion/,
        s: 'pasillo3',
        e: 'El hueco queda entre el carril izquierdo y el central.',
      },
    ],
    vf: [
      {
        t: 'Circulando marcha atrás se puede invadir un cruce de vías si no se aproxima nadie.',
        v: false,
        e: 'No se puede invadir un cruce de vías marcha atrás.',
      },
      {
        t: 'En las autopistas está prohibido circular marcha atrás.',
        v: true,
        e: 'También en las autovías.',
      },
      {
        t: 'Desde 2026 las motocicletas pueden circular por el arcén en caso de congestión a 50 km/h.',
        v: false,
        e: 'Máximo 30 km/h y solo si está señalizado.',
      },
      {
        t: 'La distancia máxima que se puede recorrer marcha atrás es de 15 metros.',
        v: true,
        e: 'Y sin invadir un cruce de vías.',
      },
    ],
  },
  Mecánica: {
    ico: '🔧',
    pares: [
      {
        a: '¿Cuál es la profundidad mínima del dibujo de los neumáticos?',
        b: '1,6 milímetros.',
        k: /neumatico|dibujo/,
        e: 'Con menos dibujo el neumático no evacúa el agua y la frenada empeora mucho.',
      },
      {
        a: '¿Cuándo debe comprobarse la presión de los neumáticos?',
        b: 'Con los neumáticos en frío.',
        k: /presion/,
        e: 'En caliente el aire se dilata y la medida sale más alta de lo real.',
      },
      {
        a: 'Si se produce aquaplaning, ¿qué debe hacer?',
        b: 'Soltar el acelerador y sujetar el volante sin frenar bruscamente.',
        k: /aquaplaning|agua/,
        e: 'Las ruedas flotan sobre el agua; un frenazo o un volantazo le haría perder el control.',
      },
      {
        a: 'Se enciende un testigo de color rojo en el cuadro de mandos. ¿Qué indica?',
        b: 'Una avería o peligro grave: debe detenerse en cuanto pueda.',
        k: /testigo|luz roja/,
        e: 'Rojo = avería grave o peligro (frenos, aceite…); amarillo = aviso.',
      },
    ],
    vf: [
      {
        t: 'La profundidad mínima del dibujo de los neumáticos es de 1,6 milímetros.',
        v: true,
        e: 'Por debajo, el neumático no es legal.',
      },
      {
        t: 'La presión de los neumáticos debe comprobarse en caliente, después de un trayecto largo.',
        v: false,
        e: 'Se mide en frío.',
      },
      {
        t: 'En caso de aquaplaning debe frenar a fondo.',
        v: false,
        e: 'Suelte el acelerador poco a poco y sujete el volante.',
      },
    ],
  },
};
/* ---- Preguntas tipo examen DGT: opciones parecidas entre sí y explicación de por qué cada incorrecta no vale ----
   q = pregunta, s = dibujo opcional, c = correcta, m = incorrectas, e = por qué la correcta, n = por qué cada incorrecta (mismo orden que m) */
const DGT = {
  Señales: [
    {
      s: 'ceda',
      q: '¿Qué obligación impone esta señal?',
      c: 'Ceder el paso a los vehículos que circulan por la vía a la que se aproxima, deteniéndose solo si es necesario.',
      m: [
        'Detenerse siempre en la línea de detención antes de continuar.',
        'Ceder el paso únicamente a los vehículos que se aproximen por su derecha.',
      ],
      e: 'El triángulo invertido obliga a ceder el paso, pero si no viene nadie puede seguir sin parar del todo.',
      n: [
        'Detenerse siempre es lo que exige el STOP, no el ceda el paso.',
        'Debe ceder a todos los que circulan por la vía a la que llega, vengan por la derecha o por la izquierda.',
      ],
      k: /ceda/,
    },
    {
      s: 'stop',
      q: 'Llega a esta señal y no se aproxima ningún vehículo. ¿Qué debe hacer?',
      c: 'Detenerse por completo y, después, continuar.',
      m: [
        'Reducir la velocidad y continuar sin detenerse, ya que no viene nadie.',
        'Detenerse solo si la visibilidad de la intersección es reducida.',
      ],
      e: 'Con STOP la detención es obligatoria siempre, venga o no alguien, y después se cede el paso.',
      n: [
        'Aunque no venga nadie, el STOP obliga a detenerse.',
        'La detención es obligatoria en todo caso, con buena o con mala visibilidad.',
      ],
      k: /stop|detencion/,
    },
    {
      s: 'noest',
      q: '¿Qué indica esta señal?',
      c: 'Que está prohibido estacionar, pero se permite la parada.',
      m: [
        'Que están prohibidas la parada y el estacionamiento.',
        'Que está prohibido estacionar solo los días impares.',
      ],
      e: 'Una sola franja roja prohíbe estacionar. Parar un momento sin bajarse sí está permitido.',
      n: [
        'Para prohibir también la parada, la señal lleva aspa (dos franjas).',
        'Las señales de días pares o impares llevan una indicación (I o II); esta no lleva ninguna.',
      ],
      k: /estacion|parada/,
    },
    {
      s: 'noparar',
      q: 'Junto a esta señal, ¿puede detenerse un momento para que se baje un pasajero?',
      c: 'No, porque prohíbe la parada y el estacionamiento.',
      m: ['Sí, porque solo prohíbe el estacionamiento.', 'Sí, si no se baja usted del vehículo.'],
      e: 'El aspa prohíbe las dos cosas: ni estacionar ni parar.',
      n: [
        'La que solo prohíbe estacionar lleva una franja, no aspa.',
        'No bajarse convierte la inmovilización en parada, y la parada también está prohibida.',
      ],
      k: /parada|estacion/,
    },
    {
      s: 'r5',
      q: 'Esta señal le indica que, en el próximo paso estrecho...',
      c: 'debe ceder el paso a los vehículos que circulan en sentido contrario.',
      m: [
        'tiene prioridad respecto a los vehículos que circulan en sentido contrario.',
        'tiene prioridad el vehículo que llegue antes al estrechamiento.',
      ],
      e: 'Señal redonda = obligación para usted. Su flecha es la roja: la roja siempre cede.',
      n: [
        'Esa es la señal cuadrada azul, en la que su flecha es la blanca.',
        'Esa es la regla cuando no hay señal; aquí la señal ya decide quién pasa.',
      ],
      k: /estrechamiento|sentido contrario/,
    },
    {
      s: 'r6',
      q: '¿Qué indica esta señal?',
      c: 'Que en el paso estrecho tiene prioridad respecto a los vehículos que vienen en sentido contrario.',
      m: [
        'Que debe ceder el paso a los vehículos que vienen en sentido contrario.',
        'Que la calzada es de doble sentido y está prohibido adelantar.',
      ],
      e: 'Cuadrada azul = le informa de una ventaja: su flecha blanca es la que pasa; la roja cede.',
      n: [
        'Esa es la señal redonda con borde rojo.',
        'Las flechas indican quién pasa primero en el estrechamiento, no prohíben adelantar.',
      ],
      k: /estrechamiento|sentido contrario/,
    },
    {
      s: 'vacons',
      q: '¿Qué indica esta señal?',
      c: 'Una velocidad aconsejada que conviene no superar, aunque no es obligatoria.',
      m: ['La velocidad mínima a la que debe circular.', 'La velocidad máxima permitida en ese tramo.'],
      e: 'Cuadrada azul = indicación. Recomienda una velocidad; no obliga.',
      n: [
        'La velocidad mínima se indica con una señal redonda azul.',
        'La velocidad máxima se indica con una señal redonda con borde rojo.',
      ],
      k: /aconsejad/,
    },
    {
      s: 'vmin60',
      q: 'Esta señal le obliga a...',
      c: 'circular, como mínimo, a 60 km/h si las circunstancias lo permiten.',
      m: ['no superar los 60 km/h.', 'circular a 60 km/h aunque haya niebla densa o mucho tráfico.'],
      e: 'Redonda azul = obligación: debe ir al menos a esa velocidad, salvo que las circunstancias lo impidan.',
      n: [
        'No superar una velocidad es lo que indica la señal redonda con borde rojo.',
        'La velocidad mínima no obliga si la niebla, el tráfico u otras circunstancias no lo permiten.',
      ],
      k: /velocidad minima/,
    },
    {
      s: 'bal2',
      q: '¿Qué indica esta baliza?',
      c: 'La proximidad de un paso a nivel, puente móvil o muelle, a unos 150 metros.',
      m: [
        'La proximidad de un paso a nivel, puente móvil o muelle, a unos 100 metros.',
        'La proximidad de un paso a nivel, puente móvil o muelle, a unos 200 metros.',
      ],
      e: 'Cuente las franjas: 3 = 200 m, 2 = 150 m, 1 = 100 m.',
      n: ['100 m corresponde a la baliza de 1 franja.', '200 m corresponde a la baliza de 3 franjas.'],
      k: /franja|baliza|paso a nivel/,
    },
    {
      s: 'bal1',
      q: '¿A qué distancia aproximada se encuentra el paso a nivel cuando ve esta baliza?',
      c: 'A unos 100 metros.',
      m: ['A unos 50 metros.', 'A unos 150 metros.'],
      e: 'La de 1 franja es la última de las tres: está a unos 100 m.',
      n: [
        'No hay baliza de 50 m: la última, de 1 franja, está a 100 m.',
        '150 m corresponde a la baliza de 2 franjas.',
      ],
      k: /franja|baliza|paso a nivel/,
    },
    {
      s: 'bal3',
      q: 'Ve esta baliza junto a la calzada. ¿Qué le indica?',
      c: 'Que a unos 200 metros hay un paso a nivel, puente móvil o muelle.',
      m: [
        'Que a unos 300 metros hay un paso a nivel, puente móvil o muelle.',
        'Que a unos 200 metros hay una intersección peligrosa.',
      ],
      e: '3 franjas = 200 m, y estas balizas solo se usan para pasos a nivel, puentes móviles o muelles.',
      n: [
        'No hay baliza de 300 m: la primera, de 3 franjas, está a 200 m.',
        'Estas balizas no avisan de intersecciones, sino de pasos a nivel, puentes móviles o muelles.',
      ],
      k: /franja|baliza|paso a nivel/,
    },
    {
      s: 'inter',
      q: '¿Qué indica esta señal?',
      c: 'Peligro por la proximidad de una intersección en la que usted tiene prioridad.',
      m: [
        'Peligro por la proximidad de una intersección en la que debe ceder el paso.',
        'Peligro por la proximidad de una intersección con prioridad de los que vienen por la derecha.',
      ],
      e: 'La línea gruesa es su vía: tiene prioridad sobre la que cruza (línea fina).',
      n: [
        'Para ceder el paso habría una señal de ceda el paso o STOP; aquí su vía es la gruesa.',
        'Aquí no rige la regla de la derecha: la señal le da la prioridad a usted.',
      ],
      k: /interseccion/,
    },
    {
      s: 'peat',
      q: '¿Qué indica esta señal?',
      c: 'Peligro por la proximidad de un paso para peatones.',
      m: ['La situación exacta de un paso para peatones.', 'Que la vía está reservada a peatones.'],
      e: 'Triángulo = peligro: avisa de que el paso está más adelante.',
      n: [
        'La situación exacta del paso la indica la señal cuadrada azul.',
        'Las calles peatonales tienen otra señal; esta solo avisa de un paso.',
      ],
      k: /peaton/,
    },
    {
      s: 'finprohib',
      q: 'Al pasar junto a esta señal...',
      c: 'terminan las prohibiciones señalizadas anteriormente.',
      m: [
        'termina la calzada con prioridad.',
        'deja de aplicarse el límite genérico de velocidad de la vía.',
      ],
      e: 'El disco blanco con franjas negras deja sin efecto las prohibiciones que se habían señalizado antes.',
      n: [
        'El fin de prioridad es el rombo amarillo con franjas negras.',
        'Solo anula prohibiciones señalizadas; los límites genéricos de la vía siguen vigentes.',
      ],
      k: /fin de/,
    },
    {
      s: 'dirprohib',
      q: '¿Qué indica esta señal?',
      c: 'Entrada prohibida a toda clase de vehículos.',
      m: ['Circulación prohibida en ambos sentidos.', 'Entrada prohibida solo a vehículos de motor.'],
      e: 'El disco rojo con franja blanca prohíbe entrar en esa vía por ese lado.',
      n: [
        'La circulación prohibida en ambos sentidos es el disco blanco con borde rojo.',
        'No distingue tipos de vehículo: afecta a todos.',
      ],
      k: /entrada prohibida|direccion prohibida/,
    },
    {
      s: 'prio',
      q: '¿Qué indica esta señal?',
      c: 'Que circula por una calzada con prioridad en las intersecciones.',
      m: [
        'Que debe ceder el paso en la próxima intersección.',
        'Que se aproxima a una intersección peligrosa.',
      ],
      e: 'El rombo amarillo le da prioridad mientras no vea la señal de fin.',
      n: ['Ceder el paso es el triángulo invertido.', 'Las advertencias de peligro son triangulares.'],
      k: /prioridad/,
    },
  ],
  Velocidad: [
    {
      q: 'Por una vía urbana con un único carril por sentido de circulación, ¿a qué velocidad máxima puede circular un turismo?',
      c: '30 km/h.',
      m: ['50 km/h.', '20 km/h.'],
      e: 'En poblado: 1 carril por sentido = 30; 2 o más = 50; plataforma única = 20.',
      n: [
        '50 km/h es para vías urbanas con dos o más carriles por sentido.',
        '20 km/h es para las vías de plataforma única.',
      ],
      k: /urbana|poblado|carril/,
    },
    {
      q: 'Por una vía urbana con dos carriles por sentido de circulación, ¿a qué velocidad máxima puede circular un turismo?',
      c: '50 km/h.',
      m: ['30 km/h.', '60 km/h.'],
      e: 'Con dos o más carriles por sentido el límite genérico en poblado es 50 km/h.',
      n: [
        '30 km/h es para vías con un único carril por sentido.',
        '60 km/h no es ningún límite genérico en vías urbanas.',
      ],
      k: /urbana|poblado|carril/,
    },
    {
      q: 'Circula con un turismo por una carretera convencional con arcén de 1,5 metros. ¿Cuál es su velocidad máxima?',
      c: '90 km/h.',
      m: ['100 km/h.', '80 km/h.'],
      e: 'Desde 2019 el máximo en carreteras convencionales es 90 km/h, tenga o no arcén.',
      n: [
        'Los 100 km/h con arcén de 1,5 m desaparecieron en 2019.',
        '80 km/h no es el límite de los turismos en carretera convencional.',
      ],
      k: /convencional|arcen/,
    },
    {
      q: 'Un turismo circula por una carretera convencional. ¿Puede superar en 20 km/h la velocidad máxima para adelantar?',
      c: 'No, en ningún caso.',
      m: [
        'Sí, si el vehículo adelantado circula por debajo de la velocidad máxima.',
        'Sí, siempre que el adelantamiento se haga en el menor tiempo posible.',
      ],
      e: 'Esa posibilidad se eliminó en 2019: nunca se puede pasar del límite.',
      n: [
        'Aunque el otro vaya despacio, no se puede superar el límite.',
        'Hay que adelantar rápido, pero sin superar la velocidad máxima.',
      ],
      k: /adelant/,
    },
    {
      q: '¿A qué velocidad mínima puede circular un turismo por una autovía, salvo causa justificada?',
      c: 'A 60 km/h.',
      m: ['A 80 km/h.', 'En autovía no existe velocidad mínima.'],
      e: 'No se puede circular por debajo de la mitad del límite genérico: la mitad de 120 son 60.',
      n: [
        'La mínima es la mitad del límite genérico, es decir, 60.',
        'Sí existe: la mitad del límite genérico de la vía.',
      ],
      k: /minima|lento/,
    },
    {
      q: 'Circulando por una autovía limitada a 120 km/h, ¿a partir de qué velocidad cometería un delito?',
      c: 'A más de 200 km/h.',
      m: ['A más de 180 km/h.', 'A más de 170 km/h.'],
      e: 'Fuera de poblado es delito superar el límite en más de 80 km/h: 120 + 80 = 200.',
      n: [
        '180 sería superar el límite en 60, que es el umbral en poblado, no en autovía.',
        '170 sería superar el límite en 50: es infracción grave, pero no delito.',
      ],
      k: /delito|penal/,
    },
    {
      q: 'En una vía urbana limitada a 50 km/h, ¿a partir de qué velocidad cometería un delito?',
      c: 'A más de 110 km/h.',
      m: ['A más de 100 km/h.', 'A más de 130 km/h.'],
      e: 'En poblado es delito superar el límite en más de 60 km/h: 50 + 60 = 110.',
      n: [
        '100 sería superar el límite en 50: es infracción, pero no delito.',
        '130 sería superar el límite en 80, que es el umbral fuera de poblado.',
      ],
      k: /delito|penal/,
    },
    {
      q: 'Va a adelantar a un ciclista que circula por una vía interurbana. ¿Qué debe hacer con su velocidad?',
      c: 'Reducirla al menos 20 km/h por debajo del límite de la vía.',
      m: [
        'Mantenerla, ya que basta con dejar 1,5 metros de separación.',
        'Reducirla al menos 10 km/h por debajo del límite de la vía.',
      ],
      e: 'Desde 2026 hay que dejar 1,5 m de separación y, además, reducir al menos 20 km/h.',
      n: [
        'La separación de 1,5 m no basta: también hay que reducir la velocidad.',
        'La reducción mínima es de 20 km/h, no de 10.',
      ],
      k: /ciclista/,
    },
    {
      q: 'La velocidad máxima señalizada en una vía, ¿obliga a circular a esa velocidad?',
      c: 'No; es un máximo y debe adecuar la velocidad a las circunstancias.',
      m: ['Sí, siempre que la vía esté despejada.', 'Sí, salvo en caso de lluvia o niebla.'],
      e: 'Es un límite, no una obligación: hay que adaptarse al tráfico, la vía, el tiempo y el vehículo.',
      n: [
        'Aunque la vía esté despejada, no es obligatorio ir al máximo.',
        'Ni con buen tiempo es obligatorio circular a la velocidad máxima.',
      ],
      k: /velocidad maxima|adecuar/,
    },
  ],
  Prioridad: [
    {
      s: 'cruce',
      q: 'En esta intersección sin señalizar, ¿quién tiene prioridad?',
      c: 'El turismo rojo, porque se aproxima por su derecha.',
      m: ['Usted, porque continúa en línea recta.', 'El turismo gris, porque se aproxima por su izquierda.'],
      e: 'Sin señales ni semáforos, tiene prioridad quien se aproxima por la derecha.',
      n: [
        'Seguir recto no da prioridad: manda la regla de la derecha.',
        'Al que viene por la izquierda no hay que cederle; es él quien le cede a usted.',
      ],
      k: /sin senal|derecha|interseccion/,
    },
    {
      s: 'glorieta',
      q: 'Va a entrar en una glorieta. ¿Quién tiene prioridad?',
      c: 'Los vehículos que ya circulan por la glorieta.',
      m: [
        'Usted, si se aproxima por la derecha de los que circulan por ella.',
        'El vehículo de mayor tamaño.',
      ],
      e: 'En las glorietas no se aplica la regla de la derecha: tiene prioridad quien ya está dentro.',
      n: [
        'En la glorieta no vale la regla de la derecha para entrar.',
        'El tamaño del vehículo no da prioridad.',
      ],
      k: /glorieta|rotonda/,
    },
    {
      q: 'Un agente le indica que avance mientras el semáforo está en rojo. ¿Qué debe hacer?',
      c: 'Avanzar, porque las indicaciones del agente prevalecen sobre las del semáforo.',
      m: [
        'Esperar a que el semáforo se ponga en verde.',
        'Avanzar solo si no se aproxima ningún vehículo por su derecha.',
      ],
      e: 'Las órdenes de los agentes están por encima de cualquier señal o semáforo.',
      n: [
        'El agente manda sobre el semáforo; esperar sería desobedecerle.',
        'El agente ya regula el cruce: debe obedecerle sin aplicar la regla de la derecha.',
      ],
      k: /agente|semaforo/,
    },
    {
      q: 'Una señal vertical y una marca vial dan indicaciones contradictorias. ¿Cuál debe obedecer?',
      c: 'La señal vertical.',
      m: ['La marca vial, porque está más cerca del conductor.', 'La que sea más restrictiva.'],
      e: 'Orden: agentes > señalización circunstancial > semáforos > señales verticales > marcas viales.',
      n: [
        'Las marcas viales son las últimas en el orden de prioridad.',
        'La más restrictiva solo se elige entre señales del mismo tipo; entre una vertical y una marca vial manda la vertical.',
      ],
      k: /marca vial|prevalec|contradic/,
    },
    {
      q: 'En un estrechamiento sin señalizar, dos vehículos se aproximan en sentidos contrarios. ¿Quién debe pasar primero?',
      c: 'El que haya entrado primero en el estrechamiento.',
      m: ['El que circule por su derecha.', 'Siempre el vehículo de mayor tamaño.'],
      e: 'Si no hay señal, pasa el que entró antes en el tramo estrecho.',
      n: [
        'La regla de la derecha es para intersecciones, no para estrechamientos.',
        'El tipo de vehículo solo se tiene en cuenta si hay duda sobre quién entró primero.',
      ],
      k: /estrechamiento/,
    },
    {
      q: 'En un tramo estrecho de gran pendiente sin señalizar, ¿quién tiene prioridad, como norma general?',
      c: 'El que circula en sentido ascendente.',
      m: ['El que circula en sentido descendente.', 'El que tenga un apartadero más cerca.'],
      e: 'Arrancar cuesta arriba es más difícil, por eso pasa el que sube.',
      n: [
        'El que baja es quien debe ceder, salvo que el que sube tenga un apartadero más cerca.',
        'Tener un apartadero cerca no da prioridad: al contrario, quien lo tiene más cerca es quien debe apartarse.',
      ],
      k: /pendiente/,
    },
    {
      q: 'Se incorpora a una autovía desde el carril de aceleración. ¿Quién tiene prioridad?',
      c: 'Los vehículos que circulan por la autovía.',
      m: ['Usted, si alcanza la misma velocidad que ellos.', 'Usted, porque se aproxima por la derecha.'],
      e: 'Quien se incorpora debe ceder el paso; el carril de aceleración sirve para coger velocidad y buscar hueco.',
      n: [
        'Ir a la misma velocidad no le da prioridad: sigue teniendo que ceder.',
        'La regla de la derecha no se aplica en las incorporaciones.',
      ],
      k: /incorpor|aceleracion/,
    },
    {
      q: 'Gira a la derecha para entrar en otra vía y unos peatones la están cruzando, aunque no hay paso para peatones. ¿Qué debe hacer?',
      c: 'Cederles el paso.',
      m: [
        'Continuar, ya que no hay paso para peatones.',
        'Cederles el paso solo si son menores o personas mayores.',
      ],
      e: 'Al girar, debe ceder el paso a los peatones que cruzan la calzada a la que se incorpora, haya o no paso señalizado.',
      n: [
        'Aunque no haya paso para peatones, al girar tienen prioridad.',
        'La obligación es con todos los peatones, sin importar la edad.',
      ],
      k: /peaton|girar/,
    },
    {
      q: 'Un vehículo de policía en servicio de urgencia se aproxima con las señales luminosas y acústicas encendidas. ¿Qué debe hacer?',
      c: 'Facilitarle el paso, apartándose con precaución y deteniéndose si es necesario.',
      m: [
        'Acelerar para no entorpecer su marcha.',
        'Detenerse inmediatamente en el carril por el que circula.',
      ],
      e: 'Tiene prioridad: apártese de forma segura para dejarle pasar.',
      n: [
        'Acelerar es peligroso y no le deja paso.',
        'Detenerse en mitad del carril puede impedirle pasar: primero apártese.',
      ],
      k: /urgencia|emergencia|policia|ambulancia/,
    },
    {
      q: 'Va a girar a la derecha y un ciclista sigue recto por el carril bici que cruza. ¿Quién tiene prioridad?',
      c: 'El ciclista.',
      m: [
        'Usted, porque ya ha señalizado el giro.',
        'Usted, porque los turismos tienen preferencia sobre las bicicletas.',
      ],
      e: 'Al girar debe ceder el paso a los ciclistas que siguen recto por su carril o arcén.',
      n: [
        'Señalizar el giro no da prioridad.',
        'No existe esa preferencia: al girar, el ciclista que sigue recto pasa primero.',
      ],
      k: /ciclista|carril bici/,
    },
  ],
  Adelantamientos: [
    {
      q: 'Como norma general, ¿por qué lado se debe adelantar?',
      c: 'Por la izquierda.',
      m: ['Por el lado donde haya más espacio.', 'Por la derecha, en vías de dos carriles por sentido.'],
      e: 'Se circula por la derecha, así que se adelanta por la izquierda salvo excepciones concretas.',
      n: [
        'No se elige el lado: la norma general es por la izquierda.',
        'En vía interurbana se adelanta por la izquierda aunque haya dos carriles por sentido.',
      ],
      k: /adelant/,
    },
    {
      q: '¿En qué caso está permitido adelantar por la derecha?',
      c: 'Cuando el conductor de delante ha indicado que va a girar a la izquierda y se ha desplazado hacia ese lado.',
      m: [
        'Cuando el vehículo de delante circula a velocidad muy reducida.',
        'Cuando el carril izquierdo está ocupado y el derecho tiene espacio.',
      ],
      e: 'Si el de delante se ha desplazado a la izquierda para girar, puede pasar por su derecha.',
      n: [
        'Que vaya despacio no permite adelantarle por la derecha.',
        'Que haya espacio a la derecha no basta para adelantar por ese lado.',
      ],
      k: /derecha/,
    },
    {
      q: 'Va a adelantar a un ciclista en una carretera de un carril por sentido. ¿Qué separación lateral debe dejar?',
      c: 'Al menos 1,5 metros.',
      m: ['Al menos 1 metro.', 'La que considere suficiente según su velocidad.'],
      e: 'La separación mínima con ciclistas es de 1,5 m, para que el aire no les desequilibre.',
      n: [
        '1 metro es insuficiente: la norma exige 1,5 m.',
        'No depende de su criterio: el mínimo legal es 1,5 m.',
      ],
      k: /ciclista|separacion/,
    },
    {
      q: 'Quiere adelantar a un ciclista en una vía con más de un carril por sentido. ¿Qué debe hacer?',
      c: 'Cambiar completamente de carril.',
      m: [
        'Dejar 1,5 metros sin necesidad de cambiar de carril.',
        'Avisarle con el claxon y adelantarle sin cambiar de carril.',
      ],
      e: 'Desde 2026, si hay más de un carril por sentido, hay que ocupar por completo el carril de al lado.',
      n: [
        'Con más de un carril por sentido no basta con 1,5 m: hay que cambiar de carril.',
        'El claxon no sustituye la obligación de cambiar de carril.',
      ],
      k: /ciclista/,
    },
    {
      q: 'Está siendo adelantado. ¿Qué debe hacer?',
      c: 'Ceñirse al borde derecho y no aumentar la velocidad.',
      m: [
        'Reducir bruscamente la velocidad para facilitar la maniobra.',
        'Mantener su posición en el centro del carril.',
      ],
      e: 'Debe facilitar el adelantamiento: apartarse a la derecha y no acelerar.',
      n: [
        'Frenar bruscamente puede provocar un alcance.',
        'Debe ceñirse a la derecha para dejar más espacio.',
      ],
      k: /adelantado/,
    },
    {
      q: '¿Está permitido adelantar en un paso para peatones señalizado?',
      c: 'No, está prohibido.',
      m: ['Sí, si no hay peatones cruzando.', 'Sí, si circula a menos de 30 km/h.'],
      e: 'El vehículo adelantado podría estar tapando a un peatón que cruza.',
      n: ['Aunque no vea peatones, puede haber alguno oculto.', 'La velocidad no cambia la prohibición.'],
      k: /peaton/,
    },
    {
      q: 'Antes de iniciar un adelantamiento, ¿qué debe comprobar?',
      c: 'Que tiene espacio y visibilidad suficientes y que nadie ha empezado a adelantarle a usted.',
      m: [
        'Solo que no se aproxima ningún vehículo en sentido contrario.',
        'Que el vehículo de delante circula a menos de 60 km/h.',
      ],
      e: 'Hay que mirar delante, detrás y el espacio para volver al carril.',
      n: [
        'No basta con mirar hacia delante: también hay que comprobar los que vienen por detrás.',
        'La velocidad del otro no es el requisito; lo son el espacio y la visibilidad.',
      ],
      k: /adelant/,
    },
    {
      q: 'Un vehículo está detenido en el arcén por una avería. ¿Qué debe hacer al rebasarlo?',
      c: 'Dejar al menos 1,5 metros de separación y reducir la velocidad al menos 20 km/h.',
      m: [
        'Dejar al menos 1 metro, sin necesidad de reducir la velocidad.',
        'Hacer señales acústicas para avisar de su presencia.',
      ],
      e: 'Novedad de 2026, para proteger a quien está junto al vehículo o trabajando en la vía.',
      n: [
        'La separación mínima es de 1,5 m y además hay que reducir 20 km/h.',
        'El claxon no protege a nadie: hay que separarse y reducir la velocidad.',
      ],
      k: /averia|accidente|detenido/,
    },
  ],
  'Alcohol y drogas': [
    {
      q: 'Con carácter general, ¿cuál es la tasa máxima de alcohol en aire espirado permitida?',
      c: '0,25 miligramos por litro.',
      m: ['0,50 miligramos por litro.', '0,15 miligramos por litro.'],
      e: 'En aire espirado: 0,25 general; 0,15 noveles y profesionales.',
      n: [
        '0,5 es la tasa general en sangre (gramos por litro), no en aire.',
        '0,15 es la tasa para noveles y profesionales.',
      ],
      k: /aire|tasa/,
    },
    {
      q: 'Es usted conductor novel. ¿Qué tasa máxima de alcohol en sangre puede tener?',
      c: '0,3 gramos por litro.',
      m: ['0,5 gramos por litro.', '0,15 gramos por litro.'],
      e: 'En sangre la tasa es el doble que en aire: 0,15 × 2 = 0,3.',
      n: [
        '0,5 g/l es la tasa general, no la de noveles.',
        '0,15 es la tasa de noveles en aire espirado (mg/l), no en sangre.',
      ],
      k: /novel|sangre/,
    },
    {
      q: '¿Durante cuánto tiempo se le aplica la tasa de alcohol reducida por ser conductor novel?',
      c: 'Durante los dos años siguientes a obtener el permiso.',
      m: ['Durante el primer año.', 'Durante los tres años siguientes a obtener el permiso.'],
      e: 'La tasa reducida dura 2 años; la L, solo el primero.',
      n: ['El primer año es el periodo de la señal L, no el de la tasa reducida.', 'Son dos años, no tres.'],
      k: /novel/,
    },
    {
      q: '¿A partir de qué tasa de alcohol en aire espirado se comete un delito?',
      c: 'Más de 0,60 miligramos por litro.',
      m: ['Más de 0,50 miligramos por litro.', 'Más de 0,25 miligramos por litro.'],
      e: 'Por encima de 0,60 mg/l en aire (1,2 g/l en sangre) es delito contra la seguridad vial.',
      n: [
        'Superar 0,50 es infracción muy grave, pero todavía no delito.',
        'Superar 0,25 es infracción administrativa, no delito.',
      ],
      k: /delito/,
    },
    {
      q: '¿Qué hace que disminuya la tasa de alcohol en el organismo?',
      c: 'Solo el paso del tiempo.',
      m: ['Beber mucha agua o café.', 'Comer en abundancia después de beber.'],
      e: 'El hígado elimina el alcohol a su ritmo; nada lo acelera.',
      n: [
        'El agua o el café no eliminan el alcohol; como mucho, despejan un poco.',
        'Comer antes de beber retrasa la absorción, pero después no elimina el alcohol.',
      ],
      k: /alcohol/,
    },
    {
      q: '¿Qué cantidad de drogas en el organismo está permitida para conducir?',
      c: 'Ninguna.',
      m: ['La que no produzca síntomas visibles.', 'La que fije la autoridad sanitaria para cada sustancia.'],
      e: 'Conducir con presencia de drogas en el organismo está prohibido, sin tasa mínima.',
      n: [
        'No importa que no haya síntomas: basta con la presencia de la droga.',
        'No hay cantidad permitida para ninguna sustancia.',
      ],
      k: /droga/,
    },
    {
      q: 'Un agente le pide someterse a la prueba de alcoholemia y usted se encuentra bien. ¿Puede negarse?',
      c: 'No; negarse es un delito.',
      m: ['Sí, si no ha cometido ninguna infracción.', 'Sí, pagando la multa correspondiente.'],
      e: 'Todos los conductores están obligados a someterse a las pruebas; negarse es delito.',
      n: [
        'No hace falta haber cometido una infracción para que le hagan la prueba.',
        'Negarse no se arregla con una multa: es un delito.',
      ],
      k: /prueba|alcoholemia|negar/,
    },
    {
      q: '¿Cómo afecta el alcohol a la conducción?',
      c: 'Aumenta el tiempo de reacción y produce una falsa sensación de seguridad.',
      m: ['Solo afecta si se supera la tasa permitida.', 'En pequeñas cantidades mejora los reflejos.'],
      e: 'Desde la primera copa se reacciona peor y se arriesga más.',
      n: [
        'Afecta desde pequeñas cantidades, aunque no se supere la tasa.',
        'El alcohol nunca mejora los reflejos.',
      ],
      k: /efecto|reaccion/,
    },
  ],
  Alumbrado: [
    {
      q: 'Circula por un túnel bien iluminado. ¿Qué alumbrado debe llevar?',
      c: 'Como mínimo, la luz de cruce.',
      m: ['Ninguno, si la iluminación del túnel es suficiente.', 'Solo la luz de posición.'],
      e: 'En túneles es obligatoria, como mínimo, la luz de cruce, aunque estén iluminados.',
      n: [
        'Aunque el túnel esté iluminado, es obligatorio llevar luces.',
        'La luz de posición no basta: como mínimo, la de cruce.',
      ],
      k: /tunel/,
    },
    {
      q: '¿Cuándo debe utilizar la luz antiniebla trasera?',
      c: 'Con niebla espesa o con lluvia o nieve muy intensas.',
      m: ['Siempre que llueva, aunque sea débilmente.', 'De noche, en vías sin iluminar.'],
      e: 'Es muy potente y deslumbra; solo cuando la visibilidad es muy mala.',
      n: ['Con lluvia débil deslumbraría al de detrás.', 'De noche sin niebla no está permitida.'],
      k: /antiniebla|niebla/,
    },
    {
      q: 'Circula de noche con luz de carretera y se aproxima un vehículo de frente. ¿Qué debe hacer?',
      c: 'Cambiar a la luz de cruce para no deslumbrarle.',
      m: [
        'Hacerle ráfagas para avisarle de su presencia.',
        'Mantener la luz de carretera si la vía es recta.',
      ],
      e: 'La luz de carretera deslumbra al que viene de frente.',
      n: ['Las ráfagas le deslumbrarían aún más.', 'En recta también le deslumbraría.'],
      k: /deslumbr|carretera/,
    },
    {
      q: 'Le deslumbra un vehículo que circula en sentido contrario. ¿Qué debe hacer?',
      c: 'Reducir la velocidad y dirigir la vista hacia el borde derecho de la calzada.',
      m: [
        'Responder con la luz de carretera para que la cambie.',
        'Mantener la velocidad y mirar fijamente sus luces.',
      ],
      e: 'Mirando al borde derecho no pierde la referencia de la vía y se recupera antes.',
      n: ['Responder deslumbrando aumenta el peligro para los dos.', 'Mirar sus luces le deslumbra más.'],
      k: /deslumbr/,
    },
    {
      q: '¿Cuándo deben llevar encendida la luz de cruce las motocicletas?',
      c: 'Siempre, de día y de noche.',
      m: ['Solo de noche y en túneles.', 'Solo en vías interurbanas.'],
      e: 'Las motocicletas se ven peor, por eso llevan siempre la luz de cruce.',
      n: ['También de día es obligatoria.', 'También en vías urbanas.'],
      k: /moto/,
    },
    {
      q: '¿Cuándo puede utilizar la luz antiniebla delantera?',
      c: 'Con niebla, lluvia, nieve, humo o polvo, y en vías estrechas con muchas curvas.',
      m: ['Solo con niebla espesa.', 'Siempre que circule de noche.'],
      e: 'La delantera alumbra el borde de la vía, por eso se permite en más casos que la trasera.',
      n: [
        'Esa es la condición de la trasera, no de la delantera.',
        'De noche sin esas condiciones no está permitida.',
      ],
      k: /antiniebla/,
    },
    {
      s: 'v16',
      q: 'Su vehículo queda inmovilizado en la calzada de una autovía. ¿Cómo debe señalizarlo?',
      c: 'Con la señal de emergencia y la baliza V-16 conectada.',
      m: ['Con los triángulos, a 50 metros por delante y por detrás.', 'Solo con la señal de emergencia.'],
      e: 'Desde 2026 la baliza V-16 conectada sustituye a los triángulos.',
      n: [
        'Los triángulos ya no son el dispositivo obligatorio: lo es la V-16.',
        'Además de la señal de emergencia, debe usar la V-16.',
      ],
      k: /v ?16|averia|inmoviliz|triangulo/,
    },
  ],
  Estacionamiento: [
    {
      s: 'amadisc',
      q: '¿Qué indica esta línea amarilla junto al bordillo?',
      c: 'Que está prohibido estacionar, pero se permite la parada.',
      m: [
        'Que están prohibidas la parada y el estacionamiento.',
        'Que el estacionamiento está limitado en el tiempo.',
      ],
      e: 'Discontinua = puede parar un momento, pero no estacionar.',
      n: [
        'Prohibir las dos cosas es lo que indica la línea continua.',
        'El estacionamiento limitado se indica con otras marcas y señales.',
      ],
      k: /amarilla|bordillo/,
    },
    {
      s: 'amacont',
      q: '¿Qué indica esta línea amarilla continua junto al bordillo?',
      c: 'Que están prohibidas la parada y el estacionamiento.',
      m: ['Que solo está prohibido estacionar.', 'Que es una zona de carga y descarga.'],
      e: 'Continua = ni parar ni estacionar.',
      n: [
        'Solo prohibir estacionar es lo que indica la línea discontinua.',
        'La carga y descarga se indica con su propia señal.',
      ],
      k: /amarilla|bordillo/,
    },
    {
      q: 'Inmoviliza su vehículo durante un minuto para que se baje un pasajero, sin bajarse usted. ¿Qué está realizando?',
      c: 'Una parada.',
      m: ['Un estacionamiento.', 'Una detención.'],
      e: 'Parada = no más de 2 minutos y el conductor no abandona el vehículo.',
      n: [
        'Sería estacionamiento si durara más de 2 minutos o usted se bajara.',
        'La detención es por necesidades de la circulación (semáforo, atasco), no voluntaria.',
      ],
      k: /parada/,
    },
    {
      q: 'Se detiene ante un semáforo en rojo. ¿Cómo se llama esa inmovilización?',
      c: 'Detención.',
      m: ['Parada.', 'Estacionamiento.'],
      e: 'Detención = inmovilización por necesidades de la circulación o para cumplir una norma.',
      n: [
        'La parada es voluntaria; aquí le obliga el semáforo.',
        'Estacionar es dejar el vehículo más de 2 minutos o abandonarlo.',
      ],
      k: /detencion|parada/,
    },
    {
      q: 'Inmoviliza su vehículo un minuto y se baja para sacar dinero de un cajero. ¿Qué está realizando?',
      c: 'Un estacionamiento, porque abandona el vehículo.',
      m: ['Una parada, porque dura menos de dos minutos.', 'Una detención.'],
      e: 'Basta con abandonar el vehículo para que sea estacionamiento, aunque sea un minuto.',
      n: [
        'Aunque dure poco, al bajarse ya no es parada.',
        'La detención es por necesidades de la circulación, no voluntaria.',
      ],
      k: /estacion|parada/,
    },
    {
      q: '¿Está permitido estacionar en doble fila?',
      c: 'No, está prohibido.',
      m: ['Sí, si se deja encendida la señal de emergencia.', 'Sí, durante un máximo de dos minutos.'],
      e: 'Estacionar en doble fila está prohibido: bloquea a otros y estrecha la calzada.',
      n: [
        'La señal de emergencia no hace legal estacionar en doble fila.',
        'No hay un tiempo permitido para estacionar en doble fila.',
      ],
      k: /doble fila/,
    },
    {
      s: 'noest',
      q: 'Junto a esta señal, ¿puede detenerse un minuto para dejar a un pasajero, sin bajarse?',
      c: 'Sí, porque solo prohíbe el estacionamiento.',
      m: ['No, porque prohíbe la parada y el estacionamiento.', 'Solo si enciende la señal de emergencia.'],
      e: 'Una sola franja prohíbe estacionar; la parada está permitida.',
      n: [
        'Prohibir también la parada es lo que hace la señal con aspa.',
        'La señal de emergencia no es necesaria para parar ahí.',
      ],
      k: /estacionamiento prohibido|parada/,
    },
  ],
  Documentación: [
    {
      q: 'Al obtener por primera vez el permiso de conducción, ¿con cuántos puntos se comienza?',
      c: 'Con 8 puntos.',
      m: ['Con 12 puntos.', 'Con 15 puntos.'],
      e: 'Se empieza con 8; tras 2 años sin perder puntos, se pasa a 12.',
      n: ['12 se alcanzan tras 2 años sin perder puntos.', '15 es el máximo, que se consigue después.'],
      k: /punto/,
    },
    {
      q: 'Un conductor novel no comete infracciones durante sus dos primeros años. ¿Cuántos puntos tendrá?',
      c: '12 puntos.',
      m: ['10 puntos.', '15 puntos.'],
      e: 'Pasa de 8 a 12 puntos al cumplir 2 años sin perder ninguno.',
      n: [
        'No se pasa a 10: se salta directamente a 12.',
        '15 es el máximo, que se alcanza con más años sin infracciones.',
      ],
      k: /punto/,
    },
    {
      q: '¿Durante cuánto tiempo debe llevar la señal de conductor novel (L)?',
      c: 'Durante el primer año.',
      m: ['Durante los dos primeros años.', 'Hasta que tenga 12 puntos.'],
      e: 'La L se lleva el primer año; la tasa de alcohol reducida dura dos.',
      n: ['Dos años es lo que dura la tasa de alcohol reducida, no la L.', 'La L no depende de los puntos.'],
      k: /\bl\b|novel/,
    },
    {
      q: 'Un turismo de uso particular, ¿cuándo debe pasar la primera ITV?',
      c: 'A los 4 años.',
      m: ['A los 2 años.', 'A los 5 años.'],
      e: 'Primera ITV a los 4 años; después, cada 2 hasta los 10; luego, cada año.',
      n: ['A los 2 años no toca todavía.', 'A los 5 años ya sería tarde.'],
      k: /itv/,
    },
    {
      q: 'Su turismo particular tiene 7 años. ¿Con qué frecuencia debe pasar la ITV?',
      c: 'Cada 2 años.',
      m: ['Cada año.', 'Cada 4 años.'],
      e: 'Entre los 4 y los 10 años, la ITV se pasa cada 2 años.',
      n: ['Cada año es a partir de los 10 años.', 'No hay periodos de 4 años, salvo hasta la primera.'],
      k: /itv/,
    },
    {
      q: 'Su turismo particular tiene 12 años. ¿Con qué frecuencia debe pasar la ITV?',
      c: 'Cada año.',
      m: ['Cada 2 años.', 'Cada 6 meses.'],
      e: 'A partir de los 10 años, la ITV de un turismo particular es anual.',
      n: ['Cada 2 años es entre los 4 y los 10.', 'Cada 6 meses no se aplica a turismos particulares.'],
      k: /itv/,
    },
  ],
  'Seguridad vial': [
    {
      q: '¿Qué sanción supone conducir sujetando el teléfono móvil con la mano?',
      c: '200 euros y la pérdida de 6 puntos.',
      m: ['200 euros y la pérdida de 3 puntos.', '100 euros, sin pérdida de puntos.'],
      e: 'Desde 2022 el móvil en la mano quita 6 puntos.',
      n: ['3 puntos era la sanción antigua.', 'Sí se pierden puntos y la multa es mayor.'],
      k: /movil|telefono/,
    },
    {
      q: '¿Cuántos puntos se pierden por no utilizar el cinturón de seguridad?',
      c: '4 puntos.',
      m: ['3 puntos.', '6 puntos.'],
      e: 'Desde 2022 no llevar el cinturón (o el casco o el sistema de retención infantil) quita 4 puntos.',
      n: ['3 puntos era la sanción antigua.', '6 puntos es por usar el móvil en la mano.'],
      k: /cinturon/,
    },
    {
      q: '¿Cómo deben viajar en un turismo los menores de 135 cm de estatura?',
      c: 'En un sistema de retención infantil homologado y adaptado a su talla y peso.',
      m: [
        'Con el cinturón de adulto, si viajan en el asiento trasero.',
        'En brazos de un adulto en trayectos urbanos cortos.',
      ],
      e: 'El cinturón de adulto no les sujeta bien: necesitan silla o elevador.',
      n: [
        'El cinturón de adulto no es adecuado para su estatura.',
        'Nunca está permitido llevarlos en brazos.',
      ],
      k: /nino|menor|135/,
    },
    {
      q: 'Como norma general, ¿en qué asiento debe viajar un menor de 135 cm?',
      c: 'En un asiento trasero.',
      m: [
        'En el asiento delantero, para tenerlo vigilado.',
        'En cualquier asiento, si lleva su sistema de retención.',
      ],
      e: 'Solo puede ir delante en casos excepcionales, como que los asientos traseros estén ocupados por otros menores.',
      n: [
        'Ir delante solo se permite en casos excepcionales.',
        'Llevar el sistema de retención no le permite ir delante como norma general.',
      ],
      k: /nino|menor|135/,
    },
    {
      q: 'Con buen tiempo, ¿qué distancia de seguridad mínima debe mantener con el vehículo de delante, como referencia práctica?',
      c: 'La que se recorre en unos 2 segundos.',
      m: ['La que se recorre en 1 segundo.', 'Unos 10 metros en ciudad y 50 metros en carretera.'],
      e: 'Cuente 2 segundos desde que el de delante pasa un punto hasta que lo pasa usted; con lluvia, el doble.',
      n: [
        '1 segundo es insuficiente para reaccionar y frenar.',
        'La distancia depende de la velocidad; por eso se mide en segundos.',
      ],
      k: /distancia/,
    },
    {
      s: 'pasillo3',
      q: 'Hay una retención en una autovía de tres carriles. ¿Dónde debe formarse el pasillo de emergencia?',
      c: 'Entre el carril izquierdo y el central.',
      m: ['Entre el carril central y el derecho.', 'Por el arcén derecho.'],
      e: 'El carril izquierdo se aparta a la izquierda; el central y el derecho, a la derecha.',
      n: [
        'El hueco no queda entre el central y el derecho: los dos se apartan a la derecha.',
        'El arcén no es el pasillo de emergencia.',
      ],
      k: /pasillo|retencion/,
    },
    {
      s: 'pasillo2',
      q: 'En una retención en una autovía de dos carriles, usted circula por el carril derecho. ¿Hacia dónde debe desplazarse?',
      c: 'Hacia la derecha, para dejar libre el centro.',
      m: [
        'Hacia la izquierda, para dejar libre el arcén.',
        'No debe moverse, porque el pasillo se forma por el arcén.',
      ],
      e: 'Con dos carriles, cada uno se aparta hacia su lado y el pasillo queda en el centro.',
      n: ['El pasillo no se deja en el arcén.', 'Hay que desplazarse para abrir el pasillo en el centro.'],
      k: /pasillo|retencion/,
    },
    {
      q: '¿Está permitido conducir con auriculares conectados al teléfono móvil?',
      c: 'No, está prohibido.',
      m: ['Sí, si solo se lleva puesto uno de los dos auriculares.', 'Sí, si el volumen es bajo.'],
      e: 'Los auriculares le aíslan de los sonidos del tráfico.',
      n: ['Llevar solo uno también está prohibido.', 'El volumen no cambia la prohibición.'],
      k: /auricular/,
    },
    {
      q: 'Desde 2026, ¿es obligatorio el casco para los ciclistas en vías interurbanas?',
      c: 'Sí, siempre.',
      m: ['Sí, salvo en rampas ascendentes prolongadas o con calor extremo.', 'No, solo es recomendable.'],
      e: 'Desde 2026 se eliminaron las excepciones: siempre es obligatorio en interurbanas.',
      n: ['Esas excepciones existían antes de 2026.', 'Es obligatorio, no solo recomendable.'],
      k: /casco|ciclista/,
    },
  ],
  'Primeros auxilios': [
    {
      q: 'Llega el primero a un accidente. ¿Qué debe hacer en primer lugar?',
      c: 'Proteger el lugar para evitar nuevos accidentes.',
      m: ['Atender a los heridos más graves.', 'Llamar al 112 antes de detenerse.'],
      e: 'P.A.S.: primero Proteger, después Avisar y por último Socorrer.',
      n: [
        'Socorrer es lo último; antes hay que proteger y avisar.',
        'Avisar va después de proteger, y nunca sin detenerse con seguridad.',
      ],
      k: /accidente|pas/,
    },
    {
      q: 'Un herido está inconsciente pero respira y no hay sospecha de lesión en la columna. ¿Qué debe hacer?',
      c: 'Colocarlo en posición lateral de seguridad.',
      m: ['Darle agua para que reaccione.', 'Sentarlo para que respire mejor.'],
      e: 'De lado se evita que se ahogue con la lengua o con un vómito.',
      n: ['Nunca se da de beber a un herido inconsciente.', 'Sentarlo no protege la vía respiratoria.'],
      k: /inconsciente|respira/,
    },
    {
      q: 'Un motorista herido lleva el casco puesto. ¿Qué debe hacer?',
      c: 'No quitárselo, salvo que sea imprescindible para mantenerle con vida.',
      m: ['Quitárselo para que respire mejor.', 'Quitárselo si está consciente.'],
      e: 'Quitar el casco puede agravar una lesión de cuello.',
      n: [
        'Quitarlo sin necesidad puede dañar la columna.',
        'Estar consciente no hace seguro quitarle el casco.',
      ],
      k: /casco/,
    },
    {
      q: '¿Cuál es el número de teléfono de emergencias común en toda la Unión Europea?',
      c: '112.',
      m: ['091.', '061.'],
      e: 'El 112 es gratuito y funciona en toda la Unión Europea.',
      n: [
        'El 091 es la Policía Nacional.',
        'El 061 es de urgencias sanitarias en algunas comunidades; el común es el 112.',
      ],
      k: /112|telefono/,
    },
    {
      q: '¿Se debe sacar a los heridos del vehículo accidentado?',
      c: 'No, salvo que haya un peligro inminente, como un incendio.',
      m: ['Sí, siempre, para atenderlos mejor.', 'Sí, si están conscientes.'],
      e: 'Moverlos puede agravar sus lesiones.',
      n: [
        'Moverlos sin necesidad puede empeorar las lesiones.',
        'Aunque estén conscientes, pueden tener lesiones graves.',
      ],
      k: /herido|mover/,
    },
    {
      q: 'Un herido sangra abundantemente por una herida en un brazo. ¿Qué debe hacer?',
      c: 'Presionar directamente sobre la herida con un apósito o una tela limpia.',
      m: ['Hacerle un torniquete de inmediato.', 'Lavar primero la herida con abundante agua.'],
      e: 'La compresión directa es lo primero para detener la hemorragia.',
      n: ['El torniquete es el último recurso.', 'Lo urgente es detener la hemorragia, no lavar.'],
      k: /hemorragia|sangr/,
    },
    {
      q: 'Un adulto no respira. ¿Qué secuencia de reanimación cardiopulmonar se recomienda?',
      c: '30 compresiones torácicas y 2 insuflaciones.',
      m: ['15 compresiones y 2 insuflaciones.', '5 compresiones y 1 insuflación.'],
      e: 'Ciclos de 30 compresiones en el centro del pecho y 2 insuflaciones.',
      n: ['15:2 no es la secuencia recomendada para adultos.', '5:1 no es la secuencia recomendada.'],
      k: /rcp|reanimacion/,
    },
  ],
  Maniobras: [
    {
      q: '¿Cuál es la distancia máxima que se puede recorrer marcha atrás?',
      c: '15 metros, sin invadir un cruce de vías.',
      m: ['15 metros, aunque sea necesario invadir un cruce.', '25 metros.'],
      e: 'La marcha atrás se limita a 15 m y nunca se puede invadir un cruce de vías.',
      n: ['Nunca se puede invadir un cruce de vías marcha atrás.', 'El máximo es 15 m, no 25.'],
      k: /marcha atras/,
    },
    {
      q: 'Se ha pasado una salida en una autovía. ¿Puede retroceder marcha atrás por el arcén?',
      c: 'No, está prohibido.',
      m: ['Sí, con la señal de emergencia encendida.', 'Sí, si no hay tráfico.'],
      e: 'En autopistas y autovías está prohibida la marcha atrás: hay que seguir hasta la siguiente salida.',
      n: ['La señal de emergencia no permite la marcha atrás.', 'Aunque no haya tráfico, sigue prohibido.'],
      k: /marcha atras|autovia/,
    },
    {
      q: '¿Dónde está prohibido el cambio de sentido?',
      c: 'En curvas y cambios de rasante de visibilidad reducida, entre otros lugares.',
      m: ['Solo en autopistas y autovías.', 'Solo donde haya una línea continua.'],
      e: 'Sin visibilidad, no ve a quien se aproxima ni él le ve a usted.',
      n: [
        'También está prohibido en otros lugares, como curvas sin visibilidad.',
        'No depende solo de la línea continua.',
      ],
      k: /cambio de sentido/,
    },
    {
      q: 'Antes de cambiar de carril, ¿qué debe hacer?',
      c: 'Comprobar por los espejos que puede hacerlo sin peligro y señalizarlo con antelación.',
      m: [
        'Señalizarlo a la vez que realiza el cambio de carril.',
        'Señalizarlo solo si hay vehículos detrás.',
      ],
      e: 'Primero mirar, después señalizar con antelación y luego maniobrar.',
      n: [
        'La señal debe ponerse antes de la maniobra, no a la vez.',
        'Hay que señalizar siempre, haya o no vehículos detrás.',
      ],
      k: /carril|espejo/,
    },
    {
      q: 'En caso de congestión, ¿pueden las motocicletas circular por el arcén?',
      c: 'Sí, a 30 km/h como máximo y solo donde esté señalizado.',
      m: ['Sí, en cualquier vía interurbana, a 50 km/h como máximo.', 'No, en ningún caso.'],
      e: 'Novedad de 2026: solo en tramos señalizados y a 30 km/h como máximo.',
      n: ['No en cualquier vía ni a 50 km/h.', 'Desde 2026 sí se permite en los tramos señalizados.'],
      k: /arcen|moto/,
    },
    {
      q: 'Va a girar a la izquierda en una vía de doble sentido. ¿Dónde debe colocarse?',
      c: 'Lo más cerca posible del eje de la calzada.',
      m: ['Lo más a la derecha posible.', 'En el centro de su carril, sin acercarse al eje.'],
      e: 'Ceñirse al eje deja pasar por su derecha a los que siguen recto.',
      n: [
        'Pegarse a la derecha es para girar a la derecha.',
        'Debe acercarse al eje para facilitar la circulación.',
      ],
      k: /girar|izquierda/,
    },
  ],
  Mecánica: [
    {
      q: '¿Cuál es la profundidad mínima legal del dibujo de los neumáticos?',
      c: '1,6 milímetros.',
      m: ['3 milímetros.', '1 milímetro.'],
      e: 'Por debajo de 1,6 mm el neumático no evacúa bien el agua y no es legal.',
      n: ['3 mm es lo recomendable, no el mínimo legal.', '1 mm está por debajo del mínimo.'],
      k: /neumatico|dibujo/,
    },
    {
      q: '¿Cuándo debe comprobarse la presión de los neumáticos?',
      c: 'En frío.',
      m: ['Después de un trayecto largo, con los neumáticos calientes.', 'Solo cuando se pasa la ITV.'],
      e: 'En caliente el aire se dilata y la medida sale más alta de lo real.',
      n: [
        'En caliente la presión parece mayor de la que es.',
        'Debe comprobarse periódicamente, no solo en la ITV.',
      ],
      k: /presion/,
    },
    {
      q: 'Su vehículo entra en aquaplaning. ¿Qué debe hacer?',
      c: 'Soltar el acelerador sin frenar bruscamente y sujetar el volante con firmeza.',
      m: ['Frenar a fondo para detener el vehículo.', 'Girar el volante con rapidez hacia el arcén.'],
      e: 'Las ruedas flotan sobre el agua: hay que esperar a que recuperen el contacto.',
      n: [
        'Frenar a fondo puede hacerle perder el control.',
        'Un volantazo hará que se descontrole al recuperar el agarre.',
      ],
      k: /aquaplaning|agua/,
    },
    {
      q: 'Se enciende en el cuadro de mandos un testigo de color rojo. ¿Qué indica?',
      c: 'Una avería o peligro grave; debe detenerse en cuanto pueda hacerlo con seguridad.',
      m: [
        'Una información de funcionamiento normal.',
        'Un aviso leve que puede revisar en el próximo mantenimiento.',
      ],
      e: 'Rojo = avería grave o peligro; amarillo = aviso; verde o azul = información.',
      n: ['La información normal se indica en verde o azul.', 'Los avisos leves son de color amarillo.'],
      k: /testigo/,
    },
    {
      q: 'Un neumático con una presión inferior a la recomendada...',
      c: 'se desgasta más por los bordes y aumenta el consumo.',
      m: ['se desgasta más por el centro.', 'mejora la adherencia y la frenada.'],
      e: 'Con poca presión el neumático se aplasta y apoya más en los bordes.',
      n: [
        'El desgaste por el centro lo produce el exceso de presión.',
        'Con poca presión empeoran la estabilidad y la frenada.',
      ],
      k: /presion|neumatico/,
    },
  ],
};
// Más preguntas tipo DGT (se añaden al final para no cambiar los ids de las anteriores)
const DGT_MAS = {
  Señales: [
    {
      s: 'glorieta',
      q: '¿Qué indica esta señal?',
      c: 'Intersección de sentido giratorio obligatorio.',
      m: ['Peligro por la proximidad de una glorieta.', 'Obligación de cambiar de sentido.'],
      e: 'Círculo azul = obligación: debe circular alrededor, en el sentido de las flechas.',
      n: [
        'El aviso de peligro por una glorieta es una señal triangular.',
        'Las flechas indican rodear la intersección, no dar media vuelta.',
      ],
      k: /glorieta|giratorio/,
    },
    {
      s: 'oblig',
      q: '¿A qué obliga esta señal?',
      c: 'A seguir la dirección y el sentido que indica la flecha.',
      m: [
        'A circular por el carril de la derecha.',
        'A nada: solo informa de que la vía es de sentido único.',
      ],
      e: 'Redonda azul = obligación de seguir la flecha.',
      n: [
        'Indica dirección, no el carril por el que circular.',
        'Al ser redonda azul es una obligación, no una simple información.',
      ],
      k: /sentido obligatorio/,
    },
    {
      s: 'semaf',
      q: '¿Qué indica esta señal?',
      c: 'Peligro por la proximidad de una intersección regulada por semáforos.',
      m: ['Que el próximo semáforo está averiado.', 'Obligación de detenerse ante el próximo semáforo.'],
      e: 'Triángulo = advertencia: hay semáforos más adelante.',
      n: [
        'No informa del estado del semáforo, solo de que existe.',
        'Es una advertencia; detenerse dependerá del color del semáforo.',
      ],
      k: /semaforo/,
    },
    {
      s: 'curva',
      q: '¿Qué indica esta señal?',
      c: 'Peligro por la proximidad de una curva peligrosa hacia la derecha.',
      m: [
        'Obligación de girar a la derecha.',
        'Peligro por la proximidad de una curva peligrosa hacia la izquierda.',
      ],
      e: 'Triángulo = peligro; la flecha dibuja hacia dónde gira la curva.',
      n: [
        'Una obligación sería una señal redonda azul.',
        'La flecha gira hacia la derecha, no hacia la izquierda.',
      ],
      k: /curva/,
    },
    {
      s: 'estrecha',
      q: '¿Qué indica esta señal?',
      c: 'Peligro por estrechamiento de la calzada por ambos lados.',
      m: [
        'Peligro por estrechamiento de la calzada solo por la derecha.',
        'Peligro por la proximidad de un puente móvil.',
      ],
      e: 'Las dos líneas se juntan: la calzada se estrecha por los dos lados.',
      n: [
        'Si fuera solo por la derecha, solo se desviaría una de las líneas.',
        'El puente móvil tiene su propia señal.',
      ],
      k: /estrechamiento/,
    },
    {
      s: 'nocambio',
      q: '¿Qué prohíbe esta señal?',
      c: 'El cambio de sentido.',
      m: ['El giro a la izquierda.', 'La circulación marcha atrás.'],
      e: 'La flecha en forma de U cruzada prohíbe dar la vuelta.',
      n: [
        'El giro a la izquierda prohibido se dibuja con una flecha que gira a la izquierda.',
        'La U representa un cambio de sentido, no una marcha atrás.',
      ],
      k: /cambio de sentido/,
    },
    {
      s: 'noadel',
      q: '¿Qué indica esta señal?',
      c: 'Adelantamiento prohibido.',
      m: [
        'Prohibido circular a menos de una distancia mínima del vehículo de delante.',
        'Entrada prohibida a turismos.',
      ],
      e: 'Dos vehículos, el rojo a la izquierda: prohíbe adelantar.',
      n: [
        'La separación mínima tiene su propia señal, con una cifra en metros.',
        'Prohibir la entrada a un tipo de vehículo se dibuja con un solo vehículo.',
      ],
      k: /adelant/,
    },
    {
      s: 'circprohib',
      q: '¿Qué indica esta señal?',
      c: 'Circulación prohibida a toda clase de vehículos en ambos sentidos.',
      m: ['Entrada prohibida a toda clase de vehículos.', 'Calle reservada a peatones.'],
      e: 'Disco blanco con borde rojo y vacío: nadie puede circular en ningún sentido.',
      n: [
        'La entrada prohibida es el disco rojo con franja blanca.',
        'Las calles peatonales tienen su propia señal.',
      ],
      k: /circulacion prohibida/,
    },
  ],
  Velocidad: [
    {
      q: 'Circula por una autopista con lluvia intensa. ¿A qué velocidad debe circular?',
      c: 'A la adecuada a las circunstancias, aunque sea inferior al límite.',
      m: ['A 120 km/h, que es el límite de la vía.', 'A 100 km/h, que es el límite obligatorio con lluvia.'],
      e: 'El límite es un máximo: con lluvia hay que ir más despacio.',
      n: [
        'Ir al límite con lluvia intensa es peligroso.',
        'No existe un límite genérico de 100 km/h por lluvia.',
      ],
      k: /lluvia|adecuad/,
    },
    {
      q: 'Se aproxima a un paso para peatones donde hay personas esperando para cruzar. ¿Qué debe hacer?',
      c: 'Moderar la velocidad y, si es necesario, detenerse.',
      m: [
        'Mantener la velocidad, ya que todavía no han empezado a cruzar.',
        'Hacer una señal acústica para que esperen.',
      ],
      e: 'Pueden empezar a cruzar en cualquier momento y en el paso tienen prioridad.',
      n: [
        'Debe moderar la velocidad aunque aún no hayan empezado a cruzar.',
        'El claxon no le da prioridad sobre ellos.',
      ],
      k: /peaton/,
    },
    {
      q: '¿En qué tipo de vía urbana el límite genérico es de 20 km/h?',
      c: 'En las vías de plataforma única de calzada y acera.',
      m: ['En todas las calles con un único carril.', 'En todas las zonas escolares.'],
      e: 'Plataforma única = acera y calzada al mismo nivel: 20 km/h.',
      n: [
        'Con un único carril por sentido el límite es 30.',
        'Las zonas escolares pueden señalizar otros límites; el genérico de 20 es para plataforma única.',
      ],
      k: /plataforma unica/,
    },
    {
      q: 'En una travesía, ¿qué límites genéricos de velocidad se aplican?',
      c: 'Los mismos que en las vías urbanas.',
      m: ['Los de las carreteras convencionales.', 'Siempre 40 km/h.'],
      e: 'Las travesías tienen los límites de las vías urbanas: 50, 30 o 20 según la vía.',
      n: [
        'No se aplican los límites de carretera convencional.',
        'No hay un límite fijo de 40; depende del tipo de vía.',
      ],
      k: /travesia/,
    },
    {
      q: 'Supera la velocidad máxima de una autovía en más de 50 km/h, sin llegar a delito. ¿Qué supone?',
      c: 'Una infracción muy grave con pérdida de 6 puntos.',
      m: ['Una infracción grave sin pérdida de puntos.', 'Un delito contra la seguridad vial.'],
      e: 'Es el tramo más alto de sanción administrativa: 6 puntos.',
      n: [
        'Con ese exceso sí se pierden puntos, y muchos.',
        'En vía interurbana el delito empieza a más de 80 km/h por encima.',
      ],
      k: /exceso|puntos|delito/,
    },
  ],
  Prioridad: [
    {
      q: 'En una intersección sin señalizar, otro vehículo se aproxima por su izquierda. ¿Quién pasa primero?',
      c: 'Usted, porque el otro se aproxima por su izquierda.',
      m: ['El otro vehículo, si ha llegado antes.', 'El vehículo de mayor tamaño.'],
      e: 'Sin señales, cede quien tiene a otro por su derecha: aquí es el otro quien le cede a usted.',
      n: [
        'Llegar antes no da prioridad en una intersección.',
        'El tamaño no da prioridad en las intersecciones.',
      ],
      k: /interseccion|derecha|izquierda/,
    },
    {
      q: 'El semáforo está en verde, pero un agente le ordena detenerse. ¿Qué debe hacer?',
      c: 'Detenerse.',
      m: ['Continuar, porque el semáforo está en verde.', 'Detenerse solo si el agente usa el silbato.'],
      e: 'Las órdenes del agente prevalecen sobre el semáforo.',
      n: [
        'El semáforo queda por debajo de la orden del agente.',
        'Basta con la orden del agente, la acompañe o no de silbato.',
      ],
      k: /agente/,
    },
    {
      q: 'Sale de un garaje a la vía pública. ¿A quién debe ceder el paso?',
      c: 'A los vehículos y peatones que circulan por la vía.',
      m: [
        'Solo a los vehículos que se aproximen por su izquierda.',
        'A nadie, si ha señalizado la maniobra.',
      ],
      e: 'Al incorporarse desde un inmueble o garaje siempre cede el paso, también a los peatones.',
      n: [
        'Debe ceder a todos, vengan por donde vengan, y también a los peatones.',
        'Señalizar no da prioridad.',
      ],
      k: /garaje|inmueble|incorpor/,
    },
    {
      q: '¿Qué prevalece sobre una señal vertical de ceda el paso?',
      c: 'Un semáforo que regule esa intersección.',
      m: ['Una marca vial de ceda el paso.', 'La regla de la prioridad a la derecha.'],
      e: 'Orden: agentes > circunstancial > semáforos > señales verticales > marcas viales.',
      n: [
        'Las marcas viales están por debajo de las señales verticales.',
        'La regla de la derecha solo se aplica si no hay señalización.',
      ],
      k: /semaforo|prevalec/,
    },
    {
      q: 'Usted y un tranvía llegan a una intersección sin señalizar; el tranvía se aproxima por su izquierda. ¿Quién pasa primero?',
      c: 'El tranvía, porque circula sobre raíles.',
      m: ['Usted, porque el tranvía viene por su izquierda.', 'El que haya llegado antes.'],
      e: 'Los vehículos sobre raíles tienen prioridad aunque vengan por la izquierda.',
      n: ['La regla de la derecha cede ante los vehículos sobre raíles.', 'Llegar antes no da prioridad.'],
      k: /tranvia|railes/,
    },
  ],
  Adelantamientos: [
    {
      q: '¿Puede adelantar en un cambio de rasante de visibilidad reducida?',
      c: 'Solo si hay dos carriles para su sentido y puede hacerlo sin invadir el sentido contrario.',
      m: ['Sí, si lo hace con rapidez.', 'No, en ningún caso.'],
      e: 'Sin visibilidad está prohibido, salvo que tenga carriles propios y no invada el contrario.',
      n: [
        'La rapidez no compensa la falta de visibilidad.',
        'Sí está permitido si tiene carriles para su sentido y no invade el contrario.',
      ],
      k: /rasante|visibilidad/,
    },
    {
      q: 'Va a adelantar, pero el conductor de detrás ya ha iniciado un adelantamiento sobre usted. ¿Qué debe hacer?',
      c: 'Esperar a que termine antes de iniciar su adelantamiento.',
      m: ['Adelantar a la vez, si hay espacio para los dos.', 'Acelerar para adelantar antes que él.'],
      e: 'Antes de adelantar debe comprobar que nadie ha empezado a adelantarle a usted.',
      n: ['Adelantar a la vez es muy peligroso.', 'Acelerar le cerraría el paso al que ya está adelantando.'],
      k: /adelant/,
    },
    {
      q: 'Tras adelantar, ¿cuándo debe volver a su carril?',
      c: 'Cuando pueda hacerlo sin obligar al adelantado a modificar su trayectoria o velocidad.',
      m: [
        'Inmediatamente después de rebasar su parte delantera.',
        'Cuando haya recorrido al menos 100 metros.',
      ],
      e: 'Debe volver de forma progresiva y sin cerrarle el paso.',
      n: [
        'Volver demasiado pronto le cierra el paso.',
        'No hay una distancia fija: depende de no molestarle.',
      ],
      k: /adelant/,
    },
    {
      q: 'En una vía urbana con varios carriles delimitados en el mismo sentido, ¿se puede adelantar por la derecha?',
      c: 'Sí, está permitido.',
      m: ['No, en ningún caso.', 'Solo a los autobuses detenidos en una parada.'],
      e: 'En poblado, con carriles delimitados en el mismo sentido, se permite adelantar por la derecha.',
      n: ['En esas vías urbanas sí se permite.', 'No se limita a los autobuses.'],
      k: /derecha|urbana/,
    },
  ],
  'Alcohol y drogas': [
    {
      q: 'Un conductor profesional, ¿qué tasa máxima de alcohol en aire espirado puede tener?',
      c: '0,15 miligramos por litro.',
      m: ['0,25 miligramos por litro.', '0,30 miligramos por litro.'],
      e: 'Profesionales y noveles: 0,15 mg/l en aire (0,3 g/l en sangre).',
      n: ['0,25 es la tasa general.', '0,3 es la tasa en sangre (g/l), no en aire.'],
      k: /profesional/,
    },
    {
      q: '¿Cómo pueden afectar los medicamentos a la conducción?',
      c: 'Algunos afectan a la capacidad de conducir; hay que leer el prospecto y consultar al médico.',
      m: ['No afectan si se toman con receta.', 'Solo afectan si se mezclan con alcohol.'],
      e: 'Muchos producen sueño o reducen los reflejos, aunque sean recetados.',
      n: ['La receta no evita sus efectos sobre la conducción.', 'Pueden afectar por sí solos, sin alcohol.'],
      k: /medicamento/,
    },
    {
      q: 'Ha bebido alcohol y tiene que volver a casa. ¿Qué es lo más seguro?',
      c: 'No conducir.',
      m: ['Esperar media hora y tomar un café.', 'Conducir despacio y con más atención.'],
      e: 'Solo el tiempo elimina el alcohol; lo seguro es no conducir.',
      n: ['Media hora y un café no eliminan el alcohol.', 'Ir despacio no compensa los efectos del alcohol.'],
      k: /alcohol/,
    },
  ],
  Alumbrado: [
    {
      q: 'De noche, en una vía suficientemente iluminada, ¿qué luz debe llevar?',
      c: 'La luz de cruce.',
      m: ['La luz de carretera (largas).', 'Solo la luz de posición.'],
      e: 'Con la vía bien iluminada, la luz de cruce basta y no deslumbra.',
      n: [
        'En vías suficientemente iluminadas no se usa la luz de carretera.',
        'La luz de posición sola no basta para circular de noche.',
      ],
      k: /noche|iluminad/,
    },
    {
      q: '¿Para qué sirve la luz de posición?',
      c: 'Para que el vehículo sea visto, no para iluminar la vía.',
      m: ['Para iluminar la vía en zonas urbanas.', 'Para avisar de un adelantamiento.'],
      e: 'Es una luz débil que indica la presencia y la anchura del vehículo.',
      n: [
        'No ilumina lo suficiente para ver la vía.',
        'Para avisar de un adelantamiento se usan otras señales.',
      ],
      k: /posicion/,
    },
    {
      q: 'Circulando de noche, va a adelantar a otro vehículo. ¿Qué luz puede usar para avisarle?',
      c: 'Ráfagas de luz breves, sin deslumbrarle.',
      m: ['La luz antiniebla trasera.', 'La señal de emergencia.'],
      e: 'De noche, unas ráfagas cortas sustituyen al claxon para avisar.',
      n: [
        'La antiniebla trasera no sirve para avisar y deslumbra.',
        'La señal de emergencia no se usa para adelantar.',
      ],
      k: /rafaga|adelant/,
    },
  ],
  Estacionamiento: [
    {
      q: '¿Dónde está prohibido parar?',
      c: 'En los pasos para peatones.',
      m: ['Junto a una línea amarilla discontinua.', 'En una calle de sentido único.'],
      e: 'Parar en un paso para peatones impide cruzar y tapa la visibilidad.',
      n: [
        'La línea discontinua permite parar.',
        'En una calle de sentido único se puede parar donde esté permitido.',
      ],
      k: /parar|parada|peaton/,
    },
    {
      q: 'En una vía urbana de doble sentido, ¿en qué lado debe parar?',
      c: 'En el lado derecho, según el sentido de la marcha.',
      m: ['En cualquiera de los dos lados.', 'En el lado izquierdo, si hay más espacio.'],
      e: 'Con doble sentido se para a la derecha; en sentido único, a ambos lados.',
      n: [
        'A ambos lados solo en las vías de sentido único.',
        'En doble sentido no se para en el lado izquierdo.',
      ],
      k: /parar|lado/,
    },
    {
      q: 'En una vía urbana de sentido único, ¿en qué lado puede estacionar?',
      c: 'En ambos lados, si no está prohibido.',
      m: ['Solo en el lado derecho.', 'Solo en el lado izquierdo.'],
      e: 'En sentido único se permite a los dos lados, salvo señalización.',
      n: [
        'La limitación al lado derecho es para las vías de doble sentido.',
        'No hay ninguna norma que obligue al lado izquierdo.',
      ],
      k: /estacion|sentido unico/,
    },
  ],
  Documentación: [
    {
      q: 'Pierde todos los puntos de su permiso. ¿Qué ocurre?',
      c: 'El permiso pierde su vigencia.',
      m: ['Le retiran el permiso solo durante un mes.', 'Recibe una multa, pero puede seguir conduciendo.'],
      e: 'Sin puntos el permiso deja de ser válido; hay que hacer un curso y un examen para recuperarlo.',
      n: [
        'No es una retirada temporal de un mes: el permiso deja de valer.',
        'Sin puntos no puede seguir conduciendo.',
      ],
      k: /punto/,
    },
    {
      q: '¿Con qué edad mínima se puede obtener el permiso B?',
      c: 'Con 18 años.',
      m: ['Con 17 años.', 'Con 16 años.'],
      e: 'El permiso B se obtiene a partir de los 18 años.',
      n: [
        'A los 17 todavía no se puede obtener el permiso B.',
        'A los 16 se pueden obtener otras categorías, no la B.',
      ],
      k: /edad/,
    },
    {
      q: 'Compró un turismo nuevo de uso particular hace 3 años. ¿Debe pasar ya la ITV?',
      c: 'No, todavía no.',
      m: ['Sí, cada 2 años desde la compra.', 'Sí, cada año.'],
      e: 'La primera ITV de un turismo particular es a los 4 años.',
      n: ['Hasta los 4 años no pasa ninguna.', 'Cada año es solo a partir de los 10 años.'],
      k: /itv/,
    },
  ],
  'Seguridad vial': [
    {
      q: '¿Desde cuándo es obligatoria la baliza V-16 conectada?',
      c: 'Desde el 1 de enero de 2026.',
      m: ['Desde el 1 de julio de 2025.', 'Desde el 1 de enero de 2027.'],
      e: 'Desde el 1 de enero de 2026 la V-16 conectada sustituye a los triángulos.',
      n: [
        'En julio de 2025 entró en vigor el nuevo catálogo de señales, no la V-16.',
        'Es obligatoria desde 2026, no desde 2027.',
      ],
      k: /v ?16/,
    },
    {
      q: 'Siente sueño mientras conduce. ¿Qué es lo más eficaz?',
      c: 'Detenerse en un lugar seguro y descansar.',
      m: ['Bajar la ventanilla y subir el volumen de la radio.', 'Tomar un café y continuar.'],
      e: 'Solo el descanso elimina el sueño; lo demás lo disimula unos minutos.',
      n: [
        'El aire y la música solo lo disimulan un poco.',
        'El café tarda en hacer efecto y no sustituye al descanso.',
      ],
      k: /sueno|fatiga|cansancio/,
    },
    {
      q: 'En un viaje largo, ¿cada cuánto se recomienda descansar?',
      c: 'Cada 2 horas o 200 kilómetros, aproximadamente.',
      m: ['Cada 4 horas.', 'Solo cuando aparezca el cansancio.'],
      e: 'Parar a menudo evita que la fatiga llegue sin avisar.',
      n: ['4 horas seguidas es demasiado tiempo.', 'Cuando nota el cansancio ya está afectado.'],
      k: /descans|fatiga/,
    },
    {
      q: 'Los pasajeros de los asientos traseros, ¿deben llevar el cinturón de seguridad?',
      c: 'Sí, siempre.',
      m: ['Solo en vías interurbanas.', 'No, si viajan en un trayecto urbano corto.'],
      e: 'El cinturón es obligatorio en todos los asientos y en todas las vías.',
      n: ['También es obligatorio en ciudad.', 'Los trayectos cortos no están exentos.'],
      k: /cinturon/,
    },
    {
      q: '¿Cómo debe colocarse el reposacabezas?',
      c: 'Con su parte superior a la altura de la parte superior de la cabeza.',
      m: ['A la altura del cuello.', 'Lo más bajo posible.'],
      e: 'Así sujeta la cabeza en un golpe por detrás y evita el latigazo cervical.',
      n: ['A la altura del cuello favorece el latigazo cervical.', 'Bajado no protege la cabeza.'],
      k: /reposacabezas/,
    },
  ],
  'Primeros auxilios': [
    {
      q: 'Llega a un accidente en carretera. ¿Dónde debe detener su vehículo?',
      c: 'Fuera de la calzada y, si es posible, después del lugar del accidente.',
      m: [
        'En la calzada, lo más cerca posible de los vehículos accidentados.',
        'Antes del accidente, ocupando el carril para protegerlo.',
      ],
      e: 'Así no provoca otro accidente y deja sitio a los servicios de emergencia.',
      n: [
        'Detenerse en la calzada puede provocar otro accidente.',
        'Ocupar el carril pone en peligro a usted y a los demás.',
      ],
      k: /accidente|detener/,
    },
    {
      q: 'Un herido tiene una quemadura. ¿Qué debe hacer?',
      c: 'Enfriarla con agua durante varios minutos.',
      m: ['Aplicar aceite o pomada inmediatamente.', 'Reventar las ampollas.'],
      e: 'El agua detiene la quemadura y alivia el dolor.',
      n: ['El aceite o las pomadas pueden empeorarla.', 'Reventar las ampollas favorece la infección.'],
      k: /quemadura/,
    },
    {
      q: 'Un herido tiene un objeto clavado. ¿Qué debe hacer?',
      c: 'No extraerlo e inmovilizarlo.',
      m: ['Sacarlo con cuidado.', 'Sacarlo solo si sangra poco.'],
      e: 'El objeto puede estar taponando una hemorragia.',
      n: [
        'Al sacarlo puede provocar una hemorragia grave.',
        'Aunque sangre poco, al sacarlo puede sangrar mucho más.',
      ],
      k: /clavado/,
    },
  ],
  Maniobras: [
    {
      q: 'Para girar a la derecha, ¿cómo debe colocarse?',
      c: 'Lo más cerca posible del borde derecho de la calzada.',
      m: ['En el centro de la calzada.', 'Cerca del eje, para tener más espacio al girar.'],
      e: 'Ceñirse a la derecha evita que otros vehículos se le metan por ese lado.',
      n: ['En el centro dificulta el paso a los demás.', 'Acercarse al eje es para girar a la izquierda.'],
      k: /girar|derecha/,
    },
    {
      q: 'Ve encendida la luz de marcha atrás de otro vehículo. ¿Qué le indica?',
      c: 'Que va a circular o está circulando marcha atrás.',
      m: ['Que va a estacionar en batería.', 'Que está frenando.'],
      e: 'La luz blanca trasera solo se enciende con la marcha atrás engranada.',
      n: [
        'Puede ir marcha atrás por otros motivos, no solo para estacionar.',
        'Al frenar se encienden las luces rojas de freno.',
      ],
      k: /marcha atras/,
    },
    {
      q: 'Quiere cambiar de sentido. ¿Qué debe hacer primero?',
      c: 'Elegir un lugar adecuado y comprobar que no pone en peligro a otros usuarios.',
      m: [
        'Hacerlo en cualquier lugar, si lo señaliza con antelación.',
        'Detenerse en el centro de la calzada.',
      ],
      e: 'Debe elegir un lugar permitido y con visibilidad, y no poner en peligro a nadie.',
      n: [
        'Señalizarlo no lo permite en cualquier sitio.',
        'Detenerse en el centro de la calzada es peligroso.',
      ],
      k: /cambio de sentido/,
    },
  ],
  Mecánica: [
    {
      q: 'Un neumático con exceso de presión...',
      c: 'se desgasta más por el centro.',
      m: ['se desgasta más por los bordes.', 'mejora la adherencia en mojado.'],
      e: 'Con mucha presión el neumático se abomba y apoya más en el centro.',
      n: [
        'El desgaste por los bordes lo produce la falta de presión.',
        'Con exceso de presión empeora la adherencia.',
      ],
      k: /presion|neumatico/,
    },
    {
      q: 'Los neumáticos de un mismo eje...',
      c: 'deben ser del mismo tipo y tamaño.',
      m: [
        'pueden ser de distinto tamaño si son nuevos.',
        'pueden tener distinto dibujo si llevan la misma presión.',
      ],
      e: 'Neumáticos distintos en un eje desequilibran el vehículo al frenar y en curva.',
      n: [
        'Aunque sean nuevos, deben tener el mismo tamaño.',
        'La misma presión no compensa un dibujo distinto.',
      ],
      k: /neumatico/,
    },
    {
      q: 'Se enciende un testigo de color amarillo o ámbar. ¿Qué indica?',
      c: 'Un aviso o anomalía que conviene revisar pronto.',
      m: ['Una avería grave que obliga a detenerse de inmediato.', 'Que un sistema funciona con normalidad.'],
      e: 'Amarillo = aviso; rojo = peligro grave; verde o azul = información.',
      n: ['Las averías graves se indican en rojo.', 'El funcionamiento normal se indica en verde o azul.'],
      k: /testigo/,
    },
  ],
};
for (const [t, l] of Object.entries(DGT_MAS)) DGT[t].push(...l);
// Opciones incorrectas más difíciles para las preguntas que resultaban obvias
const DGT_DIFICIL = [
  [
    'Un herido está inconsciente pero respira',
    [
      'Colocarlo boca arriba con las piernas elevadas.',
      'Dejarlo tal y como está y no tocarlo en ningún caso.',
    ],
    [
      'Boca arriba, si está inconsciente, puede ahogarse con la lengua o con un vómito; las piernas elevadas son para otros casos.',
      'Si respira y no hay sospecha de lesión en la columna, la posición lateral de seguridad mantiene libre la vía respiratoria.',
    ],
  ],
  [
    'Un herido tiene una quemadura',
    ['Cubrirla con algodón para protegerla.', 'Retirar la ropa que haya quedado pegada a la quemadura.'],
    [
      'El algodón se pega a la herida; si hay que cubrirla, con gasa o tela limpia.',
      'La ropa pegada no se arranca: se puede arrancar también la piel.',
    ],
  ],
  [
    'Un herido tiene un objeto clavado',
    ['Sacarlo con cuidado y presionar la herida.', 'Sacarlo solo si es pequeño y está poco profundo.'],
    [
      'Al sacarlo puede provocar una hemorragia que el propio objeto estaba taponando.',
      'Aunque parezca pequeño, no se debe extraer: se inmoviliza.',
    ],
  ],
  [
    '¿Se debe sacar a los heridos del vehículo accidentado?',
    [
      'Sí, si están conscientes y pueden ayudar a moverse.',
      'Sí, para poder colocarlos en posición lateral de seguridad.',
    ],
    [
      'Aunque estén conscientes pueden tener lesiones en la columna.',
      'La posición lateral de seguridad no justifica sacarlos si no hay peligro inminente.',
    ],
  ],
  [
    'Ha bebido alcohol y tiene que volver a casa',
    [
      'Esperar una hora y conducir si se encuentra bien.',
      'Conducir si calcula que su tasa está por debajo de la permitida.',
    ],
    [
      'Sentirse bien no significa que el alcohol haya desaparecido ni que no le afecte.',
      'La tasa no se puede calcular a ojo, y cualquier cantidad de alcohol ya afecta a la conducción.',
    ],
  ],
  [
    'Siente sueño mientras conduce',
    [
      'Bajar la ventanilla y seguir hasta la próxima área de servicio.',
      'Tomar una bebida con cafeína y continuar el viaje.',
    ],
    [
      'El aire fresco solo disimula el sueño unos minutos.',
      'La cafeína tarda en hacer efecto y no sustituye al descanso.',
    ],
  ],
  [
    'Se enciende en el cuadro de mandos un testigo de color rojo',
    [
      'Que debe revisarlo en el próximo mantenimiento, pero puede seguir circulando.',
      'Que un sistema está activado, como la luz de carretera.',
    ],
    [
      'El rojo indica peligro o avería grave: no debe seguir como si nada.',
      'Los testigos de sistemas activados suelen ser verdes o azules.',
    ],
  ],
  [
    'Pierde todos los puntos de su permiso',
    [
      'Queda suspendido el permiso durante tres meses.',
      'Puede recuperar puntos con un curso y seguir conduciendo sin interrupción.',
    ],
    [
      'No es una suspensión temporal: el permiso pierde su vigencia.',
      'Con 0 puntos el permiso deja de ser válido; el curso que devuelve puntos es para quien aún conserva alguno.',
    ],
  ],
  [
    'Un vehículo de policía en servicio de urgencia',
    [
      'Detenerse inmediatamente en el carril por el que circula.',
      'Mantener su velocidad y trayectoria para que el conductor del vehículo prioritario le esquive.',
    ],
    [
      'Detenerse en mitad del carril puede impedirle pasar: primero hay que apartarse.',
      'Debe facilitarle el paso apartándose; no basta con mantener la trayectoria.',
    ],
  ],
  [
    '¿Desde cuándo es obligatoria la baliza V-16',
    [
      'Desde el 1 de julio de 2025, junto al nuevo catálogo de señales.',
      'Desde el 1 de enero de 2025, sustituyendo a los triángulos.',
    ],
    [
      'El 1 de julio de 2025 entró en vigor el nuevo catálogo de señales, no la obligación de la V-16.',
      'En 2025 todavía se podían usar los triángulos; la V-16 conectada es obligatoria desde 2026.',
    ],
  ],
  [
    '¿Cómo debe colocarse el reposacabezas?',
    [
      'A la altura del cuello, para apoyar las cervicales.',
      'Con su parte superior a la altura de los hombros.',
    ],
    [
      'A la altura del cuello favorece el latigazo cervical en un alcance.',
      'Tan bajo no sujeta la cabeza en un golpe por detrás.',
    ],
  ],
  [
    '¿Cómo pueden afectar los medicamentos a la conducción?',
    [
      'Solo afectan los que llevan el pictograma de un coche, y únicamente si se mezclan con alcohol.',
      'No afectan si se toman en la dosis que indica la receta.',
    ],
    [
      'El pictograma avisa del riesgo, y el medicamento puede afectar por sí solo, sin alcohol.',
      'Incluso a la dosis correcta pueden producir sueño o reducir los reflejos.',
    ],
  ],
  [
    'Ve encendida la luz de marcha atrás de otro vehículo',
    ['Que va a estacionar en batería.', 'Que lleva encendidas las luces de posición.'],
    [
      'Puede ir marcha atrás por otros motivos, no solo para estacionar.',
      'La luz de posición trasera es roja; la de marcha atrás es blanca.',
    ],
  ],
];
for (const [ini, m, n] of DGT_DIFICIL)
  for (const l of Object.values(DGT)) {
    const c = l.find(x => x.q.startsWith(ini));
    if (c) Object.assign(c, { m, n });
  }

for (const [t, l] of Object.entries(DGT)) if (BANCO[t]) BANCO[t].dgt = l;
