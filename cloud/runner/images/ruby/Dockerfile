# noema-run-ruby (cloud/runner/README.md): ruby main.rb, the standard library and the default gems only (no Bundler
# install at run time). Build context: cloud/runner/images.
FROM ruby:4.0.10-alpine3.25@sha256:2683bb75460193a2a7c3bb63189929587a224bcdeeb01247361350a588969208
ENV NOEMA_LANG=ruby HOME=/tmp TMPDIR=/tmp GEM_HOME=/tmp/gems LANG=C.UTF-8
RUN apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
