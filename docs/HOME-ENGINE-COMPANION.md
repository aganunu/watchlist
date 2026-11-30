# Home Engine Companion v1

This MVP runs in a foreground terminal on Windows with Python 3.11 or newer. The standard library supplies the CLI, optional Tk folder picker, HTTPS and streamed file access. There is no package install, background daemon, firewall setup, or cloud account for the companion. A POSIX file-open implementation is included and exercised on Linux in CI.

This branch is stacked on Release Candidate PR #29 at `1ea6a049c9559d2982cbe3b22dc2cd4f358e32aa`. It uses the existing Home Engine version-1 catalogue and target keys. Player v2, the Watchlist state format and Supabase remain unchanged.

## Select and map media

In PowerShell from the repository root:

```powershell
py -3 -m companion add-folder
py -3 -m companion add-folder 'D:\Videos'
py -3 -m companion folders
py -3 -m companion scan
py -3 -m companion map <file-id> 'movie|tmdb:movie:7'
py -3 -m companion map <episode-file-id> 'episode|tmdb:tv:8|1|2'
```

Use either the folder picker or a folder path. The example keys are placeholders. Copy the real key shown under **Домашний каталог** in the Watchlist source chooser for that movie or episode. Scanning derives title hints from filenames and recognizes `S01E02` and `1x02`. Only explicitly mapped MP4, M4V and WebM files enter the catalogue. To correct a match, run `map` again. Use `unmap <file-id>` to remove a mapping or `remove-folder <number>` to remove a folder from the allowlist. Stop the server before changing folders and mappings, then launch it again to refresh the index and rotate access.

The local Windows config is `%LOCALAPPDATA%\WatchlistCompanion\config.json`. Override it by placing `--config <file>` before the command. It contains the approved folders and mappings. Keep this file and the TLS private key on the host.

## Start and stop

Provide a PEM certificate (with any required chain) and PEM private key. The certificate's SAN must match the exact DNS name or IP in the catalogue URL and its issuer must be trusted by each receiving device. Use an existing certificate or a development CA you explicitly trust on test devices. The companion does not install certificates or change the trust store.

```powershell
# Local test. The certificate must cover IP 127.0.0.1.
py -3 -m companion serve --cert cert.pem --key key.pem --origin http://127.0.0.1:8765

# LAN example. Replace the private address and DNS name for your network.
py -3 -m companion serve --listen 192.168.0.11 --host media.example.org --cert cert.pem --key key.pem --origin https://aganunu.github.io
```

The default port is `8766`. The default bind address is loopback. A LAN listener requires a specific private IPv4 assigned to the PC. The service rejects wildcard and public binds, rejects public source addresses, and does not configure UPnP, forwarding or the firewall. If Windows blocks access, diagnose first. An operator can separately authorize a narrow inbound rule on a trusted Private network profile.

Once started, copy the private HTTPS URL printed in the console into **Домашний каталог → HTTPS-адрес → Подключить**. Select the source for the movie or episode you mapped. Use `--origin` once for each exact Watchlist origin, without a path. If you use the isolated RC preview, use its HTTPS origin here. The catalogue address is a bearer capability. Share it only with devices you trust and keep the console out of shared logs and screenshots. Existing account QR pairing can transfer the address through its encrypted, short-lived invitation flow. File bytes are served directly to the receiving device.

**Ctrl+C** stops the listener. Restarting invalidates the old catalogue address and all old media URLs. Each returned media URL also expires after two hours by default, independently of the catalogue token. Use `--media-ttl-minutes` to shorten or extend this range. Refresh the catalogue in Watchlist if a seek or retry uses an expired URL.

## Diagnose

```powershell
py -3 -m companion doctor --origin https://aganunu.github.io
```

Paste the catalogue address into the hidden prompt. The probe verifies TLS, exact CORS, JSON and a range request against the first same-server video. For a development CA, add `--ca <CA.pem>` to the probe. This only sets trust for the probe. The browser or TV must independently trust the CA and permit local-network access.

- TLS error: verify the certificate's SAN, trust chain and dates on the receiving device.
- Timeout or refusal: check that the process is still running, the exact port is reachable and the receiving device is on the trusted LAN. Guest Wi-Fi isolation can block connections.
- HTTP 403: check the current private URL and configured origin. Reconnect after a restart.
- HTTP 404 from an existing media link: the file disappeared or changed since indexing. Restart and verify the mapping.
- Catalogue loads, but video fails: check browser codec support, local-network permissions and whether the media URL expired.

## Scope and verification

The read-only server exposes only the catalogue and signed opaque media routes. The catalogue contains the Watchlist target key, format, expiry and URL. It omits local filenames and paths. Files are opened with ancestry and identity checks. Symbolic links, Windows reparse directories, files with external hardlink aliases and unexpected replacements are excluded or denied. Exact CORS, allowed Host validation, TLS, short-lived signatures and no-store responses apply to media access. No telemetry, metadata lookup, uploads, transcode, HLS packaging, LAN discovery, persistent pairing, or background rescans are included.

The test suite uses generated bytes and a synthetic WebM. HTTPS tests verify the fixture CA, ranges and path isolation. A Chromium regression loads the real catalogue through the RC chooser, verifies bytes and native seeking, checks Player v2 source handoff under its existing test fixture, and stops the companion to exercise the app's refresh error. Actual Windows folder-picker use, trusted-LAN TLS, installed iPhone PWA, Android TV codec behavior and firewall approval remain manual acceptance.

## Companion v2 incremental refresh

Opt in by adding `--rescan-seconds 30` to the existing Windows `python -m companion serve` command. The accepted interval is 10–3600 seconds. The default keeps the launch-time snapshot. The refresh worker rereads local folder and mapping choices, scans only permitted roots and checks file/root identity, link flags and stat metadata on each pass. An unchanged file reuses inferred metadata in memory. Ctrl+C cancels work between filesystem operations. Partial or invalid snapshots are never published.

A successful refresh atomically swaps the catalogue. The catalogue address and unchanged media routes stay stable for the process. Deleted or changed media routes are retired; approved current routes are obtained by refreshing the existing catalogue in Watchlist. TLS, Range, allowed Local Network access, Windows reparse-point checks and open-handle validation use the same implementation as v1. Refresh statistics contain counts only.

Local Windows sample with 2,000 small synthetic files, five repetitions each: a complete reindex took 114.5 ms median and a cached refresh 85.9 ms. Every pass still walks and checks the chosen folders. The cache is memory-only. These timings do not model large remote paths, which are outside the supported root policy.
