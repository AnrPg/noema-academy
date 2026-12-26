# noema-run-wireshark (docs/adr/072 phase 5, plan §1b): the streamed desktop of a wireshark@1 task. FROM the desktop image
# (KasmVNC's X display :1, openbox, the two streamers, user 65532: cloud/runner/images/desktop), plus:
#
#   - Wireshark 4.4 (Qt 6) and tshark from Debian trixie (GPL-2.0-or-later; Debian's own build, its copyright files kept in
#     /usr/share/doc/<package>/copyright);
#   - no live capture: dumpcap has no setuid bit and no file capability (wireshark-common/install-setuid false); the
#     sandbox drops every capability anyway (runsc, cap-drop ALL, no-new-privileges, PSS restricted);
#   - one extcap, "Lesson traffic" (noema-replay, python3, stdlib only): one interface per capture file in ~/captures/live/,
#     replayed with its original gaps (× a speed) into Wireshark, optionally in a loop. Debian's other extcaps (ssh, cisco,
#     wifi, android, udp, randpkt, sdjournal, dpauxmon) are removed;
#   - preferences shipped in /etc/noema/wireshark/ (no name resolution, …), copied to ~/.config/wireshark/ at start when
#     absent (noema-wireshark, the program NOEMA_DESKTOP_APP names);
#   - the probe /opt/noema/probe/wireshark (wireshark_probe.py, python3 -I -S; PROBE.md): profiles, recent state, the
#     captures read by its own pcap/pcapng reader, and the author's tshark queries.
#
# Build context: cloud/runner/images/wireshark. BASE is the desktop image (CI: ghcr.io/anrpg/noema-run-desktop@sha256:…).
ARG BASE=noema-run-desktop:dev
# the base image's own Debian (the desktop's FROM), for its apt and dpkg front ends, which the desktop image deletes
ARG DEBIAN=debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
FROM ${DEBIAN} AS debian

