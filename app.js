import { env, AutoProcessor, AutoModelForCTC } from './vendor/transformers.min.js';
import { arpaToCanon, foldIpa, scoreSentence, tipFor } from './scoring.js';

const MODEL = 'robg/speako-phoneme-recognizer';
const SKIP = new Set(['[PAD]', '[UNK]', '|', ' ', '<s>', '</s>', '<pad>', '<unk>', '']);

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/', location.href).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

const $ = (id) => document.getElementById(id);
const state = { idx: 0, content: null, processor: null, model: null, id2tok: null, rec: null, chunks: [], myAudioUrl: null, rate: 1, result: null };

function setStatus(text, kind = '') {
  const el = $('status'); el.textContent = text; el.dataset.kind = kind;
}
function diag(k, v) { state.diag = { ...(state.diag || {}), [k]: v }; renderDiag(); }
function renderDiag() {
  const d = state.diag || {};
  $('diag').textContent = Object.entries(d).map(([k, v]) => `${k}: ${v}`).join('\n');
}

// ---------- content ----------
async function loadContent() {
  state.content = await (await fetch('./content.json')).json();
  renderSentence();
}
function wordsFor(en) {
  return en.toLowerCase().match(/[a-z']+/g).map((t) => ({ text: t, variants: state.content.lexicon[t].map(arpaToCanon) }));
}
function renderSentence() {
  const s = state.content.sentences[state.idx];
  $('topic').textContent = `${s.topic} · Frase ${state.idx + 1} de ${state.content.sentences.length}`;
  $('es').textContent = s.es;
  const p = $('en'); p.replaceChildren();
  s.en.split(' ').forEach((w, i) => { if (i) p.append(' '); const sp = document.createElement('span'); sp.textContent = w; p.append(sp); });
  $('score').textContent = '';
  $('legend').hidden = true;
  $('detail').hidden = true;
  $('mine').disabled = !state.myAudioUrl;
  state.result = null;
}

// ---------- model ----------
async function loadModel() {
  const t0 = performance.now();
  const files = {};
  const progress = (p) => {
    if (p.status === 'progress' && p.total) {
      files[p.file] = [p.loaded, p.total];
      const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
      setStatus(`Descargando el motor (solo la primera vez): ${Math.round((l / t) * 100)}% de ${Math.round(t / 1e6)} MB`);
    }
  };
  try {
    setStatus('Preparando el motor…');
    const vocab = await (await fetch(`https://huggingface.co/${MODEL}/resolve/main/vocab.json`)).json();
    state.id2tok = Object.fromEntries(Object.entries(vocab).map(([k, v]) => [v, k]));
    state.processor = await AutoProcessor.from_pretrained(MODEL, { progress_callback: progress });
    state.model = await AutoModelForCTC.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progress });
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    diag('Carga del motor', `${secs} s`);
    diag('Hilos', env.backends.onnx.wasm.numThreads);
    setStatus('Motor listo. Escucha la frase y luego grábate.', 'ok');
    $('rec').disabled = false;
  } catch (e) {
    console.error(e);
    setStatus('No se pudo cargar el motor: ' + (e.message || e), 'err');
    diag('Error', String(e.stack || e).slice(0, 400));
  }
}

// ---------- audio ----------
async function toMono16k(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const audio = await ctx.decodeAudioData(buf);
  ctx.close();
  const len = Math.ceil(audio.duration * 16000);
  const off = new OfflineAudioContext(1, len, 16000);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return trimSilence(out.getChannelData(0));
}
function trimSilence(x) {
  const win = 320; let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const thr = Math.max(0.01, peak * 0.08);
  let a = 0, b = x.length;
  while (a < x.length - win) { let e = 0; for (let i = a; i < a + win; i++) e = Math.max(e, Math.abs(x[i])); if (e > thr) break; a += win; }
  while (b > a + win) { let e = 0; for (let i = b - win; i < b; i++) e = Math.max(e, Math.abs(x[i])); if (e > thr) break; b -= win; }
  return x.slice(Math.max(0, a - 3200), Math.min(x.length, b + 3200));
}

async function toggleRecord() {
  if (state.rec && state.rec.state === 'recording') { state.rec.stop(); return; }
  try {
    speechSynthesis.cancel();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    state.chunks = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && state.chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      $('rec').classList.remove('on'); $('recLabel').textContent = 'Grabar';
      const blob = new Blob(state.chunks, { type: rec.mimeType });
      if (state.myAudioUrl) URL.revokeObjectURL(state.myAudioUrl);
      state.myAudioUrl = URL.createObjectURL(blob);
      $('mine').disabled = false;
      await analyze(blob);
    };
    rec.start();
    state.rec = rec;
    $('rec').classList.add('on'); $('recLabel').textContent = 'Toca para terminar';
    setStatus('Grabando… lee la frase en voz alta.');
  } catch (e) {
    setStatus('No hay acceso al micrófono. Revisa los permisos del navegador.', 'err');
  }
}

