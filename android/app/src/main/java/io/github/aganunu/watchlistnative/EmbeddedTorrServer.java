package io.github.aganunu.watchlistnative;

import android.app.ActivityManager;
import android.content.Context;
import android.content.ComponentCallbacks2;
import android.content.res.Configuration;
import android.os.SystemClock;
import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Application-owned subprocess. Credentials and transient ports stay in native code. */
final class EmbeddedTorrServer implements ComponentCallbacks2 {
    private static final String VERSION = "MatriX.152";
    private static final String OPEN_TORRENT = "https://webtorrent.io/torrents/big-buck-bunny.torrent";
    private static final long IDLE_MS = 90000;
    private static final byte[] READY = "WATCHLIST_TORRSERVER_READY".getBytes(StandardCharsets.US_ASCII);
    private static EmbeddedTorrServer instance;

    static synchronized EmbeddedTorrServer get(Context context) {
        if (instance == null) instance = new EmbeddedTorrServer(context.getApplicationContext());
        return instance;
    }

    private final File executable;
    private final File state;
    private final boolean lowMemory;
    private final ScheduledExecutorService maintenance;
    private volatile Process child;
    private volatile String phase = "idle";
    private volatile String lastFailure = "none";
    private volatile int starts, failures, reclaims;
    private volatile long lastStartMs;
    private int port;
    private String token;
    private volatile long idleSince;
    private long retryAt;
    private final java.util.concurrent.atomic.AtomicInteger leases = new java.util.concurrent.atomic.AtomicInteger();

    private EmbeddedTorrServer(Context context) {
        executable = new File(context.getApplicationInfo().nativeLibraryDir, "libwatchlist_torrserver.so");
        state = new File(context.getFilesDir(), "torrserver-v1");
        ActivityManager manager = context.getSystemService(ActivityManager.class);
        lowMemory = manager != null && (manager.isLowRamDevice() || manager.getMemoryClass() <= 192);
        maintenance = available() ? Executors.newSingleThreadScheduledExecutor() : null;
        if (maintenance != null) {
            maintenance.scheduleWithFixedDelay(this::reapIdle, 10, 10, TimeUnit.SECONDS);
            context.registerComponentCallbacks(this);
        }
    }

    boolean available() {
        return executable.isFile() && executable.canExecute();
    }

    void retain() {
        leases.incrementAndGet();
    }

    void release() {
        idleSince = SystemClock.elapsedRealtime();
        leases.decrementAndGet();
    }

    private synchronized void reapIdle() {
        if (SystemClock.elapsedRealtime() - idleSince >= IDLE_MS) reclaimIdle();
    }

    synchronized boolean reclaimIdle() {
        if (leases.get() != 0 || child == null) return false;
        stop();
        phase = "idle";
        reclaims++;
        record("reclaimed");
        return true;
    }

    String diagnostic() {
        String current = available() ? phase : "abi-or-executable-unavailable";
        if ("ready".equals(current) && !running(child)) current = "child-exited";
        return "state=" + current + " starts=" + starts + " failures=" + failures +
            " lastFailure=" + lastFailure + " startMs=" + lastStartMs + " reclaims=" + reclaims +
            " leases=" + leases.get() + " lowRam=" + lowMemory;
    }

    private void record(String event) {
        // Use only fixed event names and counters. No command line, URL, ports, token or peer data.
        android.util.Log.i("WatchlistEngine", event + " " + diagnostic());
    }

    @Override public void onConfigurationChanged(Configuration configuration) {}

    @Override public void onLowMemory() {
        if (maintenance != null) maintenance.execute(this::reclaimIdle);
    }

    @Override public void onTrimMemory(int level) {
        if (level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_BACKGROUND) onLowMemory();
    }

