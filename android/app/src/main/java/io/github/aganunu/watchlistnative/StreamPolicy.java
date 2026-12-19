package io.github.aganunu.watchlistnative;

import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import java.util.Locale;

/** No generic intent parsing: accept only the existing Watchlist direct-stream contract. */
public final class StreamPolicy {
    static final String ENGINE = "https://watchlist-engine.invalid";
    public static final String HOME = "https://aganunu.github.io/watchlist-staging/";
    public static final String NATIVE_HOME = HOME + "index.html?watchlist-native=29";
    public static String bundledAsset(String value,String method) {
        if(!"GET".equals(method)||value==null||value.length()>8192)return null;
        URI uri;
        try {uri=URI.create(value);}catch(IllegalArgumentException e){return null;}
        if(!"https".equals(uri.getScheme())||!"aganunu.github.io".equals(uri.getHost())||
            uri.getPort()!=-1||uri.getRawUserInfo()!=null)return null;
        if("/watchlist-staging/index.html".equals(uri.getRawPath())&&
            java.util.Arrays.asList(uri.getRawQuery()==null?new String[0]:uri.getRawQuery().split("&")).contains("watchlist-native=29"))return "index.html";
        String path=uri.getRawPath();
        if(path==null||!path.startsWith("/watchlist-staging/"))return null;
        String file=path.substring("/watchlist-staging/".length());
        return file.matches("staging-base\\.js|qrcode-generator-1\\.4\\.4\\.js|icon-(180|512)\\.png")?file:null;
    }
    private static final String INTENT_END = "#Intent;scheme=http;action=android.intent.action.VIEW;type=video%2F*;end";
    private static final String INTENT_END_DECODED = "#Intent;scheme=http;action=android.intent.action.VIEW;type=video/*;end";
    private StreamPolicy() {}
    public static boolean trustedPage(String value) {
        if (value == null || value.length() > 8192) return false;
        try {
            URI u = URI.create(value);
            String path = u.getPath();
            return "https".equals(u.getScheme()) && "aganunu.github.io".equals(u.getHost()) &&
                u.getPort() == -1 && u.getRawUserInfo() == null && path != null &&
                (path.equals("/watchlist-staging/") || path.equals("/watchlist-staging/index.html") ||
                    path.equals("/watchlist-staging/v6-beta15.html")) && !path.contains("\\") &&
                !path.contains("%") && path.equals(new URI(null, null, path, null).normalize().getPath());
        } catch (Exception e) { return false; }
    }
    public static String fromIntent(String value) {
        if (value == null || value.length() > 4096 || !value.startsWith("intent://")) return null;
        String suffix = value.endsWith(INTENT_END) ? INTENT_END : value.endsWith(INTENT_END_DECODED) ? INTENT_END_DECODED : null;
        if (suffix == null) return null;
        return validate("http://" + value.substring(9, value.length() - suffix.length()));
    }
    /** Explicitly confirmed remote media only; no generic intents or cleartext LAN expansion. */
    public static String validatePlayback(String value) {
        if (value != null && value.startsWith(ENGINE + "/")) {
            return embeddedPath(value) == null ? null : value;
        }
        String local=validate(value); if(local!=null)return local;
        if(value==null || value.length()>4096 || value.indexOf('\\')>=0 || value.codePoints().anyMatch(c->c<32 || c==127))return null;
        try {
            URI u=URI.create(value);String host=u.getHost();
            if(!"https".equalsIgnoreCase(u.getScheme()) || host==null || u.getRawUserInfo()!=null || u.getRawFragment()!=null || (u.getPort()!=-1 && u.getPort()!=443))return null;
            // Hostnames only; explicit private/literal addresses are not enabled for remote playback.
            host=host.toLowerCase(Locale.ROOT);
            if ("watchlist-engine.invalid".equals(host)) return null;
            if(!host.matches("[a-z0-9][a-z0-9.-]*\\.[a-z][a-z0-9-]*") || host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal"))return null;
            return u.toASCIIString();
        }catch(Exception e){return null;}
    }
    public static boolean mediaRequestAllowed(String source,String request) {
        if (embeddedPath(source) != null) return source.equals(request);
        if(validatePlayback(source)==null||request==null||request.length()>8192||
           request.indexOf('\\')>=0||request.codePoints().anyMatch(Character::isISOControl))return false;
        try{
            URI origin=URI.create(source), destination=URI.create(request);
            if(destination.getHost()==null||destination.getRawUserInfo()!=null||destination.getRawFragment()!=null||
               !origin.getScheme().equalsIgnoreCase(destination.getScheme())||
               !origin.getHost().equalsIgnoreCase(destination.getHost())||port(origin)!=port(destination))return false;
            if(!"http".equalsIgnoreCase(origin.getScheme()))return true;
            if(source.equals(request))return true;
            String path=destination.getRawPath();
            return path!=null&&path.matches("/stream/(?:[a-zA-Z0-9_~-]+/)*[a-zA-Z0-9_~.-]+")&&
                !path.endsWith("/.")&&!path.endsWith("/..");
        }catch(IllegalArgumentException invalid){return false;}
    }
    private static int port(URI uri){
        return uri.getPort()!=-1?uri.getPort():"https".equalsIgnoreCase(uri.getScheme())?443:80;
    }
    public static String normalizeFormat(String value) {
        return "hls".equals(value)||"mp4".equals(value)||"webm".equals(value)?value:"auto";
    }
    static String embeddedPath(String value) {
        if (value == null || !value.startsWith(ENGINE + "/stream/") || value.length() > 4096) return null;
        String path = value.substring(ENGINE.length());
        // Apply the same file and exact query grammar as the external progressive route.
        if (validateStream("http://127.0.0.1:8090" + path, true) == null) return null;
        return path;
    }

    public static String validate(String value) {
        return validateStream(value, false);
    }

    private static String validateStream(String value, boolean embedded) {
        if (value == null || value.length() > 4096 || value.indexOf(';') >= 0) return null;
        try {
            URI u = URI.create(value);
            if (!"http".equals(u.getScheme()) || !("127.0.0.1".equals(u.getHost()) || "localhost".equals(u.getHost())) ||
                u.getPort() != 8090 || u.getRawUserInfo() != null || u.getRawFragment() != null) return null;
            String path = u.getPath();
            if (path == null || !path.startsWith("/stream/") || path.length() <= 8) return null;
            String file = path.substring(8);
            if (file.contains("/") || file.contains("\\") || file.contains("%") || file.contains(";") || file.codePoints().anyMatch(c -> c < 32 || c == 127)) return null;
            if (!file.toLowerCase(Locale.ROOT).matches(embedded ? ".+\\.(mp4|m4v|webm|mkv|avi)" : ".+\\.(mp4|webm|mkv|avi)")) return null;
            String raw = u.getRawQuery(); if (raw == null) return null;
            Map<String,String> q = new HashMap<>();
            for (String part : raw.split("&", -1)) {
                int sep = part.indexOf('=');
                String k = sep < 0 ? part : part.substring(0, sep);
                String v = sep < 0 ? "" : part.substring(sep + 1);
                if (!k.matches("link|index|play") || q.put(k, v) != null) return null;
            }
            if (q.size() != 3 || !q.getOrDefault("link", "").matches("[0-9a-fA-F]{40}") ||
                !q.getOrDefault("index", "").matches("[0-9]{1,6}") || !"".equals(q.get("play"))) return null;
            if (Integer.parseInt(q.get("index")) <= 0) return null;
            return u.toASCIIString();
        } catch (Exception e) { return null; }
    }
}
