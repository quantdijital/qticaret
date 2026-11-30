#!/bin/sh
# Starts the object store (compose.prod.yml, adr/0006): master, volume,
# filer and S3 in one process, data on the volume. The platform's S3 key
# comes from the Compose secrets; the identities file is written into the
# container's own filesystem on every start, never onto the volume.
set -eu

key=$(tr -d '\n' < /run/secrets/s3_access_key_id)
secret=$(tr -d '\n' < /run/secrets/s3_secret_access_key)
bucket="${S3_BUCKET:-qticaret}"

umask 077
mkdir -p /etc/seaweedfs
cat > /etc/seaweedfs/s3.json <<EOF
{"identities": [
  {"name": "anonymous", "actions": ["Read:${bucket}"]},
  {"name": "qt-platform",
   "credentials": [{"accessKey": "${key}", "secretKey": "${secret}"}],
   "actions": ["Admin:${bucket}", "Read:${bucket}", "List:${bucket}", "Tagging:${bucket}", "Write:${bucket}"]}
]}
EOF

# Master, volume and filer listen on loopback only: their HTTP APIs read and
# write every file without a key. Only the S3 gateway (which checks the
# identities above) listens on the network. The platform's key is an admin
# of its own bucket only, which cannot create a bucket: the bucket is made
# here once the server answers (again on every start; an existing one stays).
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
  -s3.config=/etc/seaweedfs/s3.json &
pid=$!
trap 'kill -TERM "$pid" 2> /dev/null; wait "$pid"' TERM INT

tries=0
until echo "s3.bucket.list" | weed shell -master=127.0.0.1:9333 > /dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 120 ] || ! kill -0 "$pid" 2> /dev/null; then
    echo "seaweedfs: the server did not answer; bucket not checked" >&2
    break
  fi
  sleep 1
done
if ! echo "s3.bucket.list" | weed shell -master=127.0.0.1:9333 2> /dev/null | grep -q "^  ${bucket}"; then
  echo "s3.bucket.create -name ${bucket}" | weed shell -master=127.0.0.1:9333
fi
wait "$pid"
