package io.github.aganunu.watchlistnative;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** GET-only client for explicit parser configurations in the bundled main frame. */
final class ParserSearch {
    static boolean accepts(String endpoint) {
        try {
            URI u = new URI(endpoint);
            if (u.getHost()==null || u.getUserInfo()!=null || u.getQuery()!=null || u.getFragment()!=null) return false;
            String path=u.getRawPath();
            int port;
            switch (path) {
                case "/api/v2.0/indexers/all/results": port=9117; break;
                case "/api/v1/search": port=9696; break;
                case "/search/": case "/torznab/search/": port=8090; break;
                default: return false;
            }
            return ("https".equals(u.getScheme()) && u.getHost().matches("[a-z0-9.-]+\\.[a-z]{2,}")
                    && !u.getHost().matches(".*\\.(local|internal|localhost)"))
                || ("http".equals(u.getScheme()) && u.getPort()==port && "127.0.0.1".equals(u.getHost()));
        } catch (Exception invalid) { return false; }
    }

    static String request(JSONObject message) throws Exception {
        String endpoint=message.getString("endpoint");
        String query=message.getString("query");
        if (!accepts(endpoint) || query.length()>4400 || query.isEmpty()) throw new IllegalArgumentException();
        for (String part:query.split("&")) {
            if (!part.matches("(Query|query|Category%5B%5D|categories|title|title_original|is_serial|year|limit|type)=[a-zA-Z0-9%._*+~-]*"))
                throw new IllegalArgumentException();
        }
        String secret=message.optString("token","");
        if (!message.optString("value","").isEmpty()) {
            // Never return a saved parser key to the page, or use it at a different endpoint.
            if (!secret.isEmpty() || !message.getString("binding").endsWith("|"+endpoint))
                throw new IllegalArgumentException();
            secret=ProviderVault.process(message);
        }
        if (!secret.isEmpty() && !secret.matches("[!-~]{1,200}")) throw new IllegalArgumentException();
        boolean jackett=endpoint.endsWith("/results");
        if (!secret.isEmpty() && !jackett && !endpoint.endsWith("/api/v1/search")) throw new IllegalArgumentException();
        // Only Jackett's own API requires a query credential. Never send it to redirect targets.
        String suffix=jackett && !secret.isEmpty()?"&apikey="+URLEncoder.encode(secret,"UTF-8"):"";
        HttpURLConnection conn=(HttpURLConnection)new URI(endpoint+"?"+query+suffix).toURL().openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(3500);
        conn.setReadTimeout(6000);
        conn.setRequestProperty("Accept","application/json");
        if (!jackett && !secret.isEmpty()) conn.setRequestProperty("X-Api-Key",secret);
        try {
            if (conn.getResponseCode()!=200) throw new IllegalStateException();
            try (InputStream in=conn.getInputStream(); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
                byte[] chunk=new byte[8192];
                int n;
                while ((n=in.read(chunk))!=-1) {
                    if (bytes.size()+n>1572864) throw new IllegalStateException();
                    bytes.write(chunk,0,n);
                }
                String data=new String(bytes.toByteArray(),StandardCharsets.UTF_8);
                // Local indexers can include credentials in download links.
                return secret.isEmpty()?data:data.replace(secret,"").replace(URLEncoder.encode(secret,"UTF-8"),"");
            }
        } finally {conn.disconnect();}
    }
}
