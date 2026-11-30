#!/bin/sh
# Starts the object store (compose.prod.yml, adr/0006): master, volume,
# filer and S3 in one process, data on the volume.
#
# Identities are SeaweedFS's dynamic ones, kept in the filer (on the
# volume), never a static -s3.config file: a static file would override
# them, and the control plane makes each shop's own key and prefix policy
# through the embedded IAM API (-s3.iam.readOnly=false). On every start
# this script only (re)writes the platform's own three, from the Compose
# secrets; every other identity is left as the control plane made it:
#   qt-iam-admin  global Admin: the control plane's IAM login only
#                 (control-plane.env, infra/docker/README.md "Nesne deposu")
#   qt-platform   read/write/list in the bucket: the shops' shared key until
#                 each has its own
#   anonymous     read in the bucket: public product images (and, today,
#                 every other file there: README "Kalan risk")
set -eu

bucket="${S3_BUCKET:-qticaret}"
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

# Keys go into weed shell on its standard input, never on a command line
{
  echo "s3.configure -user qt-iam-admin -access_key $(secret s3_admin_access_key_id) -secret_key $(secret s3_admin_secret_access_key) -actions Admin,Read,Write,List,Tagging -apply"
  echo "s3.configure -user qt-platform -access_key $(secret s3_access_key_id) -secret_key $(secret s3_secret_access_key) -actions Read,Write,List,Tagging -buckets ${bucket} -apply"
  echo "s3.configure -user anonymous -actions Read -buckets ${bucket} -apply"
} | shell > /dev/null
if ! echo "s3.bucket.list" | shell 2> /dev/null | grep -q "^  ${bucket}"; then
  echo "s3.bucket.create -name ${bucket}" | shell
fi
echo "seaweedfs: identities and bucket ${bucket} in place"
wait "$pid"
