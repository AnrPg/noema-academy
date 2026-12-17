#!/bin/bash
# sync a work folder into its scratch copy (everything but sources/)
set -eu
W="$1"; S="/tmp/scratch/$(basename "$W")"
for x in chapters map media activities patches review subject.json sources.json; do
  [ -e "$W/$x" ] || continue
  rm -rf "${S:?}/${x:?}"; cp -r "$W/$x" "$S/"
done
[ -f "$W/glossary.json" ] && cp "$W/glossary.json" "$W/ontology.json" "$S/" 2>/dev/null || true
