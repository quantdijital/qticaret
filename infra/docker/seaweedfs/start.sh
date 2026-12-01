#!/bin/sh
# Starts the object store (compose.prod.yml, adr/0006): master, volume,
# filer and S3 in one process, data on the volume.
#
# Identities are SeaweedFS's dynamic ones, kept in the filer (on the
# volume), never a static -s3.config file: a static file would override
# them, and the control plane makes each shop's own key and prefix policy
# through the embedded IAM API (-s3.iam.readOnly=false). On every start
# this script only (re)writes the platform's own two, from the Compose
# secrets; every other identity is left as the control plane made it:
#   qt-iam-admin  global Admin: the control plane's IAM login only
#                 (CP_DOCKER_S3_ADMIN_URL, infra/docker/README.md "Nesne deposu")
#   anonymous     no action of its own: it must exist for a bucket policy to
#                 grant anything to an unsigned request. Each shop's public
#                 bucket carries the policy that lets anyone GET an object
#                 (qt-s<no>-public); its private bucket has none
# Each shop has its own identity qt-s<no> and two buckets, made by the
# control plane (apps/control-plane/.../docker/object-store.ts). The shared
# key qt-platform and the shared bucket's anonymous read of earlier
# releases are removed here.
set -eu

secret() { tr -d '\n' < "/run/secrets/$1"; }

# Master, volume and filer listen on loopback only: their HTTP APIs read and
# write every file without a key. Only the S3 gateway (keys checked, IAM on
# the same port) listens on the network, the data network only.
mkdir -p /data/master /data/volume
weed server \
  -dir=/data/volume \
  -master.dir=/data/master \
  -master.volumeSizeLimitMB=1024 \
  -volume.max=0 \
  -ip=127.0.0.1 \
  -ip.bind=127.0.0.1 \
  -filer \
  -s3 \
  -s3.port=8333 \
  -s3.ip.bind=0.0.0.0 \
  -s3.iam.readOnly=false &
pid=$!
trap 'kill -TERM "$pid" 2> /dev/null; wait "$pid"' TERM INT

shell() { weed shell -master=127.0.0.1:9333; }
tries=0
until echo "s3.bucket.list" | shell > /dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 120 ] || ! kill -0 "$pid" 2> /dev/null; then
    echo "seaweedfs: the server did not answer; identities and bucket not written" >&2
    kill -TERM "$pid" 2> /dev/null
    wait "$pid"
    exit 1
  fi
  sleep 1
done

# Keys go into weed shell on its standard input, never on a command line.
# `-delete` with -actions removes only those actions; -delete alone removes
# the identity (an absent one is a harmless error)
{
  echo "s3.configure -user qt-iam-admin -access_key $(secret s3_admin_access_key_id) -secret_key $(secret s3_admin_secret_access_key) -actions Admin,Read,Write,List,Tagging -apply"
  echo "s3.configure -user anonymous -apply"
} | shell > /dev/null
{
  echo "s3.configure -user anonymous -actions Read -buckets qticaret -delete -apply"
  echo "s3.configure -user qt-platform -delete -apply"
} | shell > /dev/null 2>&1 || true
echo "seaweedfs: platform identities in place"
wait "$pid"
