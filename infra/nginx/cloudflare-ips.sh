#!/usr/bin/env bash
# Rewrites snippets/realip-cloudflare.conf from Cloudflare's published
# ranges, then nginx reloads (README "Cloudflare"). Refuses an answer that
# does not look like a list of ranges, so a bad download never empties it.
#
#   infra/nginx/cloudflare-ips.sh [path of realip-cloudflare.conf]
#   docker compose -f infra/docker/compose.prod.yml ... exec nginx nginx -s reload
set -euo pipefail

out="${1:-$(dirname "$0")/snippets/realip-cloudflare.conf}"
v4=$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4)
v6=$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6)

ranges=$(printf '%s\n%s\n' "$v4" "$v6" | sed '/^$/d')
if [ "$(printf '%s\n' "$ranges" | wc -l)" -lt 10 ] ||
  printf '%s\n' "$ranges" | grep -qvE '^[0-9a-f:.]+/[0-9]{1,3}$'; then
  echo "unexpected answer from cloudflare.com; $out left as it is" >&2
  exit 1
fi

tmp="$out.tmp"
{
  echo "# Cloudflare's address ranges (https://www.cloudflare.com/ips/), rewritten"
  echo "# by infra/nginx/cloudflare-ips.sh on $(date -u +%Y-%m-%d); only a connection"
  echo "# from these may name the visitor in CF-Connecting-IP."
  printf '%s\n' "$ranges" | sed 's/^/set_real_ip_from /; s/$/;/'
} > "$tmp"
mv "$tmp" "$out"
echo "wrote $(printf '%s\n' "$ranges" | wc -l) ranges to $out"