    private void stop() {
        Process previous = child;
        child = null;
        token = null;
        port = 0;
        if (previous != null) {
            try { previous.getOutputStream().close(); } catch (IOException ignored) {}
            previous.destroy();
            if (android.os.Build.VERSION.SDK_INT < 26) return;
            try {
                if (!previous.waitFor(750, TimeUnit.MILLISECONDS)) {
                    previous.destroyForcibly();
                    previous.waitFor(750, TimeUnit.MILLISECONDS);
                }
            } catch (InterruptedException stopped) {
                previous.destroyForcibly();
                Thread.currentThread().interrupt();
            }
        }
    }

    private static boolean running(Process process) {
        if (process == null) return false;
        try {
            process.exitValue();
            return false;
        } catch (IllegalThreadStateException alive) {
            return true;
        }
    }

    private synchronized void ensureReady() throws IOException {
        if (running(child)) return;
        if (child != null) record("child-exited");
        stop();
        if (!available() || SystemClock.elapsedRealtime() < retryAt) throw new IOException("Engine unavailable");
        if (!(state.isDirectory() || state.mkdirs())) {
            phase = "unavailable";
            lastFailure = "private-directory";
            failures++;
            record("startup-failed");
            throw new IOException("Engine unavailable");
        }
        for (int attempt = 0; attempt < 2; attempt++) {
            long started = SystemClock.elapsedRealtime();
            try {
                start(attempt == 0 ? 5200 : 2800);
                lastStartMs = SystemClock.elapsedRealtime() - started;
                phase = "ready";
                starts++;
                record("started");
                return;
            } catch (IOException | RuntimeException error) {
                lastFailure = phase;
                failures++;
                stop();
                phase = "retry";
                record("startup-failed");
                if (Thread.currentThread().isInterrupted()) break;
            }
        }
        retryAt = SystemClock.elapsedRealtime() + 3000;
        throw new IOException("Engine startup failed");
    }

    private void start(int startupMs) throws IOException {
        phase = "reserve-ports";
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        int peer;
        try (ServerSocket api = new ServerSocket(0, 1, loopback);
             ServerSocket peers = new ServerSocket(0, 1, loopback)) {
            port = api.getLocalPort();
            peer = peers.getLocalPort();
        }
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        token = Base64.encodeToString(secret, Base64.NO_WRAP | Base64.URL_SAFE | Base64.NO_PADDING);
        ProcessBuilder builder = new ProcessBuilder(executable.getAbsolutePath(),
            "--ip", "127.0.0.1", "--port", Integer.toString(port),
            "--torrentaddr", "127.0.0.1:" + peer, "--path", state.getAbsolutePath());
        builder.directory(state);
        builder.redirectErrorStream(true);
        builder.environment().put("WATCHLIST_TORRSERVER_TOKEN", token);
        builder.environment().put("WATCHLIST_LOW_MEMORY", lowMemory ? "1" : "0");
        builder.environment().put("GOMEMLIMIT", lowMemory ? "96MiB" : "160MiB");
        builder.environment().put("GOMAXPROCS", "2");
        phase = "execute";
        child = builder.start();
        phase = "readiness-probe";
        CountDownLatch ready = drainOutput(child);
        long deadline = SystemClock.elapsedRealtime() + startupMs;
        try {
            while (running(child) && SystemClock.elapsedRealtime() < deadline) {
                if (!ready.await(100, TimeUnit.MILLISECONDS)) continue;
                if (!running(child)) break;
                HttpURLConnection probe = connection("/echo", 350);
                try {
                    if (probe.getResponseCode() == 200 && VERSION.equals(read(probe, 128).trim())
                            && running(child)) return;
                } catch (IOException waiting) {
                    // The owned listener can still be finishing initialization.
                } finally {
                    probe.disconnect();
                }
                SystemClock.sleep(80);
            }
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        }
        throw new IOException("Engine did not answer its readiness probe");
    }

