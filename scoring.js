// Pronunciation scoring: compares expected phonemes (from the CMU dictionary)
// with phonemes recognized by the on-device model. Pure functions, no DOM.

// ARPAbet -> canonical symbol (TIMIT 39-class folding, IPA spelling)
const ARPA = {
  AA: 'ɑ', AO: 'ɑ', AE: 'æ', AH: 'ʌ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ',
  EY: 'eɪ', IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u',
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k',
  L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'ɹ', S: 's', SH: 'ʃ', T: 't',
  TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʃ',
};

// Recognized IPA variants -> canonical symbol
const IPA_FOLD = {
  'ɔ': 'ɑ', 'a': 'ɑ', 'ə': 'ʌ', 'ɚ': 'ɝ', 'ər': 'ɝ', 'r': 'ɹ', 'g': 'ɡ', 'ʒ': 'ʃ',
  'ɨ': 'ɪ', 'ʉ': 'u', 'e': 'eɪ', 'o': 'oʊ', 'ɫ': 'l', 'ɦ': 'h', 'ʔ': null,
  'ŋ̍': 'ŋ', 'ʤ': 'dʒ', 'ʧ': 'tʃ', 'n̩': 'n', 'm̩': 'm', 'l̩': 'l', 'ɝ': 'ɝ',
};

const VOWELS = new Set(['ɑ', 'æ', 'ʌ', 'aʊ', 'aɪ', 'ɛ', 'ɝ', 'eɪ', 'ɪ', 'i', 'oʊ', 'ɔɪ', 'ʊ', 'u']);
const FUNCTION_WORDS = new Set(['a', 'an', 'and', 'the', 'to', 'of', 'for', 'at', 'in', 'on', 'is', 'are', 'was',
  'can', 'could', 'would', 'do', 'does', 'you', 'your', 'i', "i'd", "i'm", 'me', 'my', 'we', 'he', 'she', 'it',
  'that', 'this', 'what', 'but', 'or', 'as', 'have', 'has', 'him', 'her', 'them', 'some', 'from', 'with']);

export function arpaToCanon(arpa) {
  return arpa.map((p) => ARPA[p.replace(/\d/g, '')]).filter(Boolean);
}

export function foldIpa(sym) {
  if (sym in IPA_FOLD) return IPA_FOLD[sym];
  return sym;
}

// Symbols a learner should not be penalized for (flap = American t/d)
const EQUIV = { 'ɾ': ['t', 'd'] };
// Pairs that are "close": shown as "casi" (half credit)
const CLOSE = [
  ['i', 'ɪ'], ['u', 'ʊ'], ['ɑ', 'ʌ'], ['æ', 'ɛ'], ['æ', 'ʌ'], ['ɝ', 'ʌ'],
  ['s', 'z'], ['eɪ', 'ɛ'], ['oʊ', 'ɑ'], ['n', 'ŋ'], ['ʌ', 'ɪ'],
];
const closeSet = new Set(CLOSE.flatMap(([a, b]) => [a + '|' + b, b + '|' + a]));

function subCost(exp, got) {
  if (exp === got) return 0;
  if (EQUIV[got] && EQUIV[got].includes(exp)) return 0;
  if (closeSet.has(exp + '|' + got)) return 0.5;
  return 1;
}

// Global alignment (Needleman-Wunsch). Returns list of ops:
// {type:'match'|'close'|'sub'|'del'|'ins', exp, got, ei, gi}
export function align(expected, got) {
  const n = expected.length, m = got.length;
  const INS = 0.8, DEL = 1;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i++) D[i][0] = i * DEL;
  for (let j = 1; j <= m; j++) D[0][j] = j * INS;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      D[i][j] = Math.min(
        D[i - 1][j - 1] + subCost(expected[i - 1], got[j - 1]),
        D[i - 1][j] + DEL,
        D[i][j - 1] + INS,
      );
    }
  }
  const ops = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const c = subCost(expected[i - 1], got[j - 1]);
      if (Math.abs(D[i][j] - (D[i - 1][j - 1] + c)) < 1e-9) {
        ops.push({ type: c === 0 ? 'match' : c < 1 ? 'close' : 'sub', exp: expected[i - 1], got: got[j - 1], ei: i - 1, gi: j - 1 });
        i--; j--; continue;
      }
    }
    if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + DEL)) < 1e-9) {
      ops.push({ type: 'del', exp: expected[i - 1], ei: i - 1 }); i--; continue;
    }
    ops.push({ type: 'ins', got: got[j - 1], gi: j - 1, ei: i }); j--;
  }
  return { ops: ops.reverse(), cost: D[n][m] };
}

