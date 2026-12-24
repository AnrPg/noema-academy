# noema-run-php (cloud/runner/README.md): php main.php (CLI), the image's built-in extensions only. Build context:
# cloud/runner/images.
FROM php:8.6.1-cli-alpine3.25@sha256:f8de47c5fe9444c5f58d92e16955465c31a6fe7667e0324eaf6d72ac8e54905a
ENV NOEMA_LANG=php HOME=/tmp TMPDIR=/tmp
RUN apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
