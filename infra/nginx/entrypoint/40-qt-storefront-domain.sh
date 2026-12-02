#!/bin/sh
# Runs in the nginx image's entrypoint, after its templates are filled
# (20-envsubst-on-templates.sh). The storefront domain is not chosen yet
# (adr/0091, addendum 2026-12-02 §1): while QT_STOREFRONT_DOMAIN is empty
# its server (50-storefront.conf) is dropped, since `*.` names nothing and
# its certificate does not exist; the fallback storefronts are then
# <code>-vitrin.<QT_DOMAIN> (40-shop-panel.conf). A set value must be a
# lower-case host name apart from QT_DOMAIN (it went into the config as
# is): otherwise nginx does not start.
set -eu
conf=/etc/nginx/conf.d/50-storefront.conf
sd=${QT_STOREFRONT_DOMAIN:-}
if [ -z "$sd" ]; then
  rm -f "$conf"
  echo "$0: QT_STOREFRONT_DOMAIN not set, fallback storefronts at <code>-vitrin.$QT_DOMAIN"
  exit 0
fi
if ! printf '%s' "$sd" | grep -Eqx '[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+'; then
  echo "$0: QT_STOREFRONT_DOMAIN is not a lower-case host name" >&2
  exit 1
fi
case "$sd" in
  "$QT_DOMAIN" | *".$QT_DOMAIN")
    echo "$0: QT_STOREFRONT_DOMAIN must be apart from QT_DOMAIN" >&2
    exit 1
    ;;
esac
case "$QT_DOMAIN" in
  *".$sd")
    echo "$0: QT_DOMAIN must not be under QT_STOREFRONT_DOMAIN" >&2
    exit 1
    ;;
esac
