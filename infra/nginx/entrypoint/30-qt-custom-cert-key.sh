#!/bin/sh
# Runs in the nginx image's entrypoint (as root, before nginx starts). A
# shop's own domain gets the platform's certificate through a variable
# (10-default: ssl_certificate .../$qt_custom_cert.key), and nginx loads a
# variable certificate in the worker, at each handshake, as the `nginx`
# user (uid 101), not in the master as root at start like the other
# certificates. A key only root can read fails every own domain's
# handshake (Cloudflare shows 525) while every other name works, and the
# error log (crit) says nothing. Checked here so it is seen at start:
# README "Sertifika" gives the key's owner and mode.
set -eu
key=/etc/qticaret/nginx/tls/platform.key
if ! su -s /bin/sh nginx -c "test -r '$key'"; then
  echo "$0: $key is not readable by the nginx user (uid 101): own domains will fail their TLS handshake (525); infra/nginx/README.md \"Sertifika\"" >&2
fi
