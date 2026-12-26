# noema-run-workspace (cloud/runner/README.md "Workspaces", docs/adr/072 "Phase 4b"): the long-lived terminal workspace of
# a tool task (terminal@1): bash, git, coreutils, findutils, grep, sed, less, nano; no curl, wget or ssh, and no network
# at run time anyway. The runner starts it with its own keep-alive command (not noema-run): the task's files are copied
# from /in into /home/learner, then the container waits until the runner removes it (idle 15 min, 2 h at most). The
# learner's shell is `bash --rcfile /in/.noema/bashrc -i` (the runner's fixed rc file, read-only), which keeps each
# command and its exit code in ~/.noema/history for the probe. Build context: cloud/runner/images.
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
# Alpine pins by release branch (see c-cpp/Dockerfile); the optional secret "build-ca" is for a build behind a
# TLS-intercepting proxy and is not kept
RUN --mount=type=secret,id=build-ca,required=false \
    cp /etc/ssl/certs/ca-certificates.crt /tmp/ca.orig \
 && if [ -s /run/secrets/build-ca ]; then cat /run/secrets/build-ca >>/etc/ssl/certs/ca-certificates.crt; fi \
 && apk add --no-cache bash bash-completion coreutils findutils grep sed gawk diffutils less nano git tree ncurses \
 && cp /tmp/ca.orig /etc/ssl/certs/ca-certificates.crt && rm -f /tmp/ca.orig \
 && apk --purge del apk-tools \
 && rm -f /usr/bin/wget /bin/wget /usr/bin/nc /bin/nc \
 && mkdir -p /in /home/learner && chmod 0755 /in && chown 65532:65532 /home/learner \
 && echo 'learner:x:65532:65532:learner:/home/learner:/bin/bash' >>/etc/passwd \
 && echo 'learner:x:65532:' >>/etc/group \
 && git config --system init.defaultBranch main \
 && git config --system advice.defaultBranchName false \
 && git config --system user.name Learner \
 && git config --system user.email learner@workspace.invalid
# phase 5: the runner's Workspaces.upload writes a file into the home through noema-put (one script for both images)
COPY --chmod=0755 desktop/noema-put /usr/local/bin/noema-put
ENV NOEMA_LANG=workspace HOME=/home/learner TMPDIR=/tmp LANG=C.UTF-8 TERM=xterm-256color PAGER=less EDITOR=nano
USER 65532:65532
WORKDIR /home/learner
ENTRYPOINT ["/bin/bash", "-c", "exec sleep infinity"]
