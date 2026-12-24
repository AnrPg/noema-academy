# noema-run-rust (cloud/runner/README.md): rustc -O on one main file, std only: no Cargo, no crates (nothing to download
# at run time). Build context: cloud/runner/images.
FROM rust:1.100.1-slim-trixie@sha256:ad7ede69a91f2774ba938f9beeb7971568f056854f269b7be7b27cfb4d72062e
# the toolchain's own rustc, not rustup's proxy (the proxy reads and may write RUSTUP_HOME); Cargo and rustup leave PATH
RUN ln -s "$(rustc --print sysroot)/bin/rustc" /usr/local/bin/rustc \
 && rustc --version \
 && rm -f /usr/bin/apt /usr/bin/apt-get /usr/bin/apt-cache /usr/bin/apt-config /usr/bin/apt-mark \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
ENV NOEMA_LANG=rust \
    PATH=/usr/local/bin:/usr/bin:/bin \
    CARGO_HOME=/tmp/cargo HOME=/tmp TMPDIR=/tmp
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
