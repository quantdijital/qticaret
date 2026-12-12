#!/usr/bin/env bash
# Runs the platform's nginx (infra/nginx) in a throwaway container with
# self-signed certificates and fake upstreams, and checks every host and
# route with curl. Needs only Docker; leaves nothing behind.
#
#   infra/nginx/test/test-nginx.sh            (QT_TEST_PREFIX=qt-nginxtest)
#
# Two nginx containers: one without a storefront domain (fallback
# storefronts at <code>-vitrin.<platform>), one with it (<code>.<storefront
# domain>); adr/0091, addendum 2026-12-02.
#
# What it cannot test: real DNS, real certificates, Cloudflare itself (a
# client at a "Cloudflare" address stands in), the Docker provisioner's
# containers (fake upstreams answer under their names).
set -euo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
P="${QT_TEST_PREFIX:-qt-nginxtest}"
NET="$P-net"
SUBNET="${QT_TEST_SUBNET:-172.31.240.0/24}"
BASE="${SUBNET%.*}"
NGINX_IMAGE="${NGINX_IMAGE:-nginx:1.28.0-alpine@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284}"
# Only for openssl (self-signed certificates)
TOOLS_IMAGE="${TOOLS_IMAGE:-docker:29.1.3-dind@sha256:173f284a4299164772a90f52b373e73e087583c0963f1334c9995f190ef6f3f5}"
D=platform.test
SD=vitrin.test
NGX="$BASE.20" NGX_SD="$BASE.21" CF="$BASE.50" WRITER="$BASE.51" VISITOR="$BASE.52" OTHER="$BASE.53"

