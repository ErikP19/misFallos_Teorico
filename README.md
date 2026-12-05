# Mis Fallos · Autoescuela

Mis Fallos es una aplicación gratuita para preparar el examen teórico del carné de coche (permiso B) de la DGT.

La idea es sencilla: cada vez que fallas una pregunta en tu app de test (por ejemplo, AEOL), le haces una captura de pantalla y la subes aquí. La aplicación guarda tus fallos, te explica por qué la respuesta correcta es la que es y te ayuda a repasarlos hasta que te los sepas.

No hace falta instalar nada, ni crear una cuenta, ni saber de ordenadores.

## Cómo abrirla

Abre este enlace en el navegador de tu móvil o de tu ordenador:

**https://TU-USUARIO.github.io/misFallos_Teorico/**

Ya está. La aplicación funciona directamente en el navegador.

### Ponerla en la pantalla de inicio del móvil

Así la tendrás como una aplicación más, con su icono, sin tener que buscar el enlace cada vez.

**En iPhone:**

1. Abre el enlace con **Safari**.
2. Pulsa el botón **Compartir** (el cuadrado con una flecha hacia arriba, en la parte de abajo de la pantalla).
3. Baja un poco y pulsa **Añadir a pantalla de inicio**.
4. Pulsa **Añadir**.

**En Android:**

1. Abre el enlace con **Chrome**.
2. Pulsa los **tres puntos** de arriba a la derecha.
3. Pulsa **Añadir a pantalla de inicio** (en algunos móviles pone **Instalar aplicación**).
4. Confirma pulsando **Añadir**.

## Primeros pasos

### 1. Sube tus fallos

1. Cuando falles una pregunta en tu app de test, haz una **captura de pantalla** en la que se vea la pregunta y las respuestas.
2. Abre Mis Fallos y, en la pestaña **Fallos** (abajo a la izquierda), pulsa **Subir fallos**.
3. Elige las capturas de tu galería. Puedes elegir varias a la vez.

Si subes una captura que ya tenías, la aplicación no la repite: apunta que la has vuelto a fallar, para que sepas cuáles te cuestan más.

En el ordenador también puedes pegar una captura con **Ctrl + V** o arrastrarla a la ventana.

### 2. (Opcional) Activa las explicaciones con inteligencia artificial

Sin este paso la aplicación funciona, pero las explicaciones son más básicas. Si lo haces, la inteligencia artificial Gemini, de Google, te explicará cada pregunta con detalle y te dará un truco para recordarla.

Solo hay que hacerlo una vez:

1. Entra en **https://aistudio.google.com/apikey** e inicia sesión con tu cuenta de Google (la de Gmail sirve).
2. Pulsa el botón **Create API key** (Crear clave).
3. Copia el código que aparece. Es una clave larga que empieza por "AIza".
4. Vuelve a Mis Fallos y pulsa el **engranaje** de arriba a la derecha (Ajustes).
5. Pega la clave en el recuadro **API key de Gemini** y pulsa **Guardar**.

Es gratis. Tiene un límite de consultas al día y, si lo pasas, simplemente deja de responder hasta el día siguiente. No te pedirá ningún pago ni tarjeta.

La clave es personal: no se la des a nadie. Solo se guarda en tu móvil o en tu ordenador.

### 3. Repasa

En la parte de abajo tienes estas pestañas:

- **Fallos:** todas tus preguntas falladas. Toca una para ver la respuesta correcta y la explicación.
- **Practicar:** haz test con tus propios fallos, como en el examen.
- **Mis errores:** qué temas fallas más y qué preguntas se te resisten.
- **Juegos:** repasa jugando, con preguntas como las del examen y juegos de señales.
- **Imágenes:** guarda las imágenes que quieras tener a mano (esquemas, apuntes, señales) y descárgalas cuando quieras.
- **Examen:** pon la fecha de tu examen para ver cuántos días te quedan.

## Usarla en el móvil y en el ordenador a la vez