    private static CountDownLatch drainOutput(Process process) {
        CountDownLatch ready = new CountDownLatch(1);
        Thread drain = new Thread(() -> {
            try (InputStream output = new BufferedInputStream(process.getInputStream())) {
                int matched = 0;
                for (int next; (next = output.read()) != -1;) {
                    if (next == '\n') {
                        if (matched == READY.length) ready.countDown();
                        matched = 0;
                    } else if (matched >= 0) {
                        matched = matched < READY.length && next == READY[matched] ? matched + 1 : -1;
                    }
                }
            } catch (IOException ignored) {}
        }, "watchlist-torrserver-output");
        drain.setDaemon(true);
        drain.start();
        return ready;
    }

    private HttpURLConnection connection(String path, int timeout) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL("http://127.0.0.1:" + port + path)
            .openConnection(Proxy.NO_PROXY);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(Math.min(timeout, 3000));
        conn.setReadTimeout(timeout);
        conn.setRequestProperty("X-Watchlist-Engine", token);
        return conn;
    }

    synchronized HttpURLConnection mediaConnection(String source) throws IOException {
        String path = StreamPolicy.embeddedPath(source);
        if (path == null) throw new IOException("Invalid engine stream");
        ensureReady();
        return connection(path, 120000);
    }

    String request(JSONObject request) throws Exception {
        String path = request.getString("path");
        JSONObject body = request.optJSONObject("body");
        if ("/torrents".equals(path) && body != null) {
            String action = body.optString("action");
            body = "list".equals(action) ? new JSONObject().put("action", "list")
                : "add".equals(action) ? addBody(body.optString("link")) : null;
            if (body == null) throw new IOException("Invalid torrent request");
        } else if (body != null || !("/echo".equals(path) ||
                path.endsWith("&preload") &&
                StreamPolicy.embeddedPath(StreamPolicy.ENGINE + path.substring(0, path.length() - 8) + "&play") != null)) {
            throw new IOException("Invalid engine request");
        }
        int limit = Math.max(1, Math.min(2 * 1024 * 1024, request.optInt("limit")));
        int timeout = Math.max(100, Math.min(65000, request.optInt("timeout")));
        retain();
        try {
            HttpURLConnection conn;
            synchronized (this) {
                ensureReady();
                conn = connection(path, timeout);
            }
            try {
                if (body != null) {
                    byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
                    conn.setDoOutput(true);
                    conn.setFixedLengthStreamingMode(data.length);
                    conn.setRequestProperty("Content-Type", "application/json");
                    try (OutputStream out = conn.getOutputStream()) { out.write(data); }
                }
                if (conn.getResponseCode() != 200) throw new IOException("Engine request failed");
                return read(conn, limit);
            } finally {
                conn.disconnect();
            }
        } finally {
            release();
        }
    }

    private static JSONObject addBody(String link) throws Exception {
        if (!OPEN_TORRENT.equals(link) && !validMagnet(link)) return null;
        return new JSONObject().put("action", "add").put("link", link).put("save_to_db", true);
    }

    private static boolean validMagnet(String link) {
        if (link.length() > 8192 || !link.startsWith("magnet:?") || link.indexOf('#') >= 0 ||
                link.codePoints().anyMatch(Character::isISOControl)) return false;
        int hashes = 0;
        for (String part : link.substring(8).split("&", -1)) {
            int separator = part.indexOf('=');
            if (separator <= 0) return false;
            String name = part.substring(0, separator);
            if ("xt".equals(name)) {
                if (++hashes != 1 || !part.substring(separator + 1)
                        .replaceAll("(?i)%3a", ":")
                        .matches("(?i)urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})")) return false;
            } else if (!("dn".equals(name) || "tr".equals(name))) {
                return false;
            }
        }
        return hashes == 1;
    }

    private static String read(HttpURLConnection conn, int limit) throws IOException {
        try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) != -1;) {
                if (out.size() + n > limit) throw new IOException("Engine response too large");
                out.write(buffer, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