FROM ${BASE}
USER 0:0
# apt and dpkg come back for this one RUN (their libraries are still in the base image) and are deleted again after it
COPY --from=debian /usr/bin/apt /usr/bin/apt-get /usr/bin/apt-cache /usr/bin/dpkg /usr/bin/dpkg-deb /tmp/pm/
# the optional secret "build-ca" is for a build behind a TLS-intercepting proxy and is not kept
RUN --mount=type=secret,id=build-ca,required=false \
    set -eux; export DEBIAN_FRONTEND=noninteractive; \
    cp -p /tmp/pm/* /usr/bin/; \
    if [ -s /run/secrets/build-ca ]; then cp /run/secrets/build-ca /tmp/build-ca.crt; \
      echo "Acquire::https::CAInfo \"/tmp/build-ca.crt\";" >/etc/apt/apt.conf.d/99build-ca; fi; \
    echo 'wireshark-common wireshark-common/install-setuid boolean false' | debconf-set-selections; \
    apt-get update; \
    dpkg-query -W -f '${Package}\n' | sort >/tmp/before; \
    apt-get install -y --no-install-recommends wireshark tshark python3-minimal; \
    # Qt Multimedia's FFmpeg backend (only Wireshark's RTP player plays audio with it, and there is no sound here), the
    # codecs and media libraries only it loads, and Qt Quick/QML (≈ 100 MB): removed, to keep the image under 1.3 GB.
    # Only packages this RUN installed; the check below proves nothing that stays links to them.
    rm -f /usr/lib/x86_64-linux-gnu/qt6/plugins/multimedia/libffmpegmediaplugin.so; \
    for p in libaom3 libavcodec61 libavformat61 libavutil59 libbluray2 libchromaprint1 libcodec2-1.2 libdav1d7 \
      libdvdnav4 libdvdread8t64 libfftw3-single3 libgme0 libgsm1 libmbedcrypto16 libmysofa1 libnorm1t64 \
      libopenmpt0t64 libpgm-5.3-0t64 librav1e0.7 librist4 libshine3 libsodium23 libsoxr0 libspeex1 \
      libsrt1.5-gnutls libssh-4 libsvtav1enc2 libswresample5 libswscale8 libtheoraenc1 libtheoradec1 libtwolame0 \
      libudfread0 libvdpau1 libvpl2 libvpx9 libx264-164 libx265-215 libxvidcore4 libzmq5 libzvbi0t64 \
      libzvbi-common ocl-icd-libopencl1 libqt6qml6 libqt6qmlmeta6 libqt6qmlmodels6 libqt6qmlworkerscript6 \
      libqt6quick6; do \
      if dpkg-query -W "$p" >/dev/null 2>&1 && ! grep -qx "$p" /tmp/before; then echo "$p"; fi; \
    done >/tmp/drop; \
    dpkg --purge --force-depends $(cat /tmp/drop); \
    Q=/usr/lib/x86_64-linux-gnu/qt6/plugins; \
    for b in /usr/bin/wireshark /usr/bin/tshark /usr/bin/dumpcap /usr/bin/Xkasmvnc /usr/bin/openbox /usr/bin/xterm \
      $Q/platforms/libqxcb.so $Q/xcbglintegrations/*.so $Q/imageformats/*.so $Q/platforminputcontexts/*.so \
      $Q/tls/*.so /usr/lib/x86_64-linux-gnu/wireshark/plugins/*/*/*.so /usr/lib/x86_64-linux-gnu/libQt6*.so.6; do \
      if ldd "$b" | grep 'not found'; then echo "broken: $b"; exit 1; fi; \
    done; \
    # no live capture: dumpcap stays root-owned 0755, without setuid and without a file capability
    chown root:root /usr/bin/dumpcap; chmod 0755 /usr/bin/dumpcap; \
    python3 -c 'import os; [os.removexattr("/usr/bin/dumpcap", a) for a in os.listxattr("/usr/bin/dumpcap") if a == "security.capability"]'; \
    # Debian's own extcaps reach other machines, buses or the journal: only noema-replay stays
    find /usr/lib/x86_64-linux-gnu/wireshark/extcap -mindepth 1 -delete; \
    apt-get clean; \
    rm -rf /tmp/* /var/lib/apt/lists/* /etc/apt/apt.conf.d/99build-ca /usr/share/man/* /usr/share/locale/* \
      /usr/share/wireshark/doc 2>/dev/null || true; \
    find /usr/share/doc -mindepth 2 ! -name copyright -delete 2>/dev/null || true; \
    rm -f /usr/bin/apt /usr/bin/apt-get /usr/bin/apt-cache /usr/bin/dpkg /usr/bin/dpkg-deb; \
    test ! -u /usr/bin/dumpcap; \
    python3 -c 'import os, sys; sys.exit("security.capability" in os.listxattr("/usr/bin/dumpcap"))'

COPY noema-wireshark /usr/local/bin/noema-wireshark
COPY noema-replay /usr/lib/x86_64-linux-gnu/wireshark/extcap/noema-replay
COPY prefs/ /etc/noema/wireshark/
COPY help/noema-replay.txt /opt/noema/wireshark/noema-replay.txt
COPY probe/wireshark probe/wireshark_probe.py /opt/noema/probe/
RUN chmod 0755 /usr/local/bin/noema-wireshark /usr/lib/x86_64-linux-gnu/wireshark/extcap/noema-replay \
      /opt/noema/probe/wireshark && \
    chmod 0644 /opt/noema/probe/wireshark_probe.py /etc/noema/wireshark/* /opt/noema/wireshark/noema-replay.txt && \
    chmod 0755 /etc/noema/wireshark /opt/noema /opt/noema/probe /opt/noema/wireshark && \
    mkdir -p /opt/noema/empty && chmod 0555 /opt/noema/empty

LABEL org.opencontainers.image.title="noema-run-wireshark" \
      org.opencontainers.image.licenses="GPL-2.0-or-later" \
      org.opencontainers.image.description="Streamed Wireshark desktop of noema wireshark@1 tasks (Debian trixie's Wireshark 4.4)"
ENV NOEMA_DESKTOP_APP=noema-wireshark
USER 65532:65532
WORKDIR /home/learner
