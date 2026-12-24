#!/bin/zsh
# dev/stage.grid.sh out cols "query" "query" ...   screenshots in two browsers at once, then one contact sheet
cd "$(dirname $0)/.."
out=$1; cols=$2; shift 2
a=(); b=(); f=(); i=0
for q in "$@"; do n="$out-$i"; ((i % 2)) && b+=($n "$q") || a+=($n "$q"); f+=(".shots/stage/$n.png"); ((i++)); done
node dev/stage.shot.mjs $a --w=1200 --h=675 & [[ ${#b} -gt 0 ]] && node dev/stage.shot.mjs $b --w=1200 --h=675 & wait
node dev/stage.sheet.mjs .shots/stage/$out.png $cols $f
