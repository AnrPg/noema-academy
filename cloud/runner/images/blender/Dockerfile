# noema-run-blender (plan phase 5 §1a, cloud/runner/README.md "Streamed programs"): the desktop of a blender@1 task. It is
# the desktop image (Xkasmvnc on :1, openbox, Selkies and KasmVNC; cloud/runner/images/desktop/) with Blender as the
# program:
#
#   - Blender 5.2 LTS (supported to July 2028), the official linux-x64 tarball of the latest 5.2 patch, pinned by sha256
#     (the hash of download.blender.org's blender-<version>.sha256, checked against three of its mirrors), in /opt/blender
#     with its copyright.txt and license/ kept and its source in /opt/blender/SOURCE.txt and the OCI label below.
#     GPL-2.0-or-later. Stripped: Cycles' GPU kernels (CUDA, OptiX, HIP, oneAPI binaries under cycles/lib), Open Image
#     Denoise's GPU devices, the Level Zero adapter and Python's static libpython (no GPU here; the image tests show the
#     rest is unused). The libraries Blender links (libsycl, libhiprt, the oneAPI kernel library) stay.
#   - Mesa from trixie, software only: llvmpipe (OpenGL 4.5 core on Xkasmvnc under gVisor, the phase 5 spike), with
#     LIBGL_ALWAYS_SOFTWARE, GALLIUM_DRIVER and LP_NUM_THREADS; Blender runs with --gpu-backend opengl
#   - the learner's preferences (prefs.py, made at build time as /etc/noema/blender/userpref.blend and startup.blend):
#     autosave to ~/.noema/blender-autosave, scripts in .blend files never run, no splash, Solid viewport, no online
#     access; noema-blender copies them to ~/.config/blender/5.2/config/ when absent, then starts Blender
#   - the probe /opt/noema/probe/blender (PROBE.md): what a check reads from the learner's saved .blend files
#
# Build context: cloud/runner/images/blender. BASE is the desktop image (CI builds it in the same job: image.yml); DEBIAN is
# the desktop's own base, from which the build borrows apt and dpkg (the desktop removes them) and puts them away again.
ARG BASE=noema-run-desktop:dev
ARG DEBIAN=debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

# ---- Blender, downloaded, checked and stripped ------------------------------------------------------------------------
FROM ${DEBIAN} AS blender
ARG BLENDER_VERSION=5.2.6
ARG BLENDER_URL=https://download.blender.org/release/Blender5.2/blender-5.2.6-linux-x64.tar.xz
ARG BLENDER_SHA256=cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e
# the optional secret "build-ca" is for a build behind a TLS-intercepting proxy and is not kept
RUN --mount=type=secret,id=build-ca,required=false \
    set -eux; export DEBIAN_FRONTEND=noninteractive; \
    if [ -s /run/secrets/build-ca ]; then cp /run/secrets/build-ca /tmp/build-ca.crt; \
      echo "Acquire::https::CAInfo \"/tmp/build-ca.crt\";" >/etc/apt/apt.conf.d/99build-ca; fi; \
    apt-get update; apt-get install -y --no-install-recommends ca-certificates curl xz-utils; \
    if [ -s /tmp/build-ca.crt ]; then export CURL_CA_BUNDLE=/tmp/build-ca.crt; fi; \
    # download.blender.org can refuse CI runners (HTTP 403 within seconds), so the official mirrors are tried next; the
    # sha256 below decides, whichever host served the file
    f="${BLENDER_URL#https://download.blender.org/}"; ok=; \
    for u in "$BLENDER_URL" "https://mirrors.ocf.berkeley.edu/blender/$f" "https://ftp.nluug.nl/pub/graphics/blender/$f" \
      "https://mirror.clarkson.edu/blender/$f"; do \
      if curl -fsSL --retry 3 --retry-delay 5 -A "noema-image-build" "$u" -o /tmp/blender.tar.xz; then ok=1; break; fi; \
      echo "download failed: $u"; done; \
    test -n "$ok"; echo "$BLENDER_SHA256  /tmp/blender.tar.xz" | sha256sum -c -; \
    mkdir -p /opt/blender; tar -xJf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 --no-same-owner; \
    cd /opt/blender; \
    # Cycles' GPU kernels and the GPU devices of Open Image Denoise (dlopened plugins; CPU only here)
    rm -rf 5.2/scripts/addons_core/cycles/lib lib/libOpenImageDenoise_device_cuda.so* lib/libOpenImageDenoise_device_hip.so* \
      lib/libOpenImageDenoise_device_sycl.so* lib/libur_adapter_level_zero*; \
    rm -f 5.2/python/lib/libpython3*.a; \
    test -s copyright.txt; test -d license; \
    printf '%s\n' "Blender ${BLENDER_VERSION} (GPL-2.0-or-later; copyright.txt and license/ in this folder)" \
      "Binary: ${BLENDER_URL}" "sha256: ${BLENDER_SHA256}" \
      "Source: https://download.blender.org/source/blender-${BLENDER_VERSION}.tar.xz" \
      "Source repository: https://projects.blender.org/blender/blender (tag v${BLENDER_VERSION})" \
      "Stripped from the official build: Cycles GPU kernels (cycles/lib), Open Image Denoise GPU devices, the Level Zero" \
      "adapter, Python's static libpython." >SOURCE.txt; \
    chmod -R a+rX,go-w /opt/blender

