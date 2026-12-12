#!/usr/bin/env bash
# What Compose cannot do for the platform network (compose.prod.yml,
# docs/08 "Canlı sunucu"): iptables rules in Docker's DOCKER-USER chain (traffic
# through the bridge) and in INPUT (traffic to the host itself). Run as root
# after Docker starts (qt-docker-user.service runs it); it rewrites its own
# chains each time, so running it again is harmless.
#
#   sudo infra/docker/firewall/docker-user.sh            apply
#   sudo infra/docker/firewall/docker-user.sh --remove   take the rules out
#   sudo infra/docker/firewall/docker-user.sh --print    show what is applied
#
# The platform bridge has container-to-container traffic off
# (enable_icc=false): Docker drops it after DOCKER-USER, so these rules only
# ACCEPT what is needed and a missing rule fails closed. On the bridge:
#   - a shop never reaches another shop (any port): no rule accepts it;
#   - a shop reaches the services in SHOP_TO_SERVICES (address:port) only;
#   - the control plane and nginx (SHOP_CALLERS) reach a shop on SHOP_PORTS;
#   - the services (SERVICES range) reach each other.
# Out of the bridge:
#   - a shop reaches only public addresses on SHOP_EGRESS_PORTS (payment,
#     cargo, e-invoice and SMS APIs over HTTPS; SMTP submission); never
#     private ranges, link-local (cloud metadata 169.254.169.254), loopback;
#   - of the services only the control plane, on CONTROL_PLANE_EGRESS_PORTS
#     (HTTPS; SMTP submission for its own e-mail), and DNS (53, UDP and TCP)
#     to CONTROL_PLANE_RESOLVERS only: a shop domain's TXT proof and a
#     mailbox domain's MX are asked of these public resolvers, not of the
#     machine's (lib/domains/dns.ts, lib/mailbox/mx.ts);
#   - to the host itself (its own services: aaPanel, MySQL, SSH, ...) only
#     HOST_PORTS (mail submission, for a mail server on this same machine).
# IPv4 only: the platform network has no IPv6.
set -euo pipefail

BRIDGE="${QT_PLATFORM_BRIDGE:-qt-platform0}"
SERVICES="${QT_PLATFORM_SERVICES:-172.30.0.0/24}"
SHOPS="${QT_PLATFORM_SHOPS:-172.30.2.0/23}"
# Postgres (commands and migrations), PgBouncer, the shared Redis, the
# control plane's /tenant-api, nginx (the S3 API over HTTPS, docs/08)
SHOP_TO_SERVICES="${QT_SHOP_TO_SERVICES:-172.30.0.10:5432 172.30.0.11:6432 172.30.0.12:6379 172.30.0.14:9100 172.30.0.20:443}"
SHOP_CALLERS="${QT_SHOP_CALLERS:-172.30.0.14 172.30.0.20}"
SHOP_PORTS="${QT_SHOP_PORTS:-9000,8000}"
CONTROL_PLANE="${QT_PLATFORM_CONTROL_PLANE:-172.30.0.14}"
SHOP_EGRESS_PORTS="${QT_SHOP_EGRESS_PORTS:-80,443,465,587}"
# HTTPS APIs (SES, Mailcow) and its own e-mail (SMTP
# submission: 465 TLS, 587 STARTTLS; docs/08 "Üst panelin e-postası")
CONTROL_PLANE_EGRESS_PORTS="${QT_CONTROL_PLANE_EGRESS_PORTS:-443,465,587}"
# The public resolvers the control plane asks directly; the same list as
# PUBLIC_RESOLVERS in apps/control-plane/src/lib/domains/dns.ts and
# lib/mailbox/mx.ts (change them together)
CONTROL_PLANE_RESOLVERS="${QT_CONTROL_PLANE_RESOLVERS:-1.1.1.1 8.8.8.8 9.9.9.9}"
HOST_PORTS="${QT_HOST_PORTS_FROM_PLATFORM:-465,587}"
# New connections one shop address may hold to Postgres, PgBouncer and
# Redis at once: one shop cannot take every slot the others share
SHOP_DB_CONN_LIMIT="${QT_SHOP_DB_CONN_LIMIT:-64}"
IPT="${IPTABLES:-iptables}"

PRIVATE=(0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16
  172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3)

# Two sets of chains, A and B: the one hooked in stays until the other is ready
hooked() {
  for set in A B; do
    if $IPT -C DOCKER-USER -i "$BRIDGE" -j "QT-PLATFORM-FWD-$set" 2> /dev/null; then
      echo "$set"
      return
    fi
  done
}

