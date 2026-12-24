#!/bin/sh
# Domovapp Server от командния ред. Без нищо отзад показва командите.
exec "@LIB@/node" --disable-warning=ExperimentalWarning "@LIB@/server/host.ts" "$@"
