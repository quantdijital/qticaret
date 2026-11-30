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
# identities above) listens on the platform network. The bucket is made on
# the first write.
mkdir -p /data/master /data/volume
exec weed server \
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
  -s3.autoCreateBucket \
  -s3.config=/etc/seaweedfs/s3.json
