# noema-run-desktop (cloud/runner/README.md "Streamed programs", docs/adr/072 "Phase 4c"): the GUI workspace of a tool
# task, streamed to the browser. One X display, two streamers on it, so the browser can fall back from one to the other
# without losing the learner's windows:
#
#   - KasmVNC 1.4.3 (GPL-2.0): its X server Xkasmvnc IS the display (:1, software rendering), with KasmVNC's own WebSocket
#     on 127.0.0.1:6901 (the fallback stream: RFB over a WebSocket, TCP only)
#   - Selkies 2.3.1 (MPL-2.0, the PyPI wheel: one Rust executable with pixelflux and its web client inside) captures that
#     display and serves its signalling WebSocket on 127.0.0.1:8080 (/api/webrtc/signaling); the media go over WebRTC on
#     one UDP port (59000), which only our TURN server may reach (no ICE servers of its own: never Selkies' public
#     defaults, Google's STUN and a public TURN)
#   - openbox as the window manager and xterm as the demo program (NOEMA_DESKTOP_APP; Blender comes with phase 5)
#
# Both servers listen on the loopback only: the runner reaches them through an exec of `socat STDIO TCP:127.0.0.1:<port>`
# inside the sandbox (no ingress at all). User 65532, a read-only root works (writes go to /home/learner and /tmp), no GPU.
# Build context: cloud/runner/images/desktop.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

# KasmVNC: Kasm's own release build of 1.4.3 for trixie (the artifact their workspace images install; the same version as
# the GitHub release v1.4.3), pinned by sha256
ARG KASMVNC_URL=https://kasmweb-build-artifacts.s3.amazonaws.com/kasmvnc/5a501bf19e7610d3c505e27bc67c68e9c1749703/kasmvncserver_trixie_1.4.3_amd64.deb
ARG KASMVNC_SHA256=da64b9b56aabf4ef8dcf18559d56b84436e575e637a8ad8fe5be96877ae03753
# Selkies: the manylinux wheel of 2.3.1 from PyPI, pinned by sha256
ARG SELKIES_URL=https://files.pythonhosted.org/packages/9a/df/c118a259fe41e4f18bedd3a1606ce76c6098159f1f517922504d839d02b5/selkies-2.3.1-py3-none-manylinux_2_17_x86_64.whl
ARG SELKIES_SHA256=45fc758788f7e2dcb00aa9326b4d9362b06457e75a2496e06a8474678cd2e316

# the optional secret "build-ca" is for a build behind a TLS-intercepting proxy and is not kept
RUN --mount=type=secret,id=build-ca,required=false \
    set -eux; export DEBIAN_FRONTEND=noninteractive; \
    if [ -s /run/secrets/build-ca ]; then cp /run/secrets/build-ca /tmp/build-ca.crt; \
      echo "Acquire::https::CAInfo \"/tmp/build-ca.crt\";" >/etc/apt/apt.conf.d/99build-ca; fi; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl unzip; \
    if [ -s /tmp/build-ca.crt ]; then export CURL_CA_BUNDLE=/tmp/build-ca.crt; fi; \
    curl -fsSL "$KASMVNC_URL" -o /tmp/kasmvnc.deb; echo "$KASMVNC_SHA256  /tmp/kasmvnc.deb" | sha256sum -c -; \
    curl -fsSL "$SELKIES_URL" -o /tmp/selkies.whl; echo "$SELKIES_SHA256  /tmp/selkies.whl" | sha256sum -c -; \
    apt-get install -y --no-install-recommends /tmp/kasmvnc.deb openbox xterm socat x11-utils xauth xfonts-base \
      fonts-dejavu-core procps; \
    unzip -q /tmp/selkies.whl -d /tmp/w; mkdir -p /opt/selkies; \
    mv /tmp/w/selkies-2.3.1.data/scripts /opt/selkies/bin; mv /tmp/w/selkies-2.3.1.data/data/* /opt/selkies/; \
    mv /tmp/w/selkies-2.3.1.dist-info/licenses /opt/selkies/licenses; \
    rm -f /opt/selkies/bin/selkies-desktop; rm -rf /opt/selkies/lib/selkies/egl-x11 /opt/selkies/share/selkies/egl; \
    chmod -R a+rX /opt/selkies; chmod 0755 /opt/selkies/bin/* /opt/selkies/libexec/selkies/*; \
    apt-get purge -y curl unzip; apt-get autoremove -y; \
    rm -rf /tmp/* /var/lib/apt/lists/* /etc/apt/apt.conf.d/99build-ca /usr/share/doc/* /usr/share/man/* \
      /usr/share/locale/*; \
    # no package manager at run time, no network tools but socat (the runner's own tunnel to the loopback)
    rm -f /usr/bin/apt /usr/bin/apt-get /usr/bin/apt-cache /usr/bin/dpkg /usr/bin/dpkg-deb; \
    mkdir -p /in /home/learner /tmp/.X11-unix; chmod 0755 /in; chmod 1777 /tmp/.X11-unix; \
    chown 65532:65532 /home/learner; \
    echo 'learner:x:65532:65532:learner:/home/learner:/bin/bash' >>/etc/passwd; \
    echo 'learner:x:65532:' >>/etc/group

COPY noema-desktop /usr/local/bin/noema-desktop
COPY openbox-rc.xml /etc/noema/openbox-rc.xml
# phase 5: a task's binary starting files are written by the runner through noema-put (Workspaces.upload)
COPY noema-put /usr/local/bin/noema-put
RUN chmod 0755 /usr/local/bin/noema-desktop /usr/local/bin/noema-put && chmod 0644 /etc/noema/openbox-rc.xml

ENV NOEMA_LANG=desktop HOME=/home/learner TMPDIR=/tmp LANG=C.UTF-8 DISPLAY=:1 NOEMA_DESKTOP_APP=xterm
USER 65532:65532
WORKDIR /home/learner
ENTRYPOINT ["/usr/local/bin/noema-desktop"]
