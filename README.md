# Speak

App personal para practicar pronunciación, speaking y listening en inglés, pensada para hispanohablantes.
Funciona en el navegador del iPhone y se instala en la pantalla de inicio. Todo el análisis de voz ocurre dentro del teléfono: no usa servicios pagos ni envía tu voz a ningún servidor.

## Estado
Prototipo del motor de pronunciación (paso 1 del plan).

## Cómo funciona el motor
- Modelo abierto de reconocimiento de fonemas [`robg/speako-phoneme-recognizer`](https://huggingface.co/robg/speako-phoneme-recognizer) (Apache-2.0), ejecutado con transformers.js en el dispositivo. Se descarga una vez (~355 MB) y queda guardado.
- La pronunciación esperada viene del diccionario fonético CMU (dominio público).
- `scoring.js` alinea lo esperado con lo escuchado y da puntaje por palabra y consejos en español.

## Estructura
- `index.html`, `app.js`, `scoring.js`: la app (sin paso de compilación).
- `content.json`: frases y diccionario fonético de esas frases (generado con `tools/build_lexicon.py`).
- `vendor/`: transformers.js y ONNX Runtime alojados aquí mismo.
- `audio/`: voz natural pregenerada con [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (Apache-2.0), voz `af_heart`, para cada frase y palabra (`tools/gen_audio.mjs`).
- `tools/`: generador de contenido, de audio y pruebas.
