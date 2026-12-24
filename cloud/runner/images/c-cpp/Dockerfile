# noema-run-c-cpp (cloud/runner/README.md): gcc -O2 -lm for main.c, g++ -O2 -std=c++20 for main.cpp. Build context:
# cloud/runner/images.
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
# Alpine keeps only the newest build of a package in a release branch, so the packages are pinned by the base image's
# release (3.25), not by version: a rebuild picks up that branch's security fixes. The optional secret "build-ca" is a
# CA bundle for a build behind a TLS-intercepting proxy (tools/runner_images_test.sh); it is not kept in the image.
RUN --mount=type=secret,id=build-ca,required=false \
    cp /etc/ssl/certs/ca-certificates.crt /tmp/ca.orig \
 && if [ -s /run/secrets/build-ca ]; then cat /run/secrets/build-ca >>/etc/ssl/certs/ca-certificates.crt; fi \
 && apk add --no-cache build-base \
 && cp /tmp/ca.orig /etc/ssl/certs/ca-certificates.crt && rm -f /tmp/ca.orig \
 && gcc --version | head -n 1 \
 && apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
ENV NOEMA_LANG=c-cpp HOME=/tmp TMPDIR=/tmp
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
