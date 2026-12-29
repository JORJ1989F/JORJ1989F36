#!/bin/bash
# tools/lookdev.sh <outdir> name=query ...   renders studio shots of models
cd "$(dirname "$0")/.." && npx esbuild lookdev/main.js --bundle --format=esm --loader:.json=json --outfile=/tmp/ld.js --log-level=error || exit 1
python3 -I -c "
js=open('/tmp/ld.js').read().replace('</script','<\\\\/script')
open('/tmp/lookdev.html','w').write('<!DOCTYPE html><meta charset=utf-8><style>body{margin:0;background:#222;overflow:hidden}canvas{width:100vw;height:100vh;display:block}</style><canvas id=v></canvas><script type=module>'+js+'</script>')"
out=$1; shift; timeout ${T:-280} python3 -I tools/shoot.py /tmp/lookdev.html $out "$@" 2>&1 | grep -v "agent-proxy\|accounts.google\|llowed\|README\|GPU stall\|^Use \|^If a host" | cut -c1-600
