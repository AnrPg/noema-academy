# noema-run-java (cloud/runner/README.md): javac + java -cp, the JDK's own library only. Build context:
# cloud/runner/images.
FROM eclipse-temurin:25.0.5_8-jdk-alpine-3.24@sha256:c7c3d0bdf7f2bbc5a05a6712ed334d198360105634ea9adf76fca94f381b1e3f
# LANG: the JVM decodes the arguments and encodes System.out by the locale (C would turn ü into ?)
ENV NOEMA_LANG=java HOME=/tmp TMPDIR=/tmp LANG=C.UTF-8
# javac's start-up dominates a small compile (1.1 s under gVisor): an AOT cache (JEP 514/515) trained here on one
# compile halves it. noema-run uses it with exactly these JVM options (another set would make the JVM ignore or refuse it).
ENV NOEMA_JAVAC_AOT=/opt/noema/javac.aot
COPY java/Training.java /tmp/train/Training.java
RUN mkdir -p /opt/noema \
 && java -XX:AOTCacheOutput=/opt/noema/javac.aot -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:-UsePerfData \
      -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -d /tmp/train /tmp/train/Training.java \
 && rm -rf /tmp/train && chmod 0644 /opt/noema/javac.aot \
 && apk --purge del apk-tools \
 && mkdir -p /in /work && chmod 0755 /in && chown 65532:65532 /work
COPY --chmod=0755 common/noema-run /usr/local/bin/noema-run
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/noema-run"]
