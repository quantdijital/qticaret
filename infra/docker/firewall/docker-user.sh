#!/usr/bin/env bash
# What Compose cannot do for the platform network (compose.prod.yml,
# docs/08 "Ağ ayrımı"): iptables rules in Docker's DOCKER-USER chain (for
# traffic through the bridge) and in INPUT (for traffic to the host itself).
# Run as root after Docker starts (qt-docker-user.service runs it); it
# rewrites its own chains each time, so running it again is harmless.
#
#   sudo infra/docker/firewall/docker-user.sh          apply
#   sudo infra/docker/firewall/docker-user.sh --remove take the rules out
#
# On the platform bridge (services at fixed addresses in SERVICES, the
# shops and their commands in SHOPS, Docker's ip_range):
#   - a shop never reaches another shop (any port);
#   - shops and services talk freely (PgBouncer, Redis, S3, the control
#     plane, nginx -> shop);
#   - out of the bridge, a shop reaches only public addresses on
#     SHOP_EGRESS_PORTS (payment, cargo, e-invoice and SMS APIs over HTTPS,
#     SMTP submission); never private ranges, link-local (cloud metadata
#     169.254.169.254) or loopback;
#   - out of the bridge, of the services only the control plane, on 443;
#   - to the host itself (its own services: aaPanel, MySQL, SSH, ...) only
#     the mail submission ports, for a mail server on this same machine.
# IPv4 only: the platform network has no IPv6.
set -euo pipefail

BRIDGE="${QT_PLATFORM_BRIDGE:-qt-platform0}"
SERVICES="${QT_PLATFORM_SERVICES:-172.30.0.0/24}"
SHOPS="${QT_PLATFORM_SHOPS:-172.30.2.0/23}"
CONTROL_PLANE="${QT_PLATFORM_CONTROL_PLANE:-172.30.0.14}"
SHOP_EGRESS_PORTS="${QT_SHOP_EGRESS_PORTS:-80,443,465,587}"
CONTROL_PLANE_EGRESS_PORTS="${QT_CONTROL_PLANE_EGRESS_PORTS:-443}"
HOST_PORTS="${QT_HOST_PORTS_FROM_PLATFORM:-465,587}"
IPT="${IPTABLES:-iptables}"

PRIVATE=(0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16
  172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3)

FWD=QT-PLATFORM-FWD
IN=QT-PLATFORM-IN

unhook() {
  while $IPT -C DOCKER-USER -i "$BRIDGE" -j "$FWD" 2> /dev/null; do
    $IPT -D DOCKER-USER -i "$BRIDGE" -j "$FWD"
  done
  while $IPT -C INPUT -i "$BRIDGE" -j "$IN" 2> /dev/null; do
    $IPT -D INPUT -i "$BRIDGE" -j "$IN"
  done
}

if [ "${1:-}" = "--remove" ]; then
  unhook
  for chain in "$FWD" "$IN"; do
    $IPT -F "$chain" 2> /dev/null || true
    $IPT -X "$chain" 2> /dev/null || true
  done
  echo "removed"
  exit 0
fi

# Docker makes DOCKER-USER when it starts; without it these rules would sit
# where Docker's own accept rules come first
$IPT -L DOCKER-USER -n > /dev/null 2>&1 || {
  echo "no DOCKER-USER chain: is Docker running (with its iptables rules)?" >&2
  exit 1
}

for chain in "$FWD" "$IN"; do
  $IPT -N "$chain" 2> /dev/null || $IPT -F "$chain"
done

# --- through the bridge (FORWARD -> DOCKER-USER), packets coming from it ---
$IPT -A "$FWD" -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
# shop -> shop: never
$IPT -A "$FWD" -o "$BRIDGE" -s "$SHOPS" -d "$SHOPS" -j DROP
# everything else that stays on the bridge: shop <-> service, service <-> service
$IPT -A "$FWD" -o "$BRIDGE" -j RETURN
# leaving the bridge: never to private, link-local or loopback ranges
for net in "${PRIVATE[@]}"; do
  $IPT -A "$FWD" -d "$net" -j DROP
done
$IPT -A "$FWD" -s "$CONTROL_PLANE" -p tcp -m multiport --dports "$CONTROL_PLANE_EGRESS_PORTS" -j RETURN
$IPT -A "$FWD" -s "$SHOPS" -p tcp -m multiport --dports "$SHOP_EGRESS_PORTS" -j RETURN
$IPT -A "$FWD" -j DROP

# --- to the host itself (INPUT), from the bridge ---
$IPT -A "$IN" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
$IPT -A "$IN" -p tcp -m multiport --dports "$HOST_PORTS" -j ACCEPT
$IPT -A "$IN" -j DROP

unhook
$IPT -I DOCKER-USER 1 -i "$BRIDGE" -j "$FWD"
$IPT -I INPUT 1 -i "$BRIDGE" -j "$IN"
echo "applied: bridge $BRIDGE, services $SERVICES, shops $SHOPS"
