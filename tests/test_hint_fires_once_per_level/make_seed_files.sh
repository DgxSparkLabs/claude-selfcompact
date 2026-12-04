#!/usr/bin/env bash
# Usage: make_seed_files.sh <scratch repo>. Writes f1.txt, f2.txt, f3.txt: 90 lines of 12 random words each (about 2k tokens a file).
set -eu
cd "${1:?usage: make_seed_files.sh <scratch repo>}"
for i in 1 2 3; do
  python3 - "$i" <<'PY'
import random, sys
i = sys.argv[1]; r = random.Random(int(i)); w = ['alpha','bravo','delta','echo','kilo','lima','mike','sierra','tango','zulu']
open(f'f{i}.txt', 'w').write('\n'.join(' '.join(r.choice(w) for _ in range(12)) for _ in range(90)))
PY
done
ls -l f1.txt f2.txt f3.txt