unhook() {
  local set="$1"
  while $IPT -C DOCKER-USER -i "$BRIDGE" -j "QT-PLATFORM-FWD-$set" 2> /dev/null; do
    $IPT -D DOCKER-USER -i "$BRIDGE" -j "QT-PLATFORM-FWD-$set"
  done
  while $IPT -C INPUT -i "$BRIDGE" -j "QT-PLATFORM-IN-$set" 2> /dev/null; do
    $IPT -D INPUT -i "$BRIDGE" -j "QT-PLATFORM-IN-$set"
  done
  for chain in "QT-PLATFORM-FWD-$set" "QT-PLATFORM-IN-$set"; do
    $IPT -F "$chain" 2> /dev/null || true
    $IPT -X "$chain" 2> /dev/null || true
  done
}

case "${1:-}" in
  --remove)
    unhook A
    unhook B
    echo "removed"
    exit 0
    ;;
  --print)
    set=$(hooked)
    [ -n "$set" ] || { echo "not applied" >&2; exit 1; }
    $IPT -S "QT-PLATFORM-FWD-$set"
    $IPT -S "QT-PLATFORM-IN-$set"
    exit 0
    ;;
  "") ;;
  *)
    echo "usage: $0 [--remove|--print]" >&2
    exit 2
    ;;
esac

# The resolvers: one address each, never a range (0.0.0.0/0 would open 53
# to everywhere); checked before any chain is touched
for resolver in $CONTROL_PLANE_RESOLVERS; do
  if ! [[ $resolver =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
    echo "QT_CONTROL_PLANE_RESOLVERS: '$resolver' is not one IPv4 address" >&2
    exit 2
  fi
done

# Before Docker runs there is no DOCKER-USER yet: made here, and Docker
# keeps an existing one with its rules (it only adds its jump from FORWARD)
$IPT -N DOCKER-USER 2> /dev/null || true

old=$(hooked)
if [ "$old" = A ]; then new=B; else new=A; fi
FWD="QT-PLATFORM-FWD-$new"
IN="QT-PLATFORM-IN-$new"
unhook "$new"
$IPT -N "$FWD"
$IPT -N "$IN"

# --- packets coming from the bridge (FORWARD -> DOCKER-USER) ---
$IPT -A "$FWD" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
# Staying on the bridge: only the listed flows; the rest falls to Docker's
# enable_icc=false drop
$IPT -A "$FWD" -o "$BRIDGE" -s "$SHOPS" -d "$SHOPS" -j DROP
$IPT -A "$FWD" -o "$BRIDGE" -s "$SHOPS" -p tcp --syn -m multiport --dports 5432,6432,6379 \
  -m connlimit --connlimit-above "$SHOP_DB_CONN_LIMIT" --connlimit-mask 32 -j REJECT --reject-with tcp-reset
for target in $SHOP_TO_SERVICES; do
  $IPT -A "$FWD" -o "$BRIDGE" -s "$SHOPS" -d "${target%:*}" -p tcp --dport "${target##*:}" -j ACCEPT
done
for caller in $SHOP_CALLERS; do
  $IPT -A "$FWD" -o "$BRIDGE" -s "$caller" -d "$SHOPS" -p tcp -m multiport --dports "$SHOP_PORTS" -j ACCEPT
done
$IPT -A "$FWD" -o "$BRIDGE" -s "$SERVICES" -d "$SERVICES" -j ACCEPT
$IPT -A "$FWD" -o "$BRIDGE" -j DROP
# Leaving the bridge: never to private, link-local or loopback ranges
for net in "${PRIVATE[@]}"; do
  $IPT -A "$FWD" -d "$net" -j DROP
done
$IPT -A "$FWD" -s "$CONTROL_PLANE" -p tcp -m multiport --dports "$CONTROL_PLANE_EGRESS_PORTS" -j ACCEPT
for resolver in $CONTROL_PLANE_RESOLVERS; do
  for proto in udp tcp; do
    $IPT -A "$FWD" -s "$CONTROL_PLANE" -d "$resolver" -p "$proto" --dport 53 -j ACCEPT
  done
done
$IPT -A "$FWD" -s "$SHOPS" -p tcp -m multiport --dports "$SHOP_EGRESS_PORTS" -j ACCEPT
$IPT -A "$FWD" -j DROP

# --- to the host itself (INPUT), from the bridge ---
$IPT -A "$IN" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
$IPT -A "$IN" -p tcp -m multiport --dports "$HOST_PORTS" -j ACCEPT
$IPT -A "$IN" -j DROP

# The new set first, then the old one out
$IPT -I DOCKER-USER 1 -i "$BRIDGE" -j "$FWD"
$IPT -I INPUT 1 -i "$BRIDGE" -j "$IN"
[ -z "$old" ] || unhook "$old"
echo "applied ($new): bridge $BRIDGE, services $SERVICES, shops $SHOPS"
