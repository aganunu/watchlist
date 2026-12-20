package io.github.aganunu.watchlistnative;

/** Pure, SDK-independent policy for the Media3 interface. No network or player side effects. */
public final class NativePlaybackPolicy {
    private NativePlaybackPolicy() {}
    public static final long STALL_MS=20_000L;
    private static final long ADVANCE_MS=500L;
    /** Only the original Watchlist picker can substitute a torrent for this playback target. */
    public static boolean offerTorrentChoice(boolean nativeOffer,boolean torrServer,boolean ended,
                                              boolean failed,boolean stalled){
        return nativeOffer&&torrServer&&!ended&&(failed||stalled);
    }
    public static int seekStepSeconds(int value){
        switch(value){case 5:case 10:case 15:case 30:return value;default:return 5;}
    }
    public static int qualityCap(int value){
        switch(value){case 480:case 720:case 1080:case 2160:return value;default:return 0;}
    }
    public static int maxHeight(int value){int cap=qualityCap(value);return cap==0?Integer.MAX_VALUE:cap;}
    public static String qualityLabel(int value){int cap=qualityCap(value);return cap==0?"Авто":"до "+cap+"p";}
    public static long segmentEnd(boolean credits, long from, long to, long position, long duration){
        if(from<0||to<=from||to>604800000L||to-from<2000||to-from>(credits?600000:240000)||to>duration||
            position<from||position>=to||(!credits&&from>900000)||(credits&&duration-to>15000))return -1;
        return to;
    }
    public static String errorAdvice(String code, boolean refresh){
        if(code==null)code="";
        if(code.startsWith("ERROR_CODE_IO_NETWORK")||code.equals("ERROR_CODE_TIMEOUT"))return "Проверьте сеть и повторите. Позиция сохранена, если видео уже было готово.";
        if(code.equals("ERROR_CODE_IO_BAD_HTTP_STATUS"))return refresh?"Сервер отклонил запрос. Повторите для получения свежей ссылки или выберите другой источник.":"Сервер отклонил запрос. Проверьте доступность ссылки или выберите другой источник.";
        if(code.startsWith("ERROR_CODE_DECOD")||code.startsWith("ERROR_CODE_PARSING")||code.startsWith("ERROR_CODE_VIDEO_FRAME_PROCESSING"))return "Возможно, устройство не поддерживает кодек или контейнер. Попробуйте другой формат или источник.";
        return refresh?"Повторите для запроса свежей ссылки или выберите другой источник.":"Повторите или выберите другой источник.";
    }
    /** Delay from HTTP Retry-After, or -1 if the server provided no valid value. */
    public static long retryAfterMs(String header,long now){
        if(header==null||header.length()>80)return -1;
        String value=header.trim();
        if(value.matches("[0-9]+")){
            try{return Math.multiplyExact(Long.parseLong(value),1000L);}
            catch(ArithmeticException|NumberFormatException overflow){return Long.MAX_VALUE;}
        }
        java.text.SimpleDateFormat format=new java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'",java.util.Locale.US);
        format.setTimeZone(java.util.TimeZone.getTimeZone("GMT"));
        format.setLenient(false);
        java.text.ParsePosition pos=new java.text.ParsePosition(0);
        java.util.Date date=format.parse(value,pos);
        return date==null||pos.getIndex()!=value.length()?-1:Math.max(0,date.getTime()-now);
    }
    /** Shared across requests of a single player generation, including HLS segments. */
    public static final class RetryBudget {
        private int attempts;
        public synchronized long reserve(long retryAfterMs){
            long delay=rateLimitDelayMs(attempts,retryAfterMs);
            if(delay>=0)attempts++;
            return delay;
        }
    }
    public static long rateLimitDelayMs(int retries,long retryAfterMs){
        if(retries<0||retries>=2||retryAfterMs>20_000)return -1;
        return Math.max(2_000L<<retries,retryAfterMs);
    }
    /** Wall-clock seconds left at the active speed, or -1 without a finite duration. */
    public static long remainingWallSeconds(long position,long duration,float speed){
        if(duration<=0||position<0||!Float.isFinite(speed)||speed<=0)return -1;
        return (long)Math.ceil(Math.max(0,duration-position)/(1000d*speed));
    }
    public static boolean validRange(String header,long start){
        return partialRange(header,start,-1,-1)!=null;
    }
    public static final class PartialRange {
        public final long length,total;
        private PartialRange(long length,long total){this.length=length;this.total=total;}
    }
    public static PartialRange partialRange(String header,long start,long requested,long advertised){
        if(header==null||header.length()>128||start<0)return null;
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("bytes ([0-9]+)-([0-9]+)/(\\*|[0-9]+)").matcher(header);
        if(!m.matches())return null;
        try{
            long first=Long.parseLong(m.group(1)),last=Long.parseLong(m.group(2));
            if(first!=start||last<first)return null;
            long length=Math.addExact(last-first,1);
            long total=m.group(3).equals("*")?-1:Long.parseLong(m.group(3));
            if(total>=0&&last>=total||requested>=0&&length>requested||advertised>=0&&length!=advertised)return null;
            return new PartialRange(length,total);
        }catch(NumberFormatException|ArithmeticException invalid){return null;}
    }
    public static final class ResourceLength {
        private long bytes=-1;
        synchronized long knownBytes(){return bytes;}
        public synchronized boolean pastEnd(long offset){return bytes>=0&&offset>bytes;}
        public synchronized boolean matches(long observed){
            if(observed<0)return true;
            if(bytes<0)bytes=observed;
            return observed==bytes;
        }
    }
    // An extractor retry can resume at the old cursor if a new MP4 seek
    // fails before the response headers arrive. Retry that open in place.
    public static final class SeekOpen {
        private final boolean eligible;
        private boolean retried;
        public SeekOpen(boolean localMp4,long position,long size) {
            eligible=localMp4&&position>0&&position<size;
        }
        public int timeout(int normal){return eligible?45_000:normal;}
        public boolean retry(boolean interrupted) {
            if(!eligible||interrupted||retried)return false;
            retried=true;
            return true;
        }
        public String timeoutKind(){return eligible?"torrent-seek":"timeout";}
    }
    public static boolean stopTransportRetry(String kind,int http){
        return http==416||"torrent-seek".equals(kind)||"range".equals(kind);
    }
    public static long unsatisfiedRangeSize(String contentRange){
        if(contentRange==null||!contentRange.matches("bytes \\*/[0-9]{1,19}"))return -1;
        try{return Long.parseLong(contentRange.substring("bytes */".length()));}
        catch(NumberFormatException invalid){return -1;}
    }
    public static boolean rangeAtEnd(String contentRange,long position){
        return position>0&&unsatisfiedRangeSize(contentRange)==position;
    }
    public static String rangeFailureDetails(long start,long length,long contentLength,long resourceSize){
        return "Запрошено: "+start+" · длина: "+(length>=0?length:"до конца")+
            " · Content-Length: "+(contentLength>=0?contentLength:"—")+" · размер из Content-Range: "+(resourceSize>=0?resourceSize:"—");
    }
    public static String transportAdvice(String kind,int http,boolean refresh){
        if(http==429)return "Источник ограничил частоту запросов. Подождите перед повтором или выберите другой источник.";
        switch(kind==null?"":kind){
            case "http":return "Сервер ответил HTTP "+http+". "+(refresh?"Повторите для получения свежей ссылки.":"Проверьте ссылку или выберите другой источник.");
            case "redirect":return "Сервер перенаправляет запрос. Плеер разрешает только утверждённый адрес источника.";
            case "range":return "Сервер не подтвердил нужный диапазон байтов. Попробуйте другой источник.";
            case "torrent-seek":return "Раздача не отдала нужный фрагмент. Выберите другую раздачу или повторите.";
            case "timeout":return "Сервер не ответил вовремя. Проверьте сеть и повторите.";
            case "scope":return "Запрос за пределами разрешённого источника заблокирован. Выберите совместимый источник.";
            default:return "Запрос видео прерван. Проверьте сеть или выберите другой источник.";
        }
    }
    /** Apply at most one repeated seek every 400 ms and cap acceleration at 4×. */
    public static int seekRepeatMultiplier(long heldMs,long sinceLastSeekMs) {
        if(heldMs<400||sinceLastSeekMs<400)return 0;
        if(heldMs>=2400)return 4;
        return heldMs>=1200?2:1;
    }

    public static long sleepDeadline(long now, int minutes) {
        return now>=0 && (minutes==15 || minutes==30 || minutes==60) ? now+minutes*60_000L : 0;
    }

    public static boolean sleepExpired(long deadline, long now) {
        return deadline>0 && now>=deadline;
    }

    /** A stall is a lack of observable advancement, not proof of network failure. */
    public static final class BufferMonitor {
        private boolean started;
        private long last,position,buffered;
        public void reset(){started=false;last=position=buffered=0;}
        public boolean observe(long now,long at,long end){
            at=Math.max(0,at);end=Math.max(0,end);
            if(!started||now<last||at<position||end<buffered){started=true;last=now;position=at;buffered=end;return false;}
            if(at-position>=ADVANCE_MS||end-buffered>=ADVANCE_MS){last=now;position=at;buffered=end;}
            return now-last>=STALL_MS;
        }
        public long bufferSeconds(long at,long end){return Math.max(0,Math.max(0,end)-Math.max(0,at))/1000L;}
    }
}
