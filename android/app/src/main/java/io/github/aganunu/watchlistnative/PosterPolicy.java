package io.github.aganunu.watchlistnative;

import java.net.URI;
import java.util.Locale;

/** A public artwork request, never an arbitrary network proxy. */
final class PosterPolicy {
    static final int LIMIT = 2 * 1024 * 1024;
    static boolean allowed(String method, String value) {
        if (!"GET".equals(method) || value == null || value.length()>350) return false;
        try {
            URI u = new URI(value);
            return "https".equals(u.getScheme()) && "image.tmdb.org".equals(u.getHost()) && u.getPort()==-1 && u.getRawUserInfo()==null && u.getRawQuery()==null && u.getRawFragment()==null && u.getRawPath()!=null && u.getRawPath().matches("/t/p/(?:w92|w154|w185|w342|w500|w780|w1280|original)/[A-Za-z0-9_-]{1,100}\\.(?i:jpg|jpeg|png|webp)");
        } catch(Exception e) { return false; }
    }
    static String mime(String type) {
        if(type==null)return "";
        String s=type.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
        return s.equals("image/jpeg")||s.equals("image/png")||s.equals("image/webp")?s:"";
    }
    static boolean valid(String mime, byte[] b) {
        if(b==null||b.length<12||b.length>LIMIT)return false;
        if("image/jpeg".equals(mime))return (b[0]&255)==255&&(b[1]&255)==216&&(b[2]&255)==255;
        if("image/png".equals(mime))return (b[0]&255)==137&&b[1]==80&&b[2]==78&&b[3]==71&&b[4]==13&&b[5]==10&&b[6]==26&&b[7]==10;
        return "image/webp".equals(mime)&&b[0]==82&&b[1]==73&&b[2]==70&&b[3]==70&&b[8]==87&&b[9]==69&&b[10]==66&&b[11]==80;
    }
    static boolean cacheable(String control) {return control==null||!control.toLowerCase(Locale.ROOT).matches(".*\\b(?:private|no-store|no-cache)\\b.*");}
}
