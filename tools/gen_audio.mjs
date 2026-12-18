// Pre-generates natural voice audio (Kokoro, Apache-2.0) for every sentence and word in content.json.
// Usage: node tools/gen_audio.mjs <site_dir>
import { KokoroTTS } from 'kokoro-js';
import { env } from '../node_modules/kokoro-js/node_modules/@huggingface/transformers/dist/transformers.node.mjs';
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { execFileSync } from 'child_process';
env.allowRemoteModels = false; env.localModelPath = path.resolve('models') + '/';
const site = process.argv[2];
const VOICE = process.env.VOICE || 'af_heart';
const contentPath = path.join(site, 'content.json');
const content = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
const outDir = path.join(site, 'audio'); fs.mkdirSync(outDir, { recursive: true });
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32' });
const id = (t) => crypto.createHash('sha1').update(VOICE + '|' + t).digest('hex').slice(0, 12);
async function make(text) {
  const name = id(text) + '.mp3', out = path.join(outDir, name);
  if (!fs.existsSync(out)) {
    const audio = await tts.generate(text, { voice: VOICE, speed: 0.95 });
    const wav = out.replace(/\.mp3$/, '.wav'); await audio.save(wav);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.15', '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '64k', out]);
    fs.unlinkSync(wav);
  }
  return 'audio/' + name;
}
content.audio = content.audio || { voice: VOICE, sentences: {}, words: {} };
for (const s of content.sentences) content.audio.sentences[s.en] = await make(s.en);
const words = new Set(content.sentences.flatMap((s) => s.en.toLowerCase().match(/[a-z']+/g)));
for (const w of words) content.audio.words[w] = await make(w);
fs.writeFileSync(contentPath, JSON.stringify(content));
console.log('sentences', content.sentences.length, 'words', words.size, 'files', fs.readdirSync(outDir).length);
