package io.github.aganunu.watchlistnative;

/** Pure, SDK-independent policy for the Media3 interface. No network or player side effects. */
public final class NativePlaybackPolicy {
    private NativePlaybackPolicy() {}
    public static final long STALL_MS=20_000L;
    private static final long ADVANCE_MS=500L;
    public static int qualityCap(int value){
        switch(value){case 480:case 720:case 1080:case 2160:return value;default:return 0;}
    }
    public static int maxHeight(int value){int cap=qualityCap(value);return cap==0?Integer.MAX_VALUE:cap;}
    public static String qualityLabel(int value){int cap=qualityCap(value);return cap==0?"Авто":"до "+cap+"p";}
    public static String errorAdvice(String code, boolean refresh){
        if(code==null)code="";
        if(code.startsWith("ERROR_CODE_IO_NETWORK")||code.equals("ERROR_CODE_TIMEOUT"))return "Проверьте сеть и повторите. Позиция сохранена, если видео уже было готово.";
        if(code.equals("ERROR_CODE_IO_BAD_HTTP_STATUS"))return refresh?"Сервер отклонил запрос. Повторите для получения свежей ссылки или выберите другой источник.":"Сервер отклонил запрос. Проверьте доступность ссылки или выберите другой источник.";
        if(code.startsWith("ERROR_CODE_DECOD")||code.startsWith("ERROR_CODE_PARSING")||code.startsWith("ERROR_CODE_VIDEO_FRAME_PROCESSING"))return "Возможно, устройство не поддерживает кодек или контейнер. Попробуйте другой формат или источник.";
        return refresh?"Повторите для запроса свежей ссылки или выберите другой источник.":"Повторите или выберите другой источник.";
    }
    public static boolean validRange(String header,long start){
        if(header==null||header.length()>128||start<0)return false;
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("bytes ([0-9]+)-([0-9]+)/(\\*|[0-9]+)").matcher(header);
        if(!m.matches())return false;
        try{long first=Long.parseLong(m.group(1)),last=Long.parseLong(m.group(2));
            return first==start&&last>=first&&(m.group(3).equals("*")||Long.parseLong(m.group(3))>last);
        }catch(NumberFormatException invalid){return false;}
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
        switch(kind==null?"":kind){
            case "http":return "Сервер ответил HTTP "+http+". "+(refresh?"Повторите для получения свежей ссылки.":"Проверьте ссылку или выберите другой источник.");
            case "redirect":return "Сервер перенаправляет запрос. Плеер разрешает только утверждённый адрес источника.";
            case "range":return "Сервер не подтвердил нужный диапазон байтов. Попробуйте другой источник.";
            case "timeout":return "Сервер не ответил вовремя. Проверьте сеть и повторите.";
            case "scope":return "Запрос за пределами разрешённого источника заблокирован. Выберите совместимый источник.";
            default:return "Запрос видео прерван. Проверьте сеть или выберите другой источник.";
        }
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
