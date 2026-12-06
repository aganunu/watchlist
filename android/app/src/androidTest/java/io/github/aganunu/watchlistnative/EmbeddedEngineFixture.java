package io.github.aganunu.watchlistnative;

import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import java.lang.reflect.Field;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/** Runs under the installed APK UID. No public media or settings writes. */
final class EmbeddedEngineFixture {
    private static final String STREAM = StreamPolicy.ENGINE +
        "/stream/fixture.mp4?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=1&play";

    static void run(Context context) throws Exception {
        EmbeddedTorrServer engine = EmbeddedTorrServer.get(context);
        check(engine.available(), "Packaged engine is executable");
        try {
            echo(engine);
            new JSONArray(engine.request(
                new JSONObject().put("path", "/torrents").put("limit", 2 * 1024 * 1024)
                    .put("timeout", 5000).put("body", new JSONObject().put("action", "list"))));
            HttpURLConnection original = engine.mediaConnection(STREAM);
            int port = original.getURL().getPort();
            String oldToken = original.getRequestProperty("X-Watchlist-Engine");
            original.disconnect();
            check(port != 8090, "Engines can coexist");
            check(status(port, null) == 401, "Anonymous access denied");
            try {
                engine.request(new JSONObject().put("path", "/settings"));
                throw new AssertionError("Native bridge accepted a settings request");
            } catch (java.io.IOException expected) {}

            engine.retain();
            try {
                check(!engine.reclaimIdle(), "Memory reclaim preserves playback lease");
            } finally {
                engine.release();
            }

            // Instrumentation fault injection only. No process command or identifier leaves the APK.
            Field process = EmbeddedTorrServer.class.getDeclaredField("child");
            process.setAccessible(true);
            Process owned = (Process) process.get(engine);
            if (Build.VERSION.SDK_INT >= 26) owned.destroyForcibly();
            else owned.destroy();
            long until = SystemClock.elapsedRealtime() + 3000;
            while (alive(owned) && SystemClock.elapsedRealtime() < until) SystemClock.sleep(25);
            check(!alive(owned), "Simulated child crash");
            echo(engine);
            HttpURLConnection replacement = engine.mediaConnection(STREAM);
            try {
                check(status(replacement.getURL().getPort(), oldToken) == 401, "Previous token rejected");
                check(status(replacement.getURL().getPort(),
                     replacement.getRequestProperty("X-Watchlist-Engine")) == 200, "Replacement process ready");
            } finally {
                replacement.disconnect();
            }
            check(engine.reclaimIdle(), "Inactive engine reclaimed");
            echo(engine);
        } finally {
            engine.reclaimIdle();
        }
    }

    private static int status(int port, String token) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL("http://127.0.0.1:" + port + "/echo")
            .openConnection(Proxy.NO_PROXY);
        try {
            conn.setConnectTimeout(1500);
            conn.setReadTimeout(1500);
            conn.setInstanceFollowRedirects(false);
            if (token != null) conn.setRequestProperty("X-Watchlist-Engine", token);
            return conn.getResponseCode();
        } finally {
            conn.disconnect();
        }
    }

    private static boolean alive(Process child) {
        try {
            child.exitValue();
            return false;
        } catch (IllegalThreadStateException running) {
            return true;
        }
    }

    private static void echo(EmbeddedTorrServer engine) throws Exception {
        check("MatriX.152".equals(engine.request(new JSONObject().put("path", "/echo")
            .put("limit", 128).put("timeout", 3000)).trim()), "Authenticated version response");
    }

    private static void check(boolean passed, String label) {
        if (!passed) throw new AssertionError(label);
    }
}
