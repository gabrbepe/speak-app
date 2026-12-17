import json, re, sys
sents = json.load(open(sys.argv[1]))
words = set()
for s in sents:
    for w in re.findall(r"[a-z']+", s["en"].lower()):
        words.add(w)
lex = {}
for line in open(sys.argv[2], encoding="utf-8"):
    parts = line.split("#")[0].split()
    if not parts: continue
    head = re.sub(r"\(\d+\)$", "", parts[0])
    if head in words:
        lex.setdefault(head, []).append(parts[1:])
missing = sorted(words - set(lex))
if missing: print("MISSING", missing, file=sys.stderr); sys.exit(1)
json.dump({"sentences": sents, "lexicon": lex}, open(sys.argv[3], "w"), ensure_ascii=False)
print(len(lex), "words")
