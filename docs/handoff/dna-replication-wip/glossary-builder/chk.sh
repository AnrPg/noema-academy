#!/bin/bash
# usage: chk.sh mod1 mod2 ...
S=/tmp/scratch/cur-dquo24-p2-protein-enzyme-mechanics-dna-phys-1q2n
cd /tmp/work/gl && python3 run.py $S "$@" || exit 1
cd /tmp/rel/noema-lite/skills/noema-pack-builder && python3 scripts/make_pack.py $S > /tmp/mkt.txt 2>&1
grep -E "WARN: glossary|glossary\.(cards|drill|acron|research)|ontology" /tmp/mkt.txt | grep -v "is not a card or a node" | cut -c1-230
echo "remaining coverage gaps: $(grep -c 'glossary.coverage' /tmp/mkt.txt)"
