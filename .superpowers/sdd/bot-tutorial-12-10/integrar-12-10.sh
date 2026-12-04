#!/bin/bash
# Integracao 12.10: tutorial do bot ponta a ponta no descartavel (bins PG18/Redis8 + backend real 3100).
B=/home/caminhao/tmp-lumen
L=/home/caminhao/coding/codeStage/Lumen
export LD_LIBRARY_PATH=$B/bins/usr/lib/x86_64-linux-gnu:/usr/lib/x86_64-linux-gnu
export DATABASE_URL="postgresql://lumen@127.0.0.1:5546/lumen"

bash $B/subir-11.sh || exit 1

cd $L/backend
npx prisma migrate deploy 2>&1 | tail -1
rm -f dist/tsconfig.build.tsbuildinfo
nice -n 19 npm run build 2>&1 | tail -1

env DATABASE_URL="$DATABASE_URL" \
  REDIS_URL="redis://127.0.0.1:6392" \
  PORT=3100 HOST=127.0.0.1 NODE_ENV=production \
  NODE_OPTIONS=--max-old-space-size=1536 \
  BILLING_ENABLED=true \
  ASAAS_API_KEY=dummy-key-para-o-gate \
  ASAAS_BASE_URL="http://127.0.0.1:9" ASAAS_TIMEOUT_MS=1500 \
  ASAAS_WEBHOOK_TOKEN=webhook-12-10 \
  nice -n 19 ionice -c3 node dist/main.js > $B/backend-12-10.log 2>&1 &
SRV=$!

for i in $(seq 1 30); do
  curl -sf http://127.0.0.1:3100/api/v1/billing/plans >/dev/null 2>&1 && break
  sleep 1
done
if ! ss -ltn | grep -q ':3100'; then echo "BACKEND-NAO-SUBIU"; tail -5 $B/backend-12-10.log; bash $B/descer-11.sh; exit 1; fi

RC=0
$B/bins/usr/bin/redis-cli -p 6392 flushall >/dev/null 2>&1 || true
nice -n 19 ionice -c3 env NODE_OPTIONS=--max-old-space-size=1536 node $B/integracao-12-10.mjs || RC=$?

kill $SRV 2>/dev/null || true
wait $SRV 2>/dev/null || true
bash $B/descer-11.sh
echo "integracao 12.10 rc=$RC"
exit $RC
