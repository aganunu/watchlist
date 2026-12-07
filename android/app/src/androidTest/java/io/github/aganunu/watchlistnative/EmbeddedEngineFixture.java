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

    // Instrumentation only: load metainfo from the test runner's private ADB reverse binding.
    static void controlledMedia(android.app.Instrumentation test,String hash,boolean soak) throws Exception {
        check(hash.matches("[a-f0-9]{40}"),"Expected a controlled fixture BTIH");
        EmbeddedTorrServer engine=EmbeddedTorrServer.get(test.getTargetContext());
        engine.retain();
        try {
            echo(engine);
            java.lang.reflect.Method method=EmbeddedTorrServer.class.getDeclaredMethod("connection",String.class,int.class);
            method.setAccessible(true);
            HttpURLConnection add;
            synchronized(engine){add=(HttpURLConnection)method.invoke(engine,"/torrents",15000);}
            try {
                byte[] payload=new JSONObject().put("action","add")
                    .put("link","http://127.0.0.1:18844/open.torrent").put("save_to_db",false)
                    .toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
                add.setDoOutput(true);
                add.setFixedLengthStreamingMode(payload.length);
                add.setRequestProperty("Content-Type","application/json");
                try(java.io.OutputStream out=add.getOutputStream()){out.write(payload);}
                check(add.getResponseCode()==200,"Private fixture metadata registration");
                try(java.io.InputStream in=add.getInputStream()){
                    java.io.ByteArrayOutputStream body=new java.io.ByteArrayOutputStream();
                    byte[] data=new byte[1024];
                    for(int n;(n=in.read(data))!=-1;){
                        body.write(data,0,n);
                        check(body.size()<=4096,"Bounded fixture metadata response");
                    }
                    check(hash.equals(new JSONObject(body.toString("UTF-8")).optString("hash")),"Exact fixture metadata hash");
                }
            } finally {add.disconnect();}
            for(int file=1;file<=(soak?1:2);file++){
                String name=file==1?"BlenderOpen.S01E01.mp4":"BlenderOpen.S01E02.mp4";
                String stream=StreamPolicy.ENGINE+"/stream/"+name+"?link="+hash+"&index="+file+"&play";
                if(soak)NativeDpadFixture.runSoak(test,stream);
                else NativeDpadFixture.run(test,stream);
            }
        } finally {
            engine.release();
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
