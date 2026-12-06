import io.github.aganunu.watchlistnative.StreamPolicy;
public class StreamPolicyTest {
    static int count;
    static void check(boolean condition,String name){if(!condition)throw new AssertionError(name);count++;System.out.println("PASS "+name);}
    public static void main(String[] args){
        String hash="dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c";
        String url="http://127.0.0.1:8090/stream/Big%20Buck%20Bunny.mp4?link="+hash+"&index=2&play";
        String suffix="#Intent;scheme=http;action=android.intent.action.VIEW;type=video%2F*;end";
        String intent="intent://"+url.substring(7)+suffix;
        check(url.equals(StreamPolicy.validate(url)),"real TV MP4 URL");
        check(url.equals(StreamPolicy.fromIntent(intent)),"exact Beta 25.2 intent");
        check(url.equals(StreamPolicy.fromIntent(intent.replace("%2F*","/*"))),"decoded MIME intent");
        check(StreamPolicy.validate(url.replace("127.0.0.1","localhost"))!=null,"localhost");
        check(StreamPolicy.validate(url.replace(".mp4", ".mkv"))!=null,"local MKV policy");
        check(StreamPolicy.validate(url.replace("127.0.0.1","192.168.1.1"))==null,"reject LAN");
        check(StreamPolicy.validate(url.replace("127.0.0.1","example.org"))==null,"reject public host");
        check(StreamPolicy.validate(url.replace("127.0.0.1","user@127.0.0.1"))==null,"reject credentials");
        check(StreamPolicy.validate(url.replace(":8090",":80"))==null,"reject other port");
        check(StreamPolicy.validate(url.replace("/stream/","/settings/"))==null,"reject settings path");
        check(StreamPolicy.validate(url.replace("/stream/","/stream/%2e%2e%2f"))==null,"reject encoded traversal");
        check(StreamPolicy.validate(url.replace(hash,"magnet"))==null,"reject arbitrary locator");
        check(StreamPolicy.validate(url.replace("index=2","index=0"))==null,"reject zero index");
        check(StreamPolicy.validate(url+"&index=3")==null,"reject duplicate index");
        check(StreamPolicy.validate(url+"&save")==null,"reject extra write flag");
        check(StreamPolicy.validate(url.replace("&play","&preload"))==null,"reject preload action");
        check(StreamPolicy.validate(url+"#fragment")==null,"reject stream fragment");
        check(StreamPolicy.fromIntent(intent.replace(";end",";package=evil;end"))==null,"reject package injection");
        check(StreamPolicy.fromIntent(intent.replace("android.intent.action.VIEW","android.intent.action.SEND"))==null,"reject alternative action");
        check(StreamPolicy.trustedPage(StreamPolicy.HOME+"?staging=1#home"),"staging navigation");
        String approvedMedia="https://example.net/watch/master.m3u8";
        check(StreamPolicy.mediaRequestAllowed(approvedMedia,"https://example.net:443/watch/track.ts"),"same origin segment");
        check(!StreamPolicy.mediaRequestAllowed(approvedMedia,"https://cdn.example.net/watch/track.ts"),"reject a different media origin");
        check(!StreamPolicy.mediaRequestAllowed(approvedMedia,"https://example.net:8443/watch/track.ts"),"reject a different media port");
        check(!StreamPolicy.mediaRequestAllowed(approvedMedia,"http://example.net/watch/track.ts"),"reject transport downgrade");
        check(!StreamPolicy.mediaRequestAllowed(approvedMedia,"file:///sdcard/track.ts"),"reject local file from manifest");
        String loop="http://127.0.0.1:8090/stream/fixture.mp4?link=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&index=2&play";
        check(StreamPolicy.mediaRequestAllowed(loop,"http://127.0.0.1:8090/stream/fixture.ts"),"allow loopback segment within stream");
        check(!StreamPolicy.mediaRequestAllowed(loop,"http://127.0.0.1:8090/stream/../settings"),"reject local traversal");
        check(!StreamPolicy.mediaRequestAllowed(loop,"http://localhost:8090/stream/fixture.ts"),"reject loopback host alias");

        check(!StreamPolicy.trustedPage(StreamPolicy.HOME+"nested/frame.html"),"reject unrelated staged document");
        check("index.html".equals(StreamPolicy.bundledAsset(StreamPolicy.NATIVE_HOME+"#profile","GET")),"bundled native shell");
        check(StreamPolicy.bundledAsset(StreamPolicy.HOME+"index.html?watchlist-native=290","GET")==null,"refuse near-match bundle selector");
        check(StreamPolicy.bundledAsset(StreamPolicy.NATIVE_HOME,"POST")==null,"never intercept writes");
        check(StreamPolicy.bundledAsset("https://aganunu.github.io/watchlist/index.html?watchlist-native=29","GET")==null,"never intercept production");
        check("staging-base.js".equals(StreamPolicy.bundledAsset(StreamPolicy.HOME+"staging-base.js","GET")),"serve only named fixture");

        check(!StreamPolicy.trustedPage("https://aganunu.github.io/watchlist/"),"reject production navigation");
        check(!StreamPolicy.trustedPage("https://aganunu.github.io.evil.test/watchlist-staging/"),"reject lookalike origin");
        check(!StreamPolicy.trustedPage(StreamPolicy.HOME+"../watchlist/"),"reject traversal");
        check(!StreamPolicy.trustedPage(StreamPolicy.HOME+"%2e%2e/watchlist/"),"reject encoded traversal");
        String mp4="https://media.w3.org/2010/05/bunny/trailer.mp4";
        check(mp4.equals(StreamPolicy.validatePlayback(mp4)),"HTTPS MP4");
        check(StreamPolicy.validatePlayback("https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8")!=null,"HTTPS HLS");
        check(StreamPolicy.validatePlayback(url).equals(url),"local policy preserved");
        check(StreamPolicy.validatePlayback("https://example.com/v.mp4?token=abc%2Bdef&n=2")!=null,"HTTPS signed query");
        check(StreamPolicy.validatePlayback("http://example.com/v.mp4")==null,"reject remote cleartext");
        check(StreamPolicy.validatePlayback("https://user:pass@example.com/v.mp4")==null,"reject remote credentials");
        check(StreamPolicy.validatePlayback("https://example.com/v.mp4#x")==null,"reject fragment");
        check(StreamPolicy.validatePlayback("https://example.com:8443/v.mp4")==null,"reject nonstandard port");
        check(StreamPolicy.validatePlayback("https://127.0.0.1/v.mp4")==null,"reject literal address");
        check(StreamPolicy.validatePlayback("https://192.168.1.1/v.mp4")==null,"reject LAN literal");
        check(StreamPolicy.validatePlayback("https://server.local/v.mp4")==null,"reject local name");
        check(StreamPolicy.validatePlayback("file:///sdcard/video.mp4")==null,"reject file URI");
        check(StreamPolicy.validatePlayback("intent://example.com/x")==null,"reject arbitrary intent");
        String engine=url.replace("http://127.0.0.1:8090","https://watchlist-engine.invalid").replace(".mp4",".mkv");
        check(engine.equals(StreamPolicy.validatePlayback(engine)),"embedded MKV route");
        check(StreamPolicy.mediaRequestAllowed(engine, engine),"allow exact embedded Range resource");
        check(!StreamPolicy.mediaRequestAllowed(engine, engine.replace("index=2","index=3")),"reject another embedded file");
        check(!StreamPolicy.mediaRequestAllowed(engine, url),"reject embedded-to-external transition");
        check(StreamPolicy.validatePlayback(engine.replace("/stream/","/torrents/"))==null,"reject embedded API as media");
        check(StreamPolicy.validatePlayback(engine+"&save")==null,"reject embedded write flag");
        check(StreamPolicy.validatePlayback(engine.replace(".invalid/",".invalid:443/"))==null,"reject virtual host alias");
        check("hls".equals(StreamPolicy.normalizeFormat("hls")),"HLS explicit format");
        check("auto".equals(StreamPolicy.normalizeFormat("unexpected")),"unknown format fallback");
        System.out.println("RESULT: "+count+" checks passed");
    }
}
