#!/bin/sh
# Runs in the nginx image's entrypoint, after its templates are filled
# (20-envsubst-on-templates.sh). The storefront domain is not chosen yet
# (adr/0091, addendum 2026-12-02 §1): while QT_STOREFRONT_DOMAIN is empty
# its server (50-storefront.conf) is dropped, since `*.` names nothing and
# its certificate does not exist; the fallback storefronts are then
# <code>-vitrin.<QT_DOMAIN> (40-shop-panel.conf).
set -eu
conf=/etc/nginx/conf.d/50-storefront.conf
if [ -z "${QT_STOREFRONT_DOMAIN:-}" ]; then
  rm -f "$conf"
  echo "$0: QT_STOREFRONT_DOMAIN not set, fallback storefronts at <code>-vitrin.$QT_DOMAIN"
fi
