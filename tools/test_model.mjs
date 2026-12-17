import { AutoProcessor, AutoModelForCTC, env } from '@huggingface/transformers';
env.allowRemoteModels = false; env.localModelPath = './models/';
import { arpaToCanon, foldIpa, scoreSentence } from '../site/scoring.js';
import fs from 'fs';
const MODEL = 'robg/speako-phoneme-recognizer';
const vocab = JSON.parse(fs.readFileSync('./models/'+MODEL+'/vocab.json','utf8'));
console.log('vocab', Object.keys(vocab).join(' '));
const id2 = Object.fromEntries(Object.entries(vocab).map(([k, v]) => [v, k]));
let t0 = Date.now();
const proc = await AutoProcessor.from_pretrained(MODEL);
const model = await AutoModelForCTC.from_pretrained(MODEL, { dtype: 'q8' });
console.log('load ms', Date.now() - t0);
const buf = fs.readFileSync(process.argv[2]);
const audio = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
t0 = Date.now();
const inputs = await proc(audio); console.log('inputs', Object.keys(inputs));
const { logits } = await model(inputs);
console.log('infer ms', Date.now() - t0, 'audio s', audio.length / 16000, logits.dims);
const [, T, V] = logits.dims; const d = logits.data; const ids = []; let prev = -1;
for (let t = 0; t < T; t++) { let b = 0, bv = -Infinity; for (let v = 0; v < V; v++) { if (d[t * V + v] > bv) { bv = d[t * V + v]; b = v; } } if (b !== prev) ids.push(b); prev = b; }
const raw = ids.map((i) => id2[i]); console.log('raw', raw.join(' '));
const SKIP = new Set(['[PAD]', '[UNK]', '|', ' ', '']);
const got = raw.filter((t) => t && !SKIP.has(t)).map(foldIpa).filter(Boolean);
const lex = Object.create(null);
for (const line of fs.readFileSync('cmudict.dict', 'utf8').split('\n')) {
  const p = line.split('#')[0].trim().split(/\s+/); if (p.length < 2) continue;
  const h = p[0].replace(/\(\d+\)$/, ''); (lex[h] ??= []).push(p.slice(1));
}
const words = process.argv[3].toLowerCase().match(/[a-z']+/g).map((t) => ({ text: t, variants: lex[t].map(arpaToCanon) }));
const r = scoreSentence(words, got); console.log('SCORE', r.score);
for (const w of r.words) console.log(w.text.padEnd(10), w.level.padEnd(6), w.score.toFixed(2), w.expected.join(''), '|', w.heard.join(''));
