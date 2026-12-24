# noema-run-r (cloud/runner/README.md): Rscript main.R, base R and its recommended packages only (no CRAN install at
# run time). Build context: cloud/runner/images.
FROM r-base:4.6.2@sha256:f5160a355151f6970a71a8c21a86fce16ad01330b95e64a7b1e60b5c0f44560f
ENV NOEMA_LANG=r HOME=/tmp TMPDIR=/tmp R_LIBS_USER=/tmp/R LANG=C.UTF-8
RUN rm -f /usr/bin/apt /usr/bin/apt-get /usr/bin/apt-cache /usr/bin/apt-config /usr/bin/apt-mark \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