Tus fallos se guardan solo en el dispositivo donde los subes. Si quieres tenerlos también en otro (por ejemplo, del móvil al ordenador):

1. En el dispositivo donde tienes los fallos, pulsa el **engranaje** (arriba a la derecha), luego **Pasar a otro dispositivo / copia de seguridad** y después **Exportar desde este dispositivo**. Se guardará un archivo.
2. Pásate ese archivo al otro dispositivo (por correo, WhatsApp, un pendrive…).
3. En el otro dispositivo, abre Mis Fallos, pulsa el **engranaje**, luego **Pasar a otro dispositivo / copia de seguridad** y después **Importar en este dispositivo**, y elige el archivo.

Solo se añaden las preguntas que no tengas ya, así que no se duplica nada.

## Cosas importantes

- **Haz una copia de vez en cuando.** Si borras los datos del navegador, cambias de móvil o desinstalas el navegador, tus fallos se borran. Guarda una copia con **Exportar desde este dispositivo** (en el engranaje, dentro de **Pasar a otro dispositivo / copia de seguridad**).
- **La inteligencia artificial puede equivocarse.** Úsala para estudiar, pero si una respuesta no te cuadra, la referencia es la DGT, tu app de test o tu profesor de autoescuela.
- **Tu información es solo tuya.** Tus fallos y tu clave se guardan únicamente en tu dispositivo. Nadie más puede verlos. Las capturas solo se envían a la inteligencia artificial cuando le pides una explicación.
- Esta aplicación no pertenece a la DGT ni a ninguna autoescuela.

## Preguntas frecuentes

**¿Cuesta algo?**
No. La aplicación es gratuita y la clave de Gemini también.

**¿Necesito internet?**
Para abrir la aplicación y para las explicaciones con inteligencia artificial, sí.

**He abierto el enlace en otro móvil y no salen mis fallos.**
Es normal: cada dispositivo guarda los suyos. Pásalos como se explica en el apartado "Usarla en el móvil y en el ordenador a la vez".

**Me dice que no tengo cuota o que espere.**
Has llegado al límite gratuito de Gemini por hoy. Vuelve a estar disponible al día siguiente (sobre las 9 de la mañana en España). Mientras tanto puedes practicar y jugar con normalidad.

---

## Para quien quiera su propia copia

Esta parte es solo para quien tenga algo de experiencia con GitHub. Para usar la aplicación no hace falta.

**Publicarla en tu propia cuenta de GitHub:**

1. Haz un *fork* de este repositorio.
2. En tu copia, ve a **Settings → Pages**.
3. En **Branch**, elige `main` y la carpeta `/ (root)`, y pulsa **Save**.
4. En un par de minutos tendrás tu enlace: `https://tu-usuario.github.io/misFallos_Teorico/`.

**Usarla en tu ordenador sin internet para abrirla:**

Descarga el repositorio (**Code → Download ZIP**), descomprímelo y, dentro de la carpeta, ejecuta:

```bash
python3 -m http.server 8000
```

Después abre `http://localhost:8000` en el navegador.

**Otras claves opcionales:** en Ajustes también se pueden poner claves gratuitas de [Groq](https://console.groq.com/keys) y [OpenRouter](https://openrouter.ai/keys) para pedir una segunda opinión cuando no te convence una respuesta.

**Cómo está hecha:** HTML, CSS y JavaScript, sin frameworks ni servidor propio. Los datos se guardan en el navegador (IndexedDB y localStorage). Usa [Tesseract.js](https://github.com/naptha/tesseract.js) para leer el texto de las capturas.

```
index.html          Estructura de la página
css/estilos.css     Estilos
js/senales.js       Dibujos de las señales de los juegos
js/preguntas.js     Banco de preguntas de los juegos
js/app.js           Lógica de la aplicación
icons/              Logo e iconos
```

No subas al repositorio los archivos que exportes desde la aplicación (`mis-fallos-….json`): contienen tus datos y pueden incluir tus claves.
