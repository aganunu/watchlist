package io.github.aganunu.watchlistnative;

import android.net.Uri;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSpec;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/** Enforces the same approved transport on the manifest, segments and keys. */
@UnstableApi
final class ScopedMediaDataSource extends BaseDataSource {
    /** Only allowlisted reason and HTTP code cross the transport boundary; never an address. */
    static final class Failure extends IOException {
        final String kind;final int http;final String rangeDetails;final long retryAfterMs;
        Failure(String kind,int http){this(kind,http,"");}
        Failure(String kind,int http,String rangeDetails){this(kind,http,rangeDetails,-1);}
        Failure(String kind,int http,String rangeDetails,long retryAfterMs){
            super("Approved media request: "+kind+(http>0?" HTTP "+http:""));
            this.kind=kind;this.http=http;this.rangeDetails=rangeDetails;this.retryAfterMs=retryAfterMs;
        }
    }
    private final String source;
    private final EmbeddedTorrServer engine;
    private final java.util.function.Consumer<String> trace;
    private final NativePlaybackPolicy.ResourceLength resourceLength;
    private final NativePlaybackPolicy.RetryBudget budget;
    private final java.util.function.LongConsumer waiting;
    private final TorrentMp4Index movieIndex;
    private TorrentMp4Index.Capture capture;
    private HttpURLConnection connection;
    private InputStream stream;
    private Uri uri;
    private boolean started;
    private long remaining;

    ScopedMediaDataSource(EmbeddedTorrServer engine,String source,NativePlaybackPolicy.ResourceLength resourceLength,
            NativePlaybackPolicy.RetryBudget budget,TorrentMp4Index movieIndex,java.util.function.LongConsumer waiting,java.util.function.Consumer<String> trace) {
        super(true);
        this.source = source;
        this.engine = engine;
        this.trace = trace;
        this.budget=budget;
        this.movieIndex=movieIndex;
        this.waiting=waiting;
        this.resourceLength=resourceLength;
    }