# ---- the image --------------------------------------------------------------------------------------------------------
FROM ${DEBIAN} AS debian
FROM ${BASE}
ARG BLENDER_VERSION=5.2.6
LABEL org.opencontainers.image.title="noema-run-blender" \
      org.opencontainers.image.description="Blender ${BLENDER_VERSION} (GPL-2.0-or-later) on the noema desktop" \
      org.opencontainers.image.licenses="GPL-2.0-or-later" \
      org.noema.blender.source="https://download.blender.org/source/blender-${BLENDER_VERSION}.tar.xz" \
      org.noema.blender.binary="https://download.blender.org/release/Blender5.2/blender-${BLENDER_VERSION}-linux-x64.tar.xz"
USER root
COPY --from=debian /usr/bin/apt-get /usr/bin/dpkg /usr/bin/dpkg-deb /usr/bin/
# Mesa (llvmpipe; most of it comes with the desktop already), the X and GL libraries Blender and its MaterialX link,
# glxinfo for the image test
RUN --mount=type=secret,id=build-ca,required=false \
    set -eux; export DEBIAN_FRONTEND=noninteractive; \
    if [ -s /run/secrets/build-ca ]; then cp /run/secrets/build-ca /tmp/build-ca.crt; \
      echo "Acquire::https::CAInfo \"/tmp/build-ca.crt\";" >/etc/apt/apt.conf.d/99build-ca; fi; \
    apt-get update; \
    apt-get install -y --no-install-recommends libgl1-mesa-dri libglx-mesa0 libegl1 libegl-mesa0 libgl1 mesa-utils \
      libx11-6 libxrender1 libxfixes3 libxi6 libxkbcommon0 libxxf86vm1 libsm6 libice6 libopengl0; \
    apt-get autoremove -y; \
    rm -rf /tmp/* /var/lib/apt/lists/* /etc/apt/apt.conf.d/99build-ca /usr/share/doc/* /usr/share/man/* \
      /usr/share/locale/* /var/cache/apt/*.bin /var/log/apt /var/log/dpkg.log; \
    rm -f /usr/bin/apt-get /usr/bin/dpkg /usr/bin/dpkg-deb

COPY --from=blender /opt/blender /opt/blender
COPY noema-blender /usr/local/bin/noema-blender
COPY noema-expose /usr/local/bin/noema-expose
COPY prefs.py /etc/noema/blender/prefs.py
COPY probe/blender /opt/noema/probe/blender
COPY probe/blender_probe.py /opt/noema/probe/blender_probe.py
ENV LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe LP_NUM_THREADS=3
# the preferences and the start file, made by this Blender (a userpref.blend is Blender's own format); an empty HOME so
# nothing of the build stays behind
RUN set -eux; ln -s /opt/blender/blender /usr/local/bin/blender; \
    chmod 0755 /usr/local/bin/noema-blender /usr/local/bin/noema-expose /opt/noema/probe/blender; chmod 0644 /opt/noema/probe/blender_probe.py; \
    chmod 0755 /opt/noema /opt/noema/probe; \
    mkdir -p /tmp/h; HOME=/tmp/h /opt/blender/blender -b --factory-startup --python-exit-code 3 \
      --python /etc/noema/blender/prefs.py -- /etc/noema/blender >/tmp/prefs.log 2>&1 || { cat /tmp/prefs.log; exit 1; }; \
    test -s /etc/noema/blender/userpref.blend; test -s /etc/noema/blender/startup.blend; \
    chmod 0644 /etc/noema/blender/*; rm -rf /tmp/h /tmp/prefs.log

# the program noema-desktop starts (and starts again when it exits)
ENV NOEMA_DESKTOP_APP="/usr/local/bin/noema-blender --gpu-backend opengl --offline-mode --no-window-focus"
USER 65532:65532