// words: [{text, variants: [[canon...], ...]}]; got: [canon...]
export function scoreSentence(words, got) {
  // 1) align the whole sentence with each word's first variant
  const flat = [], owner = [];
  words.forEach((w, wi) => w.variants[0].forEach((p) => { flat.push(p); owner.push(wi); }));
  const { ops } = align(flat, got);

  // 2) find the recognized span for each word
  const spans = words.map(() => ({ lo: Infinity, hi: -1 }));
  let lastWord = 0;
  for (const op of ops) {
    if (op.type === 'ins') {
      // insertion belongs to the word that follows (epenthesis) or the previous one
      const wi = op.ei < owner.length ? owner[op.ei] : lastWord;
      const s = spans[wi]; s.lo = Math.min(s.lo, op.gi); s.hi = Math.max(s.hi, op.gi);
      continue;
    }
    const wi = owner[op.ei]; lastWord = wi;
    if (op.gi !== undefined) { const s = spans[wi]; s.lo = Math.min(s.lo, op.gi); s.hi = Math.max(s.hi, op.gi); }
  }

  // 3) per word, pick the dictionary variant that fits best and score it
  const results = words.map((w, wi) => {
    const s = spans[wi];
    const seg = s.hi >= 0 ? got.slice(s.lo, s.hi + 1) : [];
    let best = null;
    for (const v of w.variants) {
      const a = align(v, seg);
      if (!best || a.cost < best.cost) best = { ...a, variant: v };
    }
    const fn = FUNCTION_WORDS.has(w.text.toLowerCase());
    const next = words[wi + 1];
    for (const op of best.ops) {
      // function words are naturally reduced in connected speech
      if (fn && op.type !== 'match' && op.type !== 'ins') {
        if (op.exp && VOWELS.has(op.exp) && (op.type === 'del' || VOWELS.has(op.got))) op.type = 'match';
        else if (op.type === 'del' && op.ei === best.variant.length - 1) op.type = 'close';
      }
      // assimilation: "what you" -> "wha-chu", "did you" -> "di-ju"
      if (next && next.variants[0][0] === 'j' && op.ei === best.variant.length - 1 &&
          ((op.exp === 't' && op.got === 'tʃ') || (op.exp === 'd' && op.got === 'dʒ'))) op.type = 'match';
    }
    let credit = 0;
    const issues = [];
    for (const op of best.ops) {
      if (op.type === 'match') credit += 1;
      else if (op.type === 'close') { credit += 0.5; issues.push(op); }
      else if (op.type === 'sub' || op.type === 'del') issues.push(op);
      else if (op.type === 'ins') issues.push(op);
    }
    const insPenalty = best.ops.filter((o) => o.type === 'ins').length * 0.5;
    const score = Math.max(0, (credit - insPenalty) / best.variant.length);
    const hard = issues.filter((o) => o.type !== 'close').length;
    const level = score < 0.6 || hard >= 2 ? 'bad' : (score >= 0.85 && hard === 0 ? 'good' : 'close');
    return { text: w.text, expected: best.variant, heard: seg, score, level, issues };
  });
  const total = results.reduce((a, r) => a + r.score * r.expected.length, 0) /
    Math.max(1, results.reduce((a, r) => a + r.expected.length, 0));
  return { words: results, score: Math.round(total * 100) };
}

// Tips in Spanish for typical errors of Spanish speakers
const TIPS = {
  'θ': 'Pon la punta de la lengua entre los dientes y deja salir el aire, sin golpe. Como la "z" de España.',
  'ð': 'Lengua entre los dientes, como en "think", pero con la voz encendida (vibra): "this", "the".',
  'ɪ': 'Vocal corta y relajada, entre "i" y "e". "ship" no es "sheep".',
  'i': 'Vocal larga y tensa: estira los labios como sonriendo. "sheep", "leave".',
  'v': 'Los dientes de arriba tocan el labio de abajo y el sonido vibra. No juntes los labios como en la "b".',
  'z': 'Es una "s" con zumbido, como una abeja: "is", "please".',
  'æ': 'Abre bien la boca, un sonido entre "a" y "e": "cat", "that".',
  'ʌ': 'Una "a" corta y relajada, con la boca poco abierta: "but", "cup".',
  'ʃ': 'Como cuando pides silencio: "shh". "she", "usually".',
  'dʒ': 'Como una "ye" fuerte, con la lengua tocando el paladar: "just", "job".',
  'tʃ': 'Como la "ch" española, pero más explosiva: "check".',
  'h': 'Solo aire suave desde la garganta, sin raspar como la "j" española.',
  'ɹ': 'La "r" inglesa no vibra: lleva la lengua hacia atrás sin tocar el paladar.',
  'ʊ': 'Vocal corta y relajada, labios poco redondos: "could", "book".',
  'u': 'Vocal larga, labios bien redondos: "you", "to".',
  'ɝ': 'Una "er" con la lengua hacia atrás, sin vibrar: "work", "thirty".',
  'ŋ': 'La "n" se hace atrás, con la lengua en el fondo: "living", "thing".',
  'w': 'Labios redondos como para decir "u" y luego abre: "we", "work".',
  'j': 'Una "i" rápida y suave, no "ll": "you", "usually".',
};

export function tipFor(issue, wordIndexInfo) {
  if (issue.type === 'ins' && issue.got === 'ɛ' || issue.type === 'ins' && issue.got === 'ʌ') {
    if (wordIndexInfo && /^s[ptkmnlw]/.test(wordIndexInfo.text.toLowerCase()))
      return 'No agregues una "e" antes de la "s": se dice "speak", no "espeak".';
    return 'Sobró una vocal. Intenta no agregar sonidos entre consonantes.';
  }
  if (issue.type === 'ins') return `Sobró el sonido /${issue.got}/. Di solo los sonidos de la palabra.`;
  if (issue.type === 'del') {
    const last = wordIndexInfo && issue.ei === wordIndexInfo.expected.length - 1;
    if (last) return 'No te comas el sonido final de la palabra; termina la consonante.';
    return (TIPS[issue.exp] ? TIPS[issue.exp] + ' ' : '') + 'Este sonido no se escuchó.';
  }
  return TIPS[issue.exp] || `Esperábamos /${issue.exp}/ y escuchamos /${issue.got}/.`;
}
