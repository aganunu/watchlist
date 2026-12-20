package io.github.aganunu.watchlistnative;

import java.io.ByteArrayInputStream;
import java.lang.ref.SoftReference;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** One short-lived trailing MP4 index, only for the same verified torrent file.
 * Never cache the media body, initial response, HLS, or any remote URL.
 */
final class TorrentMp4Index {
    private static final int MAX = 2 * 1024 * 1024;
    private static final long TTL_MS = 300_000;
    private static volatile SoftReference<Entry> last = new SoftReference<>(null);

    private static final class Entry {
        final byte[] key, atom;
        final long total, at;
        Entry(byte[] key, byte[] atom, long total, long at) {
            this.key = key;
            this.atom = atom;
            this.total = total;
            this.at = at;
        }
    }

    private final byte[] key;
    private volatile Entry complete;

    private TorrentMp4Index(byte[] key) { this.key = key; }

    static TorrentMp4Index forTorrent(String scope, String source) {
        if (scope == null || scope.isEmpty() || source == null ||
            (StreamPolicy.validate(source) == null && StreamPolicy.embeddedPath(source) == null) ||
            !java.net.URI.create(source).getPath().toLowerCase(java.util.Locale.ROOT).endsWith(".mp4")) return null;
        try {
            // Includes engine, exact info hash, file index and path. No stored locator.
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            digest.update(scope.getBytes(StandardCharsets.UTF_8));
            digest.update((byte) 0);
            return new TorrentMp4Index(digest.digest(source.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException unavailable) { return null; }
    }

    // A fresh response in this playback must have supplied the same total length.
    ByteArrayInputStream lookup(long offset, long total, long now) {
        Entry hit = last.get();
        if (hit == null || total != hit.total || offset != total - hit.atom.length ||
            now < hit.at || now - hit.at >= TTL_MS || !MessageDigest.isEqual(hit.key, key)) return null;
        return new ByteArrayInputStream(hit.atom);
    }

    // Only called after the ordinary HTTP 206 + Content-Range checks.
    Capture capture(long offset, long length, long total) {
        if (offset <= 0 || length < 16 || length > MAX || total - offset != length) return null;
        return new Capture((int)length, total);
    }

    final class Capture {
        private final int size;
        private final long total;
        private byte[] bytes = new byte[8];
        private int used;

        Capture(int size, long total) { this.size = size; this.total = total; }

        void append(byte[] input, int offset, int length) {
            if (bytes == null) return;
            if (used < 8) {
                int n = Math.min(8 - used, length);
                System.arraycopy(input, offset, bytes, used, n);
                used += n;
                if (used < 8) return;
                ByteBuffer header = ByteBuffer.wrap(bytes);
                if (header.getInt() != size || header.getInt() != 0x6d6f6f76 /* moov */) {
                    bytes = null;
                    return;
                }
                bytes = java.util.Arrays.copyOf(bytes, size);
                offset += n;
                length -= n;
            }
            if (length > size - used) { bytes = null; return; }
            System.arraycopy(input, offset, bytes, used, length);
            used += length;
            if (used == size) {
                complete = new Entry(key, bytes, total, 0);
                bytes = null;
            }
        }
    }

    // A partial read or a stream which never rendered a frame cannot prime a later play.
    boolean rendered(long now) {
        Entry entry = complete;
        if (entry == null) return false;
        complete = null;
        last = new SoftReference<>(new Entry(key, entry.atom, entry.total, now));
        return true;
    }

    void invalidate() {
        complete = null;
        SoftReference<Entry> ref = last;
        Entry hit = ref.get();
        if (hit != null && MessageDigest.isEqual(hit.key, key)) ref.clear();
    }
}
