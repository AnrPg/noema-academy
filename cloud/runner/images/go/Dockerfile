# noema-run-go (cloud/runner/README.md): Go, standard library only. Build context: cloud/runner/images.
FROM golang:1.27.5-alpine3.25@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa
# no network at run time (GOPROXY=off, GOTOOLCHAIN=local); the build cache is filled once here with the whole standard
# library and read-only at run time (Go builds with a read-only GOCACHE as long as every package it needs is in it:
# without it each run compiles the runtime again, 5-7 s); everything that must be written goes to /tmp
ENV NOEMA_LANG=go \
    CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOFLAGS=-buildvcs=false \
    GOCACHE=/opt/gocache GOPATH=/tmp/go GOMODCACHE=/tmp/go/pkg/mod HOME=/tmp TMPDIR=/tmp
RUN go build std \
 && chmod -R a+rX /opt/gocache \
 && rm -rf /tmp/* /root/.cache /root/.config \
 && apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
