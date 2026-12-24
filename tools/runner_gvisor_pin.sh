#!/usr/bin/env bash
# Pin a gVisor release for the runner's CI and k3d test (review R16; .github/workflows/image.yml, runner-k3d.yml, runner-live.yml,
# tools/runner_k3d.sh): downloads releases/release/<date>/<arch>/gvisor.tar.bz2 for x86_64 and aarch64, and checks each
# archive's runsc, containerd shim and gvisor-bin/ against a second source: the runsc .deb of gVisor's apt repository for
# the same date, whose dists/<date>/InRelease must carry a good signature of gVisor's archive key with the pinned
# fingerprint below (gpg, in a keyring of its own). Prints the GVISOR_SHA512_* lines to paste. Nothing is installed.
#   tools/runner_gvisor_pin.sh 20261223
set -euo pipefail
release=${1:?usage: tools/runner_gvisor_pin.sh <YYYYMMDD>}
[[ $release =~ ^[0-9]{8}$ ]] || { echo "a release is a date, YYYYMMDD" >&2; exit 2; }
# gVisor's apt archive key (https://gvisor.dev/archive.key, "The gVisor Authors <gvisor-bot@google.com>")
KEY_FPR=6F1DF85E3A71C24918E727D56FC6D554E32BD943
base=https://storage.googleapis.com/gvisor/releases
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GNUPGHOME=$work/gnupg
mkdir -m 700 "$GNUPGHOME"

curl -fsSL https://gvisor.dev/archive.key -o "$work/archive.key"
gpg --batch --quiet --import "$work/archive.key" 2>/dev/null
grep -q "^fpr:::::::::$KEY_FPR:$" <<<"$(gpg --batch --with-colons --fingerprint)" || { echo "archive.key is not $KEY_FPR" >&2; exit 1; }
curl -fsSL "$base/dists/$release/InRelease" -o "$work/InRelease"
status=$(gpg --batch --status-fd 1 --verify "$work/InRelease" 2>/dev/null || true)
grep -q "^\[GNUPG:\] VALIDSIG $KEY_FPR " <<<"$status" || { echo "InRelease of $release: no good signature of $KEY_FPR" >&2; exit 1; }
gpg --batch --quiet --decrypt "$work/InRelease" 2>/dev/null >"$work/Release"

# the signed hash of a file of the repository (its SHA256 section)
signed_sha256() { awk -v f="$2" '/^SHA256:/{on=1; next} /^[A-Za-z]/{on=0} on && $3==f {print $1}' "$1"; }

for arch in x86_64 aarch64; do
  case $arch in x86_64) deb=amd64 ;; aarch64) deb=arm64 ;; esac
  d=$work/$arch
  mkdir -p "$d/tar" "$d/deb"
  curl -fsSL "$base/dists/$release/main/binary-$deb/Packages" -o "$d/Packages"
  [ "$(sha256sum <"$d/Packages" | cut -d' ' -f1)" = "$(signed_sha256 "$work/Release" "main/binary-$deb/Packages")" ] \
    || { echo "$arch: Packages does not match the signed InRelease" >&2; exit 1; }
  file=$(awk '/^Filename:/{print $2; exit}' "$d/Packages")
  want=$(awk '/^SHA256:/{print $2; exit}' "$d/Packages")
  curl -fsSL "$base/$file" -o "$d/runsc.deb"
  [ "$(sha256sum <"$d/runsc.deb" | cut -d' ' -f1)" = "$want" ] || { echo "$arch: runsc.deb does not match Packages" >&2; exit 1; }
  dpkg-deb -x "$d/runsc.deb" "$d/deb"
  curl -fsSL "$base/release/$release/$arch/gvisor.tar.bz2" -o "$d/gvisor.tar.bz2"
  tar xjf "$d/gvisor.tar.bz2" -C "$d/tar"
  for f in runsc containerd-shim-runsc-v1; do
    cmp -s "$d/tar/$f" "$d/deb/usr/bin/$f" || { echo "$arch: $f of the archive is not the signed .deb's" >&2; exit 1; }
  done
  diff <(cd "$d/tar/gvisor-bin" && sha256sum -- * | sort) <(cd "$d/deb/usr/bin/gvisor-bin" && sha256sum -- * | sort) >/dev/null \
    || { echo "$arch: gvisor-bin/ of the archive is not the signed .deb's" >&2; exit 1; }
  sum=$(sha512sum <"$d/gvisor.tar.bz2" | cut -d' ' -f1)
  upper=$(tr '[:lower:]' '[:upper:]' <<<"$arch")
  echo "GVISOR_SHA512_$upper: $sum"
done
echo "gVisor $release: both archives match the runsc .deb signed by $KEY_FPR"
