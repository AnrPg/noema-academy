# noema-run-wireshark: the probe, the extcap and the capture digest

The image of a `wireshark@1` task (docs/adr/072 phase 5; the plan's §1b and §2d): the desktop image
(`../desktop/`) plus Debian trixie's Wireshark 4.4 (Qt 6) and tshark, built `FROM` it
(`docker build --build-arg BASE=noema-run-desktop:dev -t noema-run-wireshark:dev cloud/runner/images/wireshark`; behind
a TLS-inspecting proxy add `--secret id=build-ca,src=<bundle> --network host --build-arg HTTPS_PROXY=…`).

| path in the image | what |
|---|---|
| `/usr/local/bin/noema-wireshark` | the program (`NOEMA_DESKTOP_APP`): copies `/etc/noema/wireshark/*` into `~/.config/wireshark/` where absent, makes `~/captures/live`, runs `wireshark -r <file>` when given an existing file, else `wireshark` |
| `/etc/noema/wireshark/` | `preferences` (no name resolution, no GeoIP, no update check, the interfaces nobody can capture on hidden), `recent_common` (no warning about capture privileges) |
| `/usr/lib/x86_64-linux-gnu/wireshark/extcap/noema-replay` | the extcap "Lesson traffic" (the only extcap: Debian's others are removed) |
| `/opt/noema/probe/wireshark`, `wireshark_probe.py` | the probe and its pcap/pcapng reader |
| `/opt/noema/wireshark/noema-replay.txt` | the extcap's help text |
| `/opt/noema/empty` | an empty folder: the probe's tshark looks for extcaps there |

No live capture: `dumpcap` is root's, mode 0755, without setuid and without a file capability
(`wireshark-common/install-setuid` false), and the sandbox drops every capability; capturing on `lo`, `eth0` or `any`
fails with "permission". Qt Multimedia's FFmpeg backend, the codecs only it loads and Qt Quick/QML are removed (the RTP
player has no sound here); the build fails if anything that stays links to them.

## The extcap "Lesson traffic" (`noema-replay`)

python3 (`-I -S`), stdlib only, the probe's reader. It speaks Wireshark's extcap protocol (Wireshark Developer's Guide,
"Extcap: Developer Guide", and `doc/extcap_example.py` of the release-4.4 branch):

| call | answer |
|---|---|
| `--extcap-interfaces [--extcap-version=X]` | `extcap {version=1.0}{display=…}{help=file:///opt/noema/wireshark/noema-replay.txt}`, then `interface {value=noema-replay-<file>}{display=Lesson traffic: <file>}` for each file of `~/captures/live/` (`.pcapng`, `.pcap`, `.cap`, `.pcapng.gz`, `.pcap.gz`; names of `[A-Za-z0-9._+-]`, regular files, not links; at most 16, sorted) |
| `--extcap-interface I --extcap-dlts` | `dlt {number=<the file's link type>}{name=EN10MB…}{display=…}` |
| `--extcap-interface I --extcap-config` | `--speed` (double 0.1–100, default 1), `--loop` (boolflag), `--max-gap` (double 0–60 s, default 5: a longer pause between two packets is shortened to it), no other argument: that capture filters are not supported is in the Speed tooltip and the help file (review P15; `--note` of version 1.0 is still accepted and ignored). At most 2,000 packets a second and a pause of at least 0.1 s between loops (review P14) |
| `--extcap-interface I --capture --fifo F [--extcap-capture-filter X] [options]` | writes a pcap stream (nanosecond, little endian, the file's link type) to the fifo: each packet after its original gap ÷ speed, stamped with the time of the replay; with `--loop` again from the start; ends at the end of the file, when Wireshark closes the fifo or on SIGTERM; one capture stops after 100,000 packets or 64 MB of packets (review 2 P14: `MAX_REPLAY_PACKETS`, `MAX_REPLAY_BYTES`), saying so on stderr |

A non-empty capture filter makes the capture fail (exit 4) with "Lesson traffic does not support capture filters … use a
display filter instead", which Wireshark shows. Frames of a pcapng whose interfaces have another link type than the
first are skipped (a pcap stream has one link type). `--count N` (not offered to Wireshark) stops after N packets, for
tests. Wireshark lists the interfaces when it starts: a file added later shows after Capture ▸ Refresh Interfaces (F5).

## The probe

    /opt/noema/probe/wireshark <nonce|-> [<target>…] [--queries <json>]
    (the same: /usr/bin/python3 -I -S /opt/noema/probe/wireshark_probe.py …)

- Run as the learner (uid 65532) by `Workspaces.exec`, in the learner's sandbox; `HOME` is the learner's home.
- The first positional argument is the nonce: 8–64 letters and digits; `-` reads it from the first line of stdin instead
  (so it is not in the process list, as the plan's §2e suggests). Then the targets.
- `--queries <json>` (or `--queries=<json>`) may stand anywhere; after a `--` everything is a target. Another argument
  beginning with `-` is refused (targets never begin with `-`: `probeTargetsProblem`).
- Targets are checked again (the runner's `WORKSPACE_PATH_RE`, ≤ 200 characters, at most 8, duplicates dropped); a bad
  one goes to `problems[]`. Targets ending in a capture extension (`.pcapng .pcap .cap .pcapng.gz .pcap.gz .ntar`) are
  read as captures, in target order; others are ignored here (the common file probe gives their sha256). With no target
  at all, the capture files under the home are read instead (not in hidden folders, depth ≤ 4, sorted, at most 20).
- Captures are read within a budget of their own (review P12): none is started after 12 s of the probe's time, and at
  most 128 MB are read in all; a capture past either is listed with its size and savedAt and `error` `noTime` or
  `noBudget`, not read. A capture already read by an earlier probe of the same desktop, unchanged (path, inode, size,
  mtime), is answered from a cache in `/tmp/noema-probe-wireshark-cache.json` (at most 40 entries). Tasks should name
  their captures as targets: a scan of the whole home reads the learner's exports and `captures/live/` too.
- `--queries` is a JSON array of at most 5 author queries `{"id", "capture", "filter", "fields"}`, as
  `wiresharkQueriesProblem` (src/contracts/probe-wireshark.ts) checks them when the task is published; the probe checks
  them again: `id` `[A-Za-z0-9_-]{1,40}`; `capture` a home-relative capture path (`WORKSPACE_PATH_RE`, not beginning with
  `-`, a capture extension; it need not be a target); `filter` a display filter of ≤ 200 characters without `$` (no
  macros) or control characters, possibly empty; `fields` 1–8 field names. Each runs
  `tshark -n -2 -r <capture> -T fields -E separator=/t -E occurrence=a -E aggregator=, -E quote=n [-Y <filter>] -e <field>…`
  (two passes, `-2`, as Wireshark's window: fields that need later frames, such as `http.response_in`, `dns.response_in`
  or `http.time`, are there too; review P1)
  with `HOME` and `XDG_CONFIG_HOME` a fresh empty folder in /tmp (none of the learner's preferences, profiles, personal
  plugins or Lua plugins), `WIRESHARK_EXTCAP_DIR=/opt/noema/empty` (no extcaps), stdin closed, at most 8 s each and
  18 s in all for the probe. The arguments are argv entries: never a shell, never a script.
- Exit 0 and exactly one line on stdout:

      NOEMA-PROBE <nonce> <json>

  The JSON is compact, keys sorted, ASCII-only. A usage error (no nonce, a bad nonce, an unknown option) prints nothing
  on stdout and exits 2.

The probe reads and never writes in the home. Its run time on the fixtures under gVisor: ≈ 0.25 s without queries,
≈ 1.2 s with two tshark queries.

### The JSON

The shapes `WIRESHARK_SHAPE` and `CAPTURES_SHAPE` of src/contracts/probe-wireshark.ts read it; keys they do not name
(marked "extra" below) are dropped there today and are there for a later parser.

```jsonc
{
  "wireshark": {
    "profiles": [                     // "Default" (~/.config/wireshark) first, then ~/.config/wireshark/profiles/* sorted (≤ 20 more)
      {
        "name": "Default",
        "columns": [                  // gui.column.format (≤ 64), or Wireshark 4.4's 7 default columns; hidden from gui.column.hide (1-based indices) or the older gui.column.hidden (formats)
          {"title": "No.", "format": "%m", "hidden": false},
          {"title": "Host", "format": "%Cus", "field": "http.host", "occurrence": 0, "resolved": true, "hidden": false}
        ],
        "columnsSource": "profile",   // extra: "profile" | "default"
        "filterButtons": [            // dfilter_buttons (≤ 64)
          {"enabled": true, "label": "Logins", "filter": "http.request.method == \"POST\"", "comment": "HTTP form posts"}
        ],
        "displayFilters": [{"name": "Logins", "filter": "http.request.method == \"POST\""}],  // dfilters (≤ 64)
        "colorRules": [               // colorfilters (≤ 128), in file order; colours as #rrggbb
          {"name": "Login posts", "filter": "http.request.method == \"POST\"", "disabled": false, "background": "#ffcc00", "foreground": "#000000"}
        ],
        "colorRulesSource": "profile", // extra: "profile" when the profile has a colorfilters file, else "default" (Wireshark's own rules, not listed)
        "decodeAs": [{"table": "tcp.port", "value": "8080", "protocol": "HTTP"}],  // extra: decode_as_entries (≤ 64)
        "prefs": [                    // the allow-listed preferences the file sets (PREF_ALLOW), as written, and the
          {"name": "nameres.mac_name", "value": "FALSE"},       // profile's `recent` keys (RECENT_ALLOW, written on exit
          {"name": "recent.gui.time_format", "value": "UTC"}    // only) as "recent.<key>"; sorted by name
        ]
      }
    ],
    "lastProfile": "Lesson",          // recent_common gui.last_used_profile, or null (written on exit only)
    "recentFilters": ["http.request.method == \"POST\"", "dns"],  // recent_common recent.display_filter, deduplicated (≤ 32; on exit only)
    "dissected": [                    // only with --queries, in the order given
      {"id": "posts", "capture": "captures/login.pcapng", "ok": true, "count": 1, "truncated": false,
       "columns": [{"field": "frame.number", "values": ["18"]}, {"field": "http.host", "values": ["shop.example"]},
                   {"field": "urlencoded-form.value", "values": ["learner,hunter2"]}]},  // ≤ 50 rows, values ≤ 200 chars; count = all rows; truncated is extra
      {"id": "bad", "ok": false, "error": "badFilter"}
      // error: notObject | badId | badCapture | badFilter | badFields (refused before tshark) | missing | timeout |
      //        noTime | noTshark | tshark (with an extra "message": tshark's last stderr line)
    ]                                 // [{"id": "", "ok": false, "error": "badQueries"}] when --queries is not a JSON array
  },
  "captures": [                       // the capture targets (≤ 20)
    {
      "path": "captures/login.pcapng", "ok": true, "size": 4572,
      "savedAt": 1766616336.881,      // extra: the file's mtime, seconds since the epoch
      "format": "pcapng",             // "pcap" | "pcapng"
      "gzip": false,                  // extra
      "linkType": "ETHERNET",         // the first interface's link type, libpcap's name (LINKTYPE_<n> for the uncommon ones)
      "linkTypeNumber": 1,            // extra
      "frames": 34,
      "firstTime": 1768469400.0, "lastTime": 1768469402.3777,  // seconds since the epoch (µs), null without frames
      "comments": ["noema lesson fixture: …", "the login form, sent in clear text"],  // the section's and the frames' comments (≤ 20)
      "commentFrames": [0, 18],       // extra: the frame of each comment (0 = the section)
      "digest": "9635482d…"           // only when ok
    },
    {"path": "captures/none.pcap", "ok": false, "error": "missing"}
    // error: missing | notFile | unreadable | tooLarge (> 50 MiB, also a gzip's content) | badGzip | notCapture |
    //        truncated | badSection | badBlock | tooManyFrames (> 1 000 000); format, frames … are given when read
  ],
  "problems": [{"target": "../x", "error": "badPath"}],   // extra
  "ms": 6                             // extra: the probe's own run time
}
```

Strings are cut at 400 characters (query values at 200).

### The digest

`digest` = sha256 (hex) of the sorted list of the frames' sha256 values (hex, lower case), joined by `"\n"` with no
newline at the end, in ASCII. Each frame's hash covers its captured bytes only: the file format (pcap or pcapng, µs or
ns, either byte order, gzip), timestamps, frame order and comments do not change it. The empty capture's digest is
sha256 of the empty string (`e3b0c442…b855`).

`tools/tool_capture_digest.py <capture> ["<display filter>"] [--json]` computes the digest a task expects with the same
code (it loads `probe/wireshark_probe.py` by its path): with a filter, of what `tshark -n -2 -r <capture> -Y <filter> -w …`
keeps, as Wireshark's File ▸ Export Specified Packets ▸ All displayed writes it.

### Tests

- `python3 tests/tool_capture_digest.py`: the reader (pcap/pcapng/gzip/byte orders give one digest, truncated, too
  large, not a capture), the probe on `tests/fixtures/wireshark/home` against the recorded `probe-output.json`, its
  argument forms and refusals, the scan without targets, the queries' checks, the extcap's protocol and replay (fifo, speed, loop, capture filter refused), and that
  `tools/make_wireshark_fixtures.py` makes the committed fixtures byte for byte. With tshark (in the image) also the
  queries against `probe-output-queries.json` and filtered digests. `--record` rewrites the two recorded outputs.
- `tools/runner_images_test.sh wireshark`: the image under gVisor as the runner starts it.
