package io.github.aganunu.watchlistnative;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.util.LruCache;
import java.net.URL;
import java.net.HttpURLConnection;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;

/** Native fallback for exact public TMDB images. No account headers, no redirects, no TLS exceptions. */
final class PosterLoader {
    private static final long TTL=300000L;
    private static final class Entry {
        final byte[] bytes;final String mime;final long expires;
        Entry(byte[] b,String m){bytes=b;mime=m;expires=android.os.SystemClock.elapsedRealtime()+TTL;}
    }
    private final LruCache<String,Entry> cache=new LruCache<String,Entry>(6*1024*1024){@Override protected int sizeOf(String k,Entry v){return v.bytes.length;}};
    private final Semaphore slots=new Semaphore(3);
    private final AtomicInteger ok=new AtomicInteger(),errors=new AtomicInteger(),hits=new AtomicInteger();
    private volatile String last="запросов ещё не было";
    String diagnostic(){return "TMDB изображения: получено "+ok.get()+", из памяти "+hits.get()+", ошибок "+errors.get()+" · "+last;}
    void clear(){cache.evictAll();}
    private WebResourceResponse response(Entry e){
        Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("Access-Control-Allow-Origin","*");
        return new WebResourceResponse(e.mime,null,200,"OK",headers,new ByteArrayInputStream(e.bytes));
    }
    WebResourceResponse intercept(WebResourceRequest r){
        String address=r.getUrl().toString();
        if(!PosterPolicy.allowed(r.getMethod(),address))return null;
        Entry hit=cache.get(address);if(hit!=null){if(hit.expires>android.os.SystemClock.elapsedRealtime()){hits.incrementAndGet();return response(hit);}cache.remove(address);}
        if(!slots.tryAcquire())return null;
        HttpURLConnection c=null;
        long started=android.os.SystemClock.elapsedRealtime();
        try{
            c=(HttpURLConnection)new URL(address).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(5000);c.setReadTimeout(5000);c.setUseCaches(false);
            c.setRequestProperty("Accept","image/jpeg,image/png,image/webp");c.setRequestProperty("Accept-Encoding","identity");
            int status=c.getResponseCode();if(status!=200){errors.incrementAndGet();last="HTTP "+status;return null;}
            String mime=PosterPolicy.mime(c.getContentType());if(mime.isEmpty()||c.getContentLength()>PosterPolicy.LIMIT){errors.incrementAndGet();last="неподдерживаемый тип или размер";return null;}
            long deadline=android.os.SystemClock.elapsedRealtime()+10000L;
            ByteArrayOutputStream out=new ByteArrayOutputStream();try(InputStream in=c.getInputStream()){
                byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>PosterPolicy.LIMIT||android.os.SystemClock.elapsedRealtime()>deadline)throw new java.io.IOException("Artwork bound");out.write(buf,0,n);}
            }
            byte[] data=out.toByteArray();if(!PosterPolicy.valid(mime,data)){errors.incrementAndGet();last="неверные данные изображения";return null;}
            Entry e=new Entry(data,mime);if(PosterPolicy.cacheable(c.getHeaderField("Cache-Control")))cache.put(address,e);ok.incrementAndGet();last="HTTP 200 · "+mime+" · "+(android.os.SystemClock.elapsedRealtime()-started)+" мс";return response(e);
        }catch(Exception e){errors.incrementAndGet();last=e instanceof javax.net.ssl.SSLException?"ошибка TLS":e instanceof java.net.SocketTimeoutException?"тайм-аут":e instanceof java.net.UnknownHostException?"ошибка DNS":"сетевая ошибка или лимит";return null;}
        finally{if(c!=null)c.disconnect();slots.release();}
    }
}
