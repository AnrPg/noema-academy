# noema-run-bash (cloud/runner/README.md): bash main.sh with the usual tools (coreutils, grep, sed, gawk, findutils,
# jq, bc). Build context: cloud/runner/images.
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
# Alpine pins by release branch (see c-cpp/Dockerfile); the optional secret "build-ca" is for a build behind a
# TLS-intercepting proxy and is not kept
RUN --mount=type=secret,id=build-ca,required=false \
    cp /etc/ssl/certs/ca-certificates.crt /tmp/ca.orig \
 && if [ -s /run/secrets/build-ca ]; then cat /run/secrets/build-ca >>/etc/ssl/certs/ca-certificates.crt; fi \
 && apk add --no-cache bash coreutils grep sed gawk findutils diffutils jq bc \
 && cp /tmp/ca.orig /etc/ssl/certs/ca-certificates.crt && rm -f /tmp/ca.orig \
 && apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
ENV NOEMA_LANG=bash HOME=/tmp TMPDIR=/tmp LANG=C.UTF-8
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