async function analyze(blob) {
  setStatus('Analizando tu pronunciación…');
  $('rec').disabled = true;
  try {
    const audio = await toMono16k(blob);
    const t0 = performance.now();
    const inputs = await state.processor(audio);
    const { logits } = await state.model(inputs);
    const ms = Math.round(performance.now() - t0);
    const [, T, V] = logits.dims; const data = logits.data;
    const ids = [];
    let prev = -1;
    for (let t = 0; t < T; t++) {
      let best = 0, bv = -Infinity;
      for (let v = 0; v < V; v++) { const x = data[t * V + v]; if (x > bv) { bv = x; best = v; } }
      if (best !== prev) ids.push(best);
      prev = best;
    }
    const raw = ids.map((i) => state.id2tok[i]).filter((t) => t && !SKIP.has(t));
    const got = raw.map(foldIpa).filter(Boolean);
    const s = state.content.sentences[state.idx];
    const res = scoreSentence(wordsFor(s.en), got);
    state.result = res;
    diag('Duración del audio', `${(audio.length / 16000).toFixed(1)} s`);
    diag('Tiempo de análisis', `${ms} ms`);
    diag('Fonemas oídos', got.join(' '));
    renderResult(res);
    if (res.score < 35) setStatus('No reconocimos bien la frase. Léela completa, cerca del micrófono, e intenta de nuevo.', 'err');
    else setStatus(res.score >= 85 ? '¡Muy bien! Pasa a la siguiente o repite.' : 'Toca una palabra en color para ver cómo mejorarla.', 'ok');
  } catch (e) {
    console.error(e);
    setStatus('Error al analizar: ' + (e.message || e), 'err');
  }
  $('rec').disabled = false;
}

function renderResult(res) {
  $('score').textContent = res.score;
  $('legend').hidden = false;
  const spans = $('en').querySelectorAll('span');
  res.words.forEach((w, i) => {
    const sp = spans[i]; if (!sp) return;
    sp.className = 'w ' + w.level;
    sp.tabIndex = 0; sp.setAttribute('role', 'button');
    sp.onclick = () => showDetail(i);
    sp.onkeydown = (e) => { if (e.key === 'Enter') showDetail(i); };
  });
  const worst = res.words.map((w, i) => [w.score, i]).sort((a, b) => a[0] - b[0])[0];
  if (worst && worst[0] < 0.85) showDetail(worst[1]);
}

function showDetail(i) {
  const w = state.result.words[i];
  $('detail').hidden = false;
  $('dWord').textContent = w.text;
  $('dExp').textContent = '/' + w.expected.join(' ') + '/';
  $('dGot').textContent = w.heard.length ? '/' + w.heard.join(' ') + '/' : '(no se escuchó)';
  const issue = w.issues.find((x) => x.type === 'sub' || x.type === 'del') || w.issues.find((x) => x.type !== 'close') || w.issues[0];
  $('dTip').textContent = issue ? tipFor(issue, w) : 'Bien pronunciada.';
  $('detail').className = 'card detail ' + w.level;
}

// ---------- native voice ----------
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.startsWith('en-US'));
  return vs.find((v) => /premium|enhanced/i.test(v.name)) || vs.find((v) => /samantha|ava|allison/i.test(v.name)) || vs[0];
}
// Browsers drop an utterance that is queued right after cancel(), or one that
// gets garbage-collected while waiting; keep a reference and wait a moment.
let currentUtterance = null;
function speak(text, retried = false) {
  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (busy) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.rate = state.rate * 0.95;
  const v = pickVoice(); if (v && !retried) u.voice = v;
  let started = false;
  u.onstart = () => { started = true; };
  u.onerror = (e) => { if (!retried && e.error !== 'interrupted' && e.error !== 'canceled') speak(text, true); };
  currentUtterance = u;
  setTimeout(() => {
    speechSynthesis.resume();
    speechSynthesis.speak(u);
    // if nothing started, try once more with the default voice
    setTimeout(() => { if (!started && !retried && currentUtterance === u) speak(text, true); }, 1500);
  }, busy ? 150 : 0);
}
speechSynthesis.onvoiceschanged = () => pickVoice();

// Natural voice: audio pre-generated with Kokoro (open neural voice). Falls back to the phone's voice.
const player = new Audio();
player.preload = 'auto';
function playNatural(src, text) {
  speechSynthesis.cancel();
  if (!src) return speak(text);
  player.pause();
  player.src = src;
  player.preservesPitch = true;
  player.defaultPlaybackRate = state.rate;
  player.playbackRate = state.rate;
  player.play().catch(() => speak(text));
}

// ---------- wiring ----------
$('native').onclick = () => { const t = state.content.sentences[state.idx].en; playNatural(state.content.audio?.sentences?.[t], t); };
$('dPlay').onclick = () => { const w = $('dWord').textContent.toLowerCase().replace(/[^a-z']/g, ''); playNatural(state.content.audio?.words?.[w], w); };
$('mine').onclick = () => { if (state.myAudioUrl) new Audio(state.myAudioUrl).play(); };
$('rec').onclick = toggleRecord;
document.querySelectorAll('[data-rate]').forEach((b) => b.onclick = () => {
  state.rate = Number(b.dataset.rate);
  document.querySelectorAll('[data-rate]').forEach((x) => x.setAttribute('aria-pressed', x === b));
});
$('prev').onclick = () => { state.idx = (state.idx - 1 + state.content.sentences.length) % state.content.sentences.length; state.myAudioUrl = null; renderSentence(); };
$('next').onclick = () => { state.idx = (state.idx + 1) % state.content.sentences.length; state.myAudioUrl = null; renderSentence(); };
diag('Dispositivo', (navigator.userAgent.match(/\(([^)]*)\)/) || [, '?'])[1]);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
loadContent().then(loadModel);
