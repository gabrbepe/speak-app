import { arpaToCanon, scoreSentence, tipFor } from '../site/scoring.js';
import fs from 'fs';
const c = JSON.parse(fs.readFileSync('site/content.json'));
function words(en){ return en.toLowerCase().match(/[a-z']+/g).map(t=>({text:t,variants:c.lexicon[t].map(arpaToCanon)})); }
const w = words("I'd like to make an appointment for this Thursday.");
const perfect = w.flatMap(x=>x.variants[0]);
let r = scoreSentence(w, perfect); console.log('perfect', r.score, r.words.map(x=>x.level).join(' '));
// Spanish-like errors: th->t in Thursday, this->dis
const bad = perfect.map((p,i)=>p).join(' ').replace('ð ɪ s','d i s').replace('θ ɝ','t ɝ').split(' ');
r = scoreSentence(w, bad); console.log('errors', r.score); for (const x of r.words) console.log(x.text, x.level, x.score.toFixed(2), x.issues.map(i=>i.type+':'+i.exp+'>'+(i.got||'-')).join(','), x.issues[0]?tipFor(x.issues[0],x):'');
const w2 = words("Could you speak a little more slowly, please?");
const ep = ['ɛ', ...w2.flatMap(x=>x.variants[0])];
const ep2 = w2.flatMap(x=>x.variants[0]); const k = ep2.indexOf('s'); ep2.splice(k,0,'ɛ');
r = scoreSentence(w2, ep2); for (const x of r.words) if (x.issues.length) console.log(x.text, x.level, x.issues.map(i=>i.type+':'+(i.exp||'')+'>'+(i.got||'-')).join(','), tipFor(x.issues[0],x));