work=$(mktemp -d)
cleanup() {
  docker rm -f "$P-nginx" "$P-nginx-sd" "$P-backend" "$P-backend2" "$P-web" "$P-cp" "$P-s3" "$P-cf" "$P-writer" "$P-visitor" "$P-other" > /dev/null 2>&1 || true
  docker network rm "$NET" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# --- the host's side: certificates, maps, allow list, static builds ---
mkdir -p "$work/cfg/tls" "$work/web/panel/assets" "$work/web/cp-panel/assets" "$work/acme" "$work/up"
docker run --rm -v "$work/cfg/tls:/t" --entrypoint sh "$TOOLS_IMAGE" -c "
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=$D -keyout /t/platform.key -out /t/platform.crt \
    -addext 'subjectAltName=DNS:$D,DNS:*.$D' 2> /dev/null
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=$SD -keyout /t/storefront.key -out /t/storefront.crt \
    -addext 'subjectAltName=DNS:$SD,DNS:*.$SD' 2> /dev/null
  chmod 0644 /t/*.key"
printf 'own-shop.test 100001;\nwww.own-shop.test 100001;\n' > "$work/cfg/domains.map"
# primary.map is keyed by the shop's code (the host carries it), domains.map by its number
printf 'shop-four own-four.test;\n' > "$work/cfg/primary.map"
printf 'allow %s;\n' "$VISITOR" > "$work/cfg/cp-allow.conf"
echo PANEL-INDEX > "$work/web/panel/index.html"
echo 'console.log(1)' > "$work/web/panel/assets/a.js"
echo CP-INDEX > "$work/web/cp-panel/index.html"
echo 'console.log(2)' > "$work/web/cp-panel/assets/c.js"
# "Cloudflare" is the test client at $CF; "the platform network" is $WRITER
printf 'set_real_ip_from %s/32;\n' "$CF" > "$work/realip.conf"
printf '%s 1;\n%s 1;\n' "$WRITER" "$OTHER" > "$work/writers.conf"
printf '%s 1;\n' "$OTHER" > "$work/admins.conf"

# --- fake upstreams: each answers its own name and echoes what nginx sent ---
cat > "$work/up/echo.conf" << 'EOF'
server {
    listen 9000; listen 8000; listen 9100; listen 8333;
    client_max_body_size 100m;
    location / {
        add_header X-Echo-XFF "$http_x_forwarded_for" always;
        add_header X-Echo-Real "$http_x_real_ip" always;
        add_header X-Echo-CF "$http_cf_connecting_ip" always;
        add_header X-Echo-Qt-Ip "$http_x_qt_client_ip" always;
        add_header X-Echo-Proto "$http_x_forwarded_proto" always;
        add_header X-Echo-Host "$host" always;
        add_header Content-Security-Policy "upstream-own" always;
        return 200 "UPSTREAM $hostname $request_method $request_uri\n";
    }
}
EOF
docker network create --subnet "$SUBNET" "$NET" > /dev/null
# up <name> <alias>...: the provisioner's aliases (docker/names.ts): by number
# (s<no>.<zone>, s<no>-web.<zone>) and by code (<code>.k.<zone>, <code>.v.<zone>)
up() {
  local name=$1 aliases=()
  shift
  for alias in "$@"; do aliases+=(--network-alias "$alias"); done
  docker run -d --name "$P-$name" --hostname "$name" --network "$NET" "${aliases[@]}" \
    -v "$work/up/echo.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX_IMAGE" > /dev/null
}
# shop-a is Mağaza No 100001; another shop's code is s100001 (shaped like shop-a's numbered label)
up backend s100001.tenants.internal shop-a.k.tenants.internal shop-four.k.tenants.internal
up backend2 s100001.k.tenants.internal
up web s100001-web.tenants.internal shop-a.v.tenants.internal shop-four.v.tenants.internal
up cp control-plane
up s3 seaweedfs

# edge <name> <address> <storefront domain>: the platform's nginx as compose runs it
edge() {
  docker run -d --name "$P-$1" --network "$NET" --ip "$2" \
    -e QT_DOMAIN=$D -e QT_CP_HOST=cp.$D -e QT_TENANT_ZONE=tenants.internal -e "QT_STOREFRONT_DOMAIN=$3" \
    -e 'NGINX_ENVSUBST_FILTER=^QT_' \
    -v "$here/nginx.conf:/etc/nginx/nginx.conf:ro" \
    -v "$here/templates:/etc/nginx/templates:ro" -v "$here/snippets:/etc/nginx/qt:ro" \
    -v "$here/entrypoint/40-qt-storefront-domain.sh:/docker-entrypoint.d/40-qt-storefront-domain.sh:ro" \
    -v "$work/realip.conf:/etc/nginx/qt/realip-cloudflare.conf:ro" \
    -v "$work/writers.conf:/etc/nginx/qt/files-writers.conf:ro" \
    -v "$work/admins.conf:/etc/nginx/qt/files-admins.conf:ro" \
    -v "$here/errors:/etc/nginx/qt-errors:ro" -v "$work/cfg:/etc/qticaret/nginx:ro" \
    -v "$work/web:/srv/web:ro" -v "$work/acme:/var/www/acme:ro" \
    --read-only --tmpfs /etc/nginx/conf.d --tmpfs /var/cache/nginx --tmpfs /var/run --tmpfs /tmp \
    --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add SETUID --cap-add SETGID --cap-add NET_BIND_SERVICE \
    "$NGINX_IMAGE" > /dev/null
}
edge nginx "$NGX" ""
edge nginx-sd "$NGX_SD" "$SD"
for name in cf writer visitor other; do
  ip=$CF
  case $name in writer) ip=$WRITER ;; visitor) ip=$VISITOR ;; other) ip=$OTHER ;; esac
  docker run -d --name "$P-$name" --network "$NET" --ip "$ip" --entrypoint sleep "$NGINX_IMAGE" 600 > /dev/null
done
sleep 2
for name in nginx nginx-sd; do
  if [ "$(docker inspect -f '{{.State.Running}}' "$P-$name")" != true ]; then
    docker logs "$P-$name" 2>&1 | tail -20
    echo "$name did not start" >&2
    exit 1
  fi
done

# shop-a's panel and its fallback storefront under the platform's domain
PA=shop-a.$D SA=shop-a-vitrin.$D
pass=0 fail=0
# req <client> <host> <path> [curl args...]: prints "status" then headers and body into
# files; to the nginx without a storefront domain unless EDGE names the other
req() {
  local client=$1 host=$2 path=$3 scheme=https port=443 edge=${EDGE:-$NGX}
  shift 3
  if [ "${1:-}" = http ]; then scheme=http port=80; shift; fi
  docker exec "$P-$client" sh -c 'h=$0 p=$1 n=$2 s=$3 u=$4; shift 4; : > /tmp/b; : > /tmp/h
    curl -sk -m 10 -o /tmp/b -D /tmp/h -w "%{http_code}" --resolve "$h:$p:$n" "$s://$h:$p$u" "$@" 2> /dev/null; echo " $?"' \
    "$host" "$port" "$edge" "$scheme" "$path" "$@" || true
}
hdr() { docker exec "$P-$1" sh -c "grep -i '^$2:' /tmp/h | head -1 | cut -d' ' -f2- | tr -d '\r'"; }
body() { docker exec "$P-$1" cat /tmp/b; }
# 444 closes the connection: curl 52 over HTTP/1.1, 92 (stream reset) over HTTP/2
check() {
  local desc=$1 got=$2 want=$3
  # shellcheck disable=SC2053 # $want is a glob on purpose
  if [[ "$got" == $want ]]; then
    pass=$((pass + 1))
    echo "ok    $desc"
  else
    fail=$((fail + 1))
    echo "FAIL  $desc: got [$got], want [$want]"
  fi
}

echo "--- names nobody claims"
check "unknown name over https: no handshake" "$(req visitor unknown.example /)" "000 35"
check "unknown name over http: closed (444)" "$(req visitor unknown.example / http)" "000 52"
check "platform name over http: 301" "$(req visitor $PA /x http)" "301 0"

echo "--- a shop's panel"
check "panel page" "$(req visitor $PA /)" "200 0"
check "panel page is the build" "$(body visitor)" "PANEL-INDEX"
check "panel CSP" "$(hdr visitor content-security-policy)" "*challenges.cloudflare.com*frame-ancestors 'none'"
check "panel frame-src: its fallback storefront, no own domain" "$(hdr visitor content-security-policy)" "*https://$SA ; worker-src*"
check "panel X-Frame-Options" "$(hdr visitor x-frame-options)" "DENY"
check "panel Referrer-Policy" "$(hdr visitor referrer-policy)" "no-referrer"
check "panel HSTS" "$(hdr visitor strict-transport-security)" "max-age=31536000"
# The chat's dictation: the panel alone may use the microphone and compile WebAssembly (Whisper)
check "panel microphone: its own origin" "$(hdr visitor permissions-policy)" "*microphone=(self)*"
check "panel CSP compiles WebAssembly" "$(hdr visitor content-security-policy)" "*script-src 'self' https://challenges.cloudflare.com 'wasm-unsafe-eval';*"
check "panel CSP names no model host" "$(hdr visitor content-security-policy | grep -c 'hf.co\|huggingface')" "0"
PANEL_SEC="$(hdr visitor strict-transport-security)|$(hdr visitor x-frame-options)|$(hdr visitor cross-origin-opener-policy)|$(hdr visitor x-content-type-options)|$(hdr visitor referrer-policy)"
check "panel deep link is the page" "$(req visitor $PA /urunler/123) $(body visitor)" "200 0 PANEL-INDEX"
check "the shop's internal sign-in is never proxied (adr/0094 Ek 2026-12-11b)" "$(req visitor $PA /internal/control-plane/app-sign-in) $(body visitor)" "200 0 PANEL-INDEX"
check "panel's /storefront is no /store call" "$(req visitor $PA /storefront/menus) $(body visitor)" "200 0 PANEL-INDEX"
check "panel assets cached" "$(req visitor $PA /assets/a.js) $(hdr visitor cache-control)" "200 0 public, max-age=31536000, immutable"
for path in /admin/products /auth/user/emailpass /store/products /static/x.png /health /google/callback /hooks/paytr /.well-known/security.txt; do
  check "panel $path goes to the backend" "$(req visitor $PA "$path") $(body visitor)" "200 0 UPSTREAM backend *"
done
req visitor $PA /admin/x -H "X-Forwarded-For: 6.6.6.6" -H "CF-Connecting-IP: 198.51.100.9" -H "X-Qt-Client-Ip: 6.6.6.6" > /dev/null
check "direct visitor: XFF is the connection, spoofed ones dropped" "$(hdr visitor x-echo-xff)" "$VISITOR"
check "direct visitor: CF-Connecting-IP not passed on" "$(hdr visitor x-echo-cf)" ""
check "backend API CSP replaces the upstream's" "$(hdr visitor content-security-policy)" "default-src 'none'; frame-ancestors 'none'*"
check "backend answer without Cache-Control: no-store" "$(hdr visitor cache-control)" "no-store"
check "X-Forwarded-Proto https" "$(hdr visitor x-echo-proto)" "https"
req cf $PA /admin/x -H "CF-Connecting-IP: 203.0.113.7" -H "X-Forwarded-For: 6.6.6.6" > /dev/null
check "via Cloudflare: XFF is CF-Connecting-IP" "$(hdr cf x-echo-xff)" "203.0.113.7"
check "via Cloudflare: X-Real-IP too" "$(hdr cf x-echo-real)" "203.0.113.7"
req visitor $PA /hooks/paytr -X POST --data x -H "X-Forwarded-For: 6.6.6.6" > /dev/null
check "provider hook: XFF is the connection, never the caller's" "$(hdr visitor x-echo-xff)" "$VISITOR"
req visitor $PA /auth/user/emailpass -X POST --data x -H "X-Forwarded-For: 6.6.6.6, 7.7.7.7" > /dev/null
check "sign-in: XFF is the connection, never the caller's" "$(hdr visitor x-echo-xff)" "$VISITOR"
check "compressed body refused" "$(req visitor $PA /admin/products -X POST -H 'Content-Encoding: gzip' --data x)" "415 0"
docker exec "$P-visitor" sh -c 'head -c 3145728 /dev/zero > /tmp/3m; head -c 30000000 /dev/zero > /tmp/30m; head -c 40000000 /dev/zero > /tmp/40m'
check "3 MB JSON: too large" "$(req visitor $PA /admin/products -X POST --data-binary @/tmp/3m)" "413 0"
check "3 MB upload: passes" "$(req visitor $PA /admin/uploads -X POST --data-binary @/tmp/3m)" "200 0"
check "30 MB upload: too large" "$(req visitor $PA /admin/uploads -X POST --data-binary @/tmp/30m)" "413 0"
check "40 MB video: passes" "$(req visitor $PA /admin/products/prod_1/videos -X POST --data-binary @/tmp/40m)" "200 0"
check "unknown shop's panel: not found page" "$(req visitor nosuch.$D /) $(body visitor | grep -c 'Mağaza bulunamadı')" "404 0 2"
check "unknown shop's API: 503 JSON" "$(req visitor nosuch.$D /admin/x) $(body visitor)" "503 0 *unavailable*"
check "a reserved name nobody serves: not found page" "$(req visitor www.$D /) $(body visitor | grep -c 'Mağaza bulunamadı')" "404 0 2"
check "a code shaped like s<no>: that shop's, never shop no 100001's" "$(req visitor s100001.$D /admin/x) $(body visitor)" "200 0 UPSTREAM backend2 *"
check "the old number form: closed" "$(req visitor 100001.panel.$D /)" "000 [59]2"
for label in ab 1abc a--b abc- a_bc "$(printf "a%.0s" $(seq 31))"; do
  check "invalid label $label: closed" "$(req visitor "$label.$D" /)" "000 [59]2"
done
check "deeper name: closed" "$(req visitor a.b.$D /)" "000 [59]2"
check "deeper name over a shop: closed" "$(req visitor abc.$PA /)" "000 [59]2"
check "deeper name over a storefront: closed" "$(req visitor abc.$SA /)" "000 [59]2"
check "the fallback storefront's path is internal" "$(req visitor $PA /_qt_vitrin/x)" "404 0"
check "a shop with its own domain: frame-src has it too" "$(req visitor shop-four.$D /) $(hdr visitor content-security-policy)" "200 0 *https://shop-four-vitrin.$D https://own-four.test;*"

check "upper-case host: the same shop" "$(req visitor SHOP-A.$D /admin/x) $(body visitor)" "200 0 UPSTREAM backend *"
check "port in Host: the same shop" "$(req visitor $PA /admin/x -H "Host: $PA:443") $(body visitor)" "200 0 UPSTREAM backend *"
check "Host of another domain over the platform's SNI: closed" "$(req visitor $PA /admin/x -H "Host: shop-a.$SD")" "000 [59]2"
check "absolute request line wins over the Host header" "$(req visitor $PA /admin/x --request-target "https://nosuch.$D/admin/x" -H "Host: $PA") $(body visitor)" "503 0 *unavailable*"

echo "--- <code> and <code>-vitrin under the platform's domain"
check "x is the panel" "$(req visitor $PA /urun/x) $(body visitor)" "200 0 PANEL-INDEX"
check "x-vitrin is the storefront" "$(req visitor $SA /admin/x) $(body visitor)" "200 0 UPSTREAM web GET /admin/x"
check "the storefront gets the request as sent" "$(req visitor $SA '/urun/a%20b?x=1&y=2') $(body visitor)" "200 0 UPSTREAM web GET /urun/a%20b?x=1&y=2"
check "an encoded path is the storefront's own business" "$(req visitor $SA '/a%2Fb') $(body visitor)" "200 0 UPSTREAM web GET /a%2Fb"
check "the storefront gets no panel headers" "$(hdr visitor x-frame-options)" ""
check "an encoded ? reaches it as sent" "$(req visitor $SA '/a%3Fb?c=1') $(body visitor)" "200 0 UPSTREAM web GET /a%3Fb?c=1"
check "the internal path sent on a storefront host is the storefront's" "$(req visitor $SA /_qt_vitrin/x) $(body visitor)" "200 0 UPSTREAM web GET /_qt_vitrin/x"

echo "--- the entry page"
check "entry root: to /shop-entry" "$(req visitor panel.$D /) $(hdr visitor location)" "302 0 */shop-entry"
check "entry page" "$(req visitor panel.$D /shop-entry) $(body visitor)" "200 0 CP-INDEX"
check "entry: no microphone" "$(hdr visitor permissions-policy)" "*microphone=()*"
check "entry: no WebAssembly compiling" "$(hdr visitor content-security-policy | grep -c wasm-unsafe-eval)" "0"
check "entry assets" "$(req visitor panel.$D /assets/c.js)" "200 0"
check "entry: no other screen" "$(req visitor panel.$D /login)" "404 0"
check "entry: no API" "$(req visitor panel.$D /auth/session)" "404 0"

echo "--- the control plane"
check "allowed address: panel" "$(req visitor cp.$D /) $(body visitor)" "200 0 CP-INDEX"
check "cp: no microphone" "$(hdr visitor permissions-policy)" "*microphone=()*"
check "cp: no WebAssembly compiling" "$(hdr visitor content-security-policy | grep -c wasm-unsafe-eval)" "0"
# headers-panel.conf writes the common headers out itself: they must stay the common ones
check "panel's HSTS, XFO, COOP, nosniff, referrer are the common ones" "$PANEL_SEC" "$(hdr visitor strict-transport-security)|$(hdr visitor x-frame-options)|$(hdr visitor cross-origin-opener-policy)|$(hdr visitor x-content-type-options)|$(hdr visitor referrer-policy)"
check "allowed address: API" "$(req visitor cp.$D /admin/cp/tenants) $(body visitor)" "200 0 UPSTREAM cp *"
check "tenant-api is not public" "$(req visitor cp.$D /tenant-api/plan) $(body visitor)" "200 0 CP-INDEX"
check "other address: refused" "$(req other cp.$D /)" "403 0"
check "other address: SES hook still reaches it" "$(req other cp.$D /hooks/ses -X POST --data x) $(body other)" "200 0 UPSTREAM cp *"
check "SES hook: the application sees only /hooks/ses" "$(req other cp.$D /hooks/ses?x=1 -X POST --data x) $(body other)" "200 0 UPSTREAM cp POST /hooks/ses"
check "other address: Resend hook reaches it" "$(req other cp.$D /hooks/resend -X POST --data x) $(body other)" "200 0 UPSTREAM cp POST /hooks/resend"
check "Resend hook: the application sees only /hooks/resend" "$(req other cp.$D '/hooks/resend?x=1' -X POST --data x) $(body other)" "200 0 UPSTREAM cp POST /hooks/resend"
check "Resend hook: POST only" "$(req other cp.$D /hooks/resend)" "403 0"
check "Resend hook: nothing under it" "$(req other cp.$D /hooks/resend/x -X POST --data x)" "403 0"
check "other address: the app's entry gate reaches it" "$(req other cp.$D /public/app-entry/sign-in -X POST --data x) $(body other)" "200 0 UPSTREAM cp POST /public/app-entry/sign-in"
check "the app's preflight reaches it" "$(req other cp.$D /public/app-entry/sign-in -X OPTIONS) $(body other)" "200 0 UPSTREAM cp OPTIONS /public/app-entry/sign-in"
check "the app's entry gate: POST only" "$(req other cp.$D /public/app-entry/sign-in)" "403 0"
check "other public paths stay closed" "$(req other cp.$D /public/shop-entry/x)" "403 0"
check "encoded slash cannot borrow the gate's allow" "$(req other cp.$D '/public/app-entry/x%2F..%2F..%2Fadmin%2Fcp%2Ftenants' -X POST --data x)" "400 0"
check "encoded slash cannot borrow the hook's allow" "$(req other cp.$D '/admin/cp/tenants/x%2F..%2F..%2F..%2Fhooks%2Fses')" "400 0"
check "encoded slash on a panel: refused" "$(req visitor $PA '/admin/orders/x%2F..%2F..%2Fproducts%2Fp%2Fvideos' -X POST --data x)" "400 0"

echo "--- storefronts"
check "platform name" "$(req visitor $SA /urun/x) $(body visitor)" "200 0 UPSTREAM web *"
check "storefront gets the visitor" "$(hdr visitor x-echo-xff)" "$VISITOR"
# The storefront reads X-Forwarded-For with STOREFRONT_TRUSTED_PROXY_HOPS=0:
# it must reach it as exactly one entry, the visitor's, whatever was sent
req visitor $SA /urun/x -H "X-Forwarded-For: 6.6.6.6, 7.7.7.7" -H "X-Real-IP: 6.6.6.6" \
  -H "CF-Connecting-IP: 198.51.100.9" -H "Forwarded: for=6.6.6.6" -H "X-Qt-Client-Ip: 6.6.6.6" > /dev/null
check "storefront, forged XFF: one entry, the connection" "$(hdr visitor x-echo-xff)" "$VISITOR"
check "storefront, forged X-Real-IP: the connection" "$(hdr visitor x-echo-real)" "$VISITOR"
check "storefront, CF-Connecting-IP from a non-Cloudflare address: dropped" "$(hdr visitor x-echo-cf)" ""
check "storefront, X-Qt-Client-Ip from the visitor: dropped" "$(hdr visitor x-echo-qt-ip)" ""
req cf $SA /urun/x -H "CF-Connecting-IP: 203.0.113.7" -H "X-Forwarded-For: 6.6.6.6, 203.0.113.7" > /dev/null
check "storefront via Cloudflare: one entry, CF-Connecting-IP" "$(hdr cf x-echo-xff)" "203.0.113.7"
req cf $SA /urun/x -H "X-Forwarded-For: 6.6.6.6" > /dev/null
check "storefront via Cloudflare without CF-Connecting-IP: Cloudflare's address" "$(hdr cf x-echo-xff)" "$CF"
check "storefront keeps its own CSP" "$(hdr visitor content-security-policy)" "upstream-own"
check "fallback name of a shop with its own domain: 301" "$(req visitor shop-four-vitrin.$D /a?b=1) $(hdr visitor location)" "301 0 https://own-four.test/a?b=1"
check "unknown shop: not found page" "$(req visitor nosuch-vitrin.$D /) $(body visitor | grep -c 'Mağaza bulunamadı')" "404 0 2"
check "no storefront domain: its names are nobody's" "$(req visitor shop-a.$SD /)" "000 35"
check "own domain" "$(req visitor own-shop.test /) $(body visitor)" "200 0 UPSTREAM web *"
check "another bound domain: served too" "$(req visitor www.own-shop.test /) $(body visitor)" "200 0 UPSTREAM web *"
# Cloudflare for SaaS connects with the domain as SNI: it gets the platform's certificate (README)
cert_cn=$(docker exec "$P-visitor" sh -c "curl -skv -o /dev/null --resolve own-shop.test:443:$NGX https://own-shop.test/ 2>&1 | grep -o 'subject: CN=[a-z.-]*' | head -1")
check "own domain: the platform's certificate" "$cert_cn" "subject: CN=$D"
check "own domain over http: 301" "$(req visitor own-shop.test /x http)" "301 0"
check "own domain ACME path served from the webroot" "$(req visitor own-shop.test /.well-known/acme-challenge/none http)" "404 0"

echo "--- with a storefront domain ($SD)"
export EDGE=$NGX_SD
check "<code>.<storefront domain> is the storefront" "$(req visitor shop-a.$SD /urun/x?y=1) $(body visitor)" "200 0 UPSTREAM web GET /urun/x?y=1"
check "storefront gets the visitor" "$(hdr visitor x-echo-xff)" "$VISITOR"
check "storefront keeps its own CSP" "$(hdr visitor content-security-policy)" "upstream-own"
check "http: 301 to https" "$(req visitor shop-a.$SD /x http) $(hdr visitor location)" "301 0 https://shop-a.$SD/x"
check "x-vitrin under the platform: 301 to the storefront domain" "$(req visitor $SA /a?b=1) $(hdr visitor location)" "301 0 https://shop-a.$SD/a?b=1"
check "a shop with its own domain: 301 there" "$(req visitor shop-four.$SD /a?b=1) $(hdr visitor location)" "301 0 https://own-four.test/a?b=1"
check "its -vitrin name: straight to its own domain" "$(req visitor shop-four-vitrin.$D /a) $(hdr visitor location)" "301 0 https://own-four.test/a"
check "unknown shop: not found page" "$(req visitor nosuch.$SD /) $(body visitor | grep -c 'Mağaza bulunamadı')" "404 0 2"
check "deeper name: closed" "$(req visitor a.shop-a.$SD /)" "000 [59]2"
check "a -vitrin name there: closed" "$(req visitor shop-a-vitrin.$SD /)" "000 [59]2"
check "invalid label: closed" "$(req visitor a--b.$SD /)" "000 [59]2"
check "the storefront domain itself: no handshake" "$(req visitor $SD /)" "000 35"
check "the panel is unchanged" "$(req visitor $PA /admin/x) $(body visitor)" "200 0 UPSTREAM backend *"
check "panel frame-src: the storefront domain's name" "$(req visitor $PA /) $(hdr visitor content-security-policy)" "200 0 *https://shop-a.$SD ; worker-src*"
check "cp is still its own" "$(req visitor cp.$D /) $(body visitor)" "200 0 CP-INDEX"
check "a shop with its own domain: frame-src has both" "$(req visitor shop-four.$D /) $(hdr visitor content-security-policy)" "200 0 *https://shop-four.$SD https://own-four.test;*"
req visitor shop-a.$SD /onizleme/SD-PREVIEW-TOKEN > /dev/null
sdlogs=$(docker logs "$P-nginx-sd" 2>&1)
check "storefront domain: preview token masked in the log" "$(grep -c 'SD-PREVIEW-TOKEN' <<< "$sdlogs" || true)" "0"
unset EDGE
# A storefront domain that is not a host name, or is the platform's own: nginx does not start
for bad in 'x.test;' "$D" "shop.$D"; do
  docker run --rm -e QT_DOMAIN=$D -e "QT_STOREFRONT_DOMAIN=$bad" \
    -v "$here/entrypoint/40-qt-storefront-domain.sh:/docker-entrypoint.d/40-qt-storefront-domain.sh:ro" \
    "$NGINX_IMAGE" nginx -v > /dev/null 2>&1 && got=started || got=refused
  check "storefront domain '$bad': refused at start" "$got" "refused"
done

echo "--- the object store"
check "public file" "$(req visitor files.$D /qticaret/a.png) $(body visitor)" "200 0 UPSTREAM s3 *"
check "files: no microphone" "$(hdr visitor permissions-policy | grep -c 'microphone=(self)')" "0"
check "files: no WebAssembly compiling" "$(hdr visitor content-security-policy | grep -c wasm-unsafe-eval)" "0"
check "nosniff" "$(hdr visitor x-content-type-options)" "nosniff"
check "sandbox CSP" "$(hdr visitor content-security-policy)" "default-src 'none'; style-src 'unsafe-inline'; sandbox"
check "no disposition for an image" "$(hdr visitor content-disposition)" ""
req visitor files.$D /qticaret/page.html > /dev/null
check "HTML is a download" "$(hdr visitor content-disposition)" "attachment"
req visitor files.$D /qticaret/logo.svg > /dev/null
check "SVG shows (inline, sandboxed)" "$(hdr visitor content-disposition)|$(hdr visitor content-security-policy)" "|*sandbox"
req visitor files.$D "/qticaret/r.csv?X-Amz-Signature=abc&X-Amz-Expires=300" > /dev/null
check "presigned link never cached" "$(hdr visitor cache-control)" "private, no-store"
check "response-content-type from outside: refused" "$(req visitor files.$D '/qticaret/a.png?response-content-type=text/html')" "403 0"
check "private bucket unsigned from outside: refused" "$(req visitor files.$D /qt-s100001-private/r.csv)" "403 0"
check "private bucket with a presigned link: passes" "$(req visitor files.$D '/qt-s100001-private/r.csv?X-Amz-Signature=abc')" "200 0"
check "private bucket from the platform network: passes" "$(req writer files.$D /qt-s100001-private/r.csv)" "200 0"
check "public bucket unsigned from outside: passes" "$(req visitor files.$D /qt-s100001-public/a.png)" "200 0"
check "a name like the private bucket's is not it" "$(req visitor files.$D /qt-s100001-privates/a.png)" "200 0"
check "write from outside: refused" "$(req visitor files.$D /qticaret/x.png -X PUT --data x)" "403 0"
check "IAM from a shop's address: refused" "$(req writer files.$D / -X POST --data Action=CreateAccessKey)" "403 0"
check "IAM (doubled slash) from a shop's address: refused" "$(req writer files.$D // -X POST --data Action=CreateAccessKey)" "403 0"
check "IAM (query string) from a shop's address: refused" "$(req writer files.$D '/?Action=CreateAccessKey' -X POST)" "403 0"
for path in '/%2F' '/./' '/%2e/' '/x/..'; do
  check "IAM ($path) from a shop's address: refused" "$(req writer files.$D "$path" --path-as-is -X POST --data Action=CreateAccessKey)" "403 0"
done
check "IAM from outside: refused" "$(req visitor files.$D / -X POST --data Action=CreateAccessKey)" "403 0"
check "IAM from the control plane: passes" "$(req other files.$D / -X POST --data Action=CreateUser)" "200 0"
check "listing from outside: refused" "$(req visitor files.$D /qticaret/)" "403 0"
check "write from the platform network" "$(req writer files.$D /qticaret/x.png -X PUT --data x) $(body writer)" "200 0 UPSTREAM s3 PUT *"
check "S3 sees the public name (SigV4 host)" "$(hdr writer x-echo-host)" "files.$D"
req visitor files.$D /qticaret/a.png -H "X-Forwarded-For: 6.6.6.6" -H "X-Real-IP: 6.6.6.6" -H "CF-Connecting-IP: 198.51.100.9" > /dev/null
check "object store gets the visitor, not the forged XFF" "$(hdr visitor x-echo-xff)" "$VISITOR"
check "object store gets the visitor, not the forged X-Real-IP" "$(hdr visitor x-echo-real)" "$VISITOR"
check "object store: CF-Connecting-IP from a visitor dropped" "$(hdr visitor x-echo-cf)" ""

echo "--- logs and limits"
req visitor $SA /onizleme/SECRET-PREVIEW-TOKEN > /dev/null
req visitor $SA /ode/SECRET-PAY-TOKEN > /dev/null
req visitor files.$D "/qticaret/r.csv?X-Amz-Signature=LOGGED-SIGNATURE" > /dev/null
logs=$(docker logs "$P-nginx" 2>&1)
check "preview token masked in the log" "$(grep -c 'SECRET-PREVIEW-TOKEN' <<< "$logs" || true)" "0"
check "payment link token masked in the log" "$(grep -c 'SECRET-PAY-TOKEN' <<< "$logs" || true)" "0"
check "presigned query not in the log" "$(grep -c 'LOGGED-SIGNATURE' <<< "$logs" || true)" "0"
check "the log has the masked path" "$(grep -c '/onizleme/-' <<< "$logs" || true)" "[1-9]*"
check "the log has the storefront's own path, not the internal one" "$(grep -c '"GET shop-a-vitrin.$D /_qt_vitrin' <<< "$logs" || true)" "0"
limited=$(docker exec "$P-other" sh -c "for i in \$(seq 1 80); do curl -sk -o /dev/null -w '%{http_code}\n' --resolve panel.$D:443:$NGX https://panel.$D/shop-entry; done | grep -c 429" || true)
check "entry page rate limit (80 at once)" "$limited" "[1-9]*"

echo
echo "passed $pass, failed $fail"
[ "$fail" -eq 0 ]