    @Override public long open(DataSpec spec) throws IOException {
        if (spec.httpMethod != DataSpec.HTTP_METHOD_GET ||
            !StreamPolicy.mediaRequestAllowed(source,spec.uri.toString())) {
            throw new Failure("scope",0);
        }
        transferInitializing(spec);
        try {
            boolean sameResource=resourceLength!=null&&source.equals(spec.uri.toString());
            if(movieIndex!=null&&sameResource&&resourceLength.pastEnd(spec.position))throw new Failure("range",0);
            if(movieIndex!=null&&sameResource&&spec.position>0&&spec.length==C.LENGTH_UNSET){
                java.io.ByteArrayInputStream hit=movieIndex.lookup(spec.position,resourceLength.knownBytes(),
                    android.os.SystemClock.elapsedRealtime());
                if(hit!=null){
                    stream=hit;
                    remaining=hit.available();
                    uri=spec.uri;
                    started=true;
                    transferStarted(spec);
                    trace.accept("mp4-index hit");
                    return remaining;
                }
            }
            // Retry the same immutable DataSpec before handing a failed seek back
            // to the extractor. Its previous read may have ended at the WebM tail.
            NativePlaybackPolicy.SeekOpen seek=new NativePlaybackPolicy.SeekOpen(
                movieIndex!=null&&sameResource,spec.position,sameResource?resourceLength.knownBytes():-1);
            int response;
            for(;;){
                connection = engine == null ? (HttpURLConnection) new URL(spec.uri.toString()).openConnection()
                    : engine.mediaConnection(spec.uri.toString());
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(25000);
                connection.setReadTimeout(seek.timeout(engine != null || StreamPolicy.validate(source) != null ? 120000 : 30000));
                connection.setRequestProperty("Accept-Encoding","identity");
                if (spec.position > 0 || spec.length != C.LENGTH_UNSET) {
                    String end = spec.length == C.LENGTH_UNSET ? "" : Long.toString(Math.addExact(spec.position,spec.length-1));
                    connection.setRequestProperty("Range","bytes="+spec.position+"-"+end);
                }
                try {
                    response = connection.getResponseCode();
                } catch(java.net.SocketTimeoutException timeout) {
                    if(Thread.currentThread().isInterrupted())throw timeout;
                    trace.accept("open-timeout");
                    if(!seek.retry(Thread.currentThread().isInterrupted()))throw new Failure(seek.timeoutKind(),0);
                    connection.disconnect();
                    connection=null;
                    trace.accept("retry-range rangeStart="+spec.position);
                    continue;
                }
                trace.accept("http="+response+" rangeStart="+spec.position+" requestedLength="+spec.length+
                    " contentLength="+connection.getContentLengthLong());
                if(response!=429)break;
                long retryAfter=NativePlaybackPolicy.retryAfterMs(connection.getHeaderField("Retry-After"),System.currentTimeMillis());
                long delay=budget.reserve(retryAfter);
                if(delay<0)throw new Failure("http",429,"",retryAfter);
                connection.disconnect();
                connection=null;
                waiting.accept(delay);
                // Media3 loader thread only. Back and seek interrupt this wait.
                try { Thread.sleep(delay); }
                catch(InterruptedException cancelled){
                    Thread.currentThread().interrupt();
                    throw new java.io.InterruptedIOException();
                }
            }
            String contentRange=connection.getHeaderField("Content-Range");
            long length=connection.getContentLengthLong();
            if(response==416&&NativePlaybackPolicy.rangeAtEnd(contentRange,spec.position)&&
                (!sameResource||resourceLength.matches(spec.position))){
                // A verified read exactly at EOF is a successful empty read. An
                // out-of-bounds offset or an unverified 416 remains an error.
                uri=spec.uri;
                remaining=0;
                started=true;
                transferStarted(spec);
                return remaining;
            }
            if(response==416){
                long size=NativePlaybackPolicy.unsatisfiedRangeSize(connection.getHeaderField("Content-Range"));
                throw new Failure("http",416,NativePlaybackPolicy.rangeFailureDetails(
                    spec.position,spec.length,connection.getContentLengthLong(),size));
            }
            if (response != 200 && response != 206) {
                throw new Failure(response>=300&&response<400?"redirect":"http",response);
            }
            if(response==206){
                NativePlaybackPolicy.PartialRange range=NativePlaybackPolicy.partialRange(contentRange,spec.position,spec.length,length);
                if(range==null||sameResource&&!resourceLength.matches(range.total))throw new Failure("range",0);
                length=range.length;
                if(movieIndex!=null&&sameResource&&spec.length==C.LENGTH_UNSET)
                    capture=movieIndex.capture(spec.position,length,range.total);
            }else if(sameResource&&!resourceLength.matches(length))throw new Failure("range",0);
            stream = connection.getInputStream();
            long skip = response == 200 ? spec.position : 0;
            if (skip > 0) {
                // Permit a small fallback for origins that ignore Range.
                if (skip > 8L*1024*1024) throw new Failure("range",0);
                byte[] buffer = new byte[8192];
                while (skip > 0) {
                    int n = stream.read(buffer,0,(int)Math.min(skip,buffer.length));
                    if (n < 0) throw new EOFException();
                    skip -= n;
                }
            }
            long available=length>=0?Math.max(0,length-(response==200?spec.position:0)):C.LENGTH_UNSET;
            remaining=spec.length==C.LENGTH_UNSET?available:
                available==C.LENGTH_UNSET?spec.length:Math.min(spec.length,available);
            uri = spec.uri;
            started = true;
            transferStarted(spec);
            return remaining;
        } catch (IOException | RuntimeException failure) {
            try { close(); } catch (IOException ignored) {}
            // Don't propagate provider exceptions containing signed URLs.
            if (failure instanceof java.io.InterruptedIOException && Thread.currentThread().isInterrupted())throw new java.io.InterruptedIOException();
            if (failure instanceof EOFException) throw new EOFException("Unexpected end of media");
            if(failure instanceof Failure)throw (Failure)failure;
            if(failure instanceof java.net.SocketTimeoutException){trace.accept("open-timeout");throw new Failure("timeout",0);}
            throw new Failure("network",0);
        }
    }

    @Override public int read(byte[] buffer,int offset,int length) throws IOException {
        if (length == 0) return 0;
        if (remaining == 0) return C.RESULT_END_OF_INPUT;
        try {
            int count = stream.read(buffer,offset,remaining == C.LENGTH_UNSET ? length : (int)Math.min(length,remaining));
            if (count < 0) {
                if (remaining > 0) throw new Failure("range",0);
                return C.RESULT_END_OF_INPUT;
            }
            if(capture!=null)capture.append(buffer,offset,count);
            if (remaining != C.LENGTH_UNSET) remaining -= count;
            bytesTransferred(count);
            return count;
        } catch (IOException failure) {
            if(failure instanceof Failure)throw failure;
            if(failure instanceof EOFException)throw new Failure("range",0);
            throw new Failure(failure instanceof java.net.SocketTimeoutException?"timeout":"network",0);
        }
    }

    @Override public Uri getUri() { return uri; }

    @Override public Map<String,List<String>> getResponseHeaders() {
        return connection == null ? Collections.emptyMap() : connection.getHeaderFields();
    }

    @Override public void close() throws IOException {
        try {
            if (stream != null) stream.close();
        } catch (IOException failure) {
            throw new IOException("Could not close media stream");
        } finally {
            stream=null;uri=null;capture=null;
            if (connection != null) {connection.disconnect();connection=null;}
            if (started) {started=false;transferEnded();}
        }
    }
}
