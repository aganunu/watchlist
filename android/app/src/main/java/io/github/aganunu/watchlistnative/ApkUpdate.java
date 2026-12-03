package io.github.aganunu.watchlistnative;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.CancellationException;
import org.json.JSONObject;

final class ApkUpdate {
    static final String CHANNEL="staging";
    static final String ROOT=StreamPolicy.HOME+"updates/";
    static final long MAX=95L*1024*1024;
    static final long RESERVE=32L*1024*1024;

    static final class Release {
        final String name,sha,source,notes;
        final long version,size;
        Release(JSONObject data,String installedPackage) throws Exception {
            if(data.getInt("schema")!=1||!CHANNEL.equals(data.getString("channel"))||
                !installedPackage.equals(data.getString("applicationId"))) throw fail("Манифест другого приложения или канала.");
            version=data.getLong("versionCode");size=data.getLong("size");
            name=data.getString("versionName");sha=data.getString("sha256");
            source=data.getString("sourceSha");notes=data.getString("notes");
            if(version<1||version>Integer.MAX_VALUE||size<1||size>MAX||!sha.matches("[a-f0-9]{64}")||
                !source.matches("[a-f0-9]{40}")||!name.matches("[A-Za-z0-9._-]{1,80}")||notes.length()>8000)
                throw fail("Некорректные метаданные сборки.");
        }
        String url(){return ROOT+"watchlist-"+version+".apk";}
    }

    static final class Task {
        volatile boolean cancelled;
        volatile HttpURLConnection connection;
        void check(){if(cancelled||Thread.currentThread().isInterrupted())throw new CancellationException();}
        void cancel(){cancelled=true;}
    }
    interface Progress {void update(int percent);}
    static IOException fail(String text){return new IOException(text);}
    static long version(PackageInfo info){return Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;}

    static PackageInfo installed(Context context) throws Exception {
        return context.getPackageManager().getPackageInfo(context.getPackageName(),
            Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES);
    }
    static byte[] pin(PackageInfo installed) throws Exception {
        Signature[] signatures=Build.VERSION.SDK_INT>=28&&installed.signingInfo!=null?
            installed.signingInfo.getApkContentsSigners():installed.signatures;
        if(signatures==null||signatures.length!=1)throw fail("Невозможно определить сертификат установленной версии.");
        return signatures[0].toByteArray();
    }

    static Release check(Context context,Task task) throws Exception {
        ByteArrayOutputStream manifest=new ByteArrayOutputStream();
        copy(ROOT+"android-staging.json",manifest,16384,-1,task,value->{},null);
        return new Release(new JSONObject(manifest.toString("UTF-8")),context.getPackageName());
    }

    static File download(Context context,Release release,Task task,Progress progress) throws Exception {
        PackageInfo current=installed(context);
        if(release.version<=version(current))throw fail("Установлена такая же или более новая версия.");
        File dir=new File(context.getCacheDir(),"updates");
        if(!dir.isDirectory()&&!dir.mkdirs())throw fail("Не удалось подготовить место для обновления.");
        if(dir.getUsableSpace()<release.size+RESERVE)throw fail("Недостаточно свободного места.");
        File archive=File.createTempFile("watchlist-",".apk",dir);
        boolean verified=false;
        try {
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            try(FileOutputStream output=new FileOutputStream(archive)){
                copy(release.url(),output,release.size,release.size,task,progress,hash);
            }
            task.check();
            verify(context,current,release,archive,hash.digest());
            task.check();
            verified=true;
            return archive;
        } finally {
            if(!verified)archive.delete();
        }
    }

    static void verify(Context context,PackageInfo current,Release release,File archive,byte[] digest) throws Exception {
        if(!MessageDigest.isEqual(hex(release.sha),digest)||archive.length()!=release.size)
            throw fail("Контрольная сумма или размер APK не совпадают.");
        ApkVerifier.Result result=new ApkVerifier.Builder(archive)
            .setMinCheckedPlatformVersion(Build.VERSION.SDK_INT)
            .setMaxCheckedPlatformVersion(Build.VERSION.SDK_INT).build().verify();
        if(!result.isVerified()||(!result.isVerifiedUsingV2Scheme()&&!result.isVerifiedUsingV3Scheme())||
            result.getSignerCertificates().size()!=1||
            !MessageDigest.isEqual(pin(current),result.getSignerCertificates().get(0).getEncoded()))
            throw fail("APK повреждён или подписан другим сертификатом.");
        PackageInfo packageInfo=context.getPackageManager().getPackageArchiveInfo(archive.getPath(),0);
        if(packageInfo==null||!context.getPackageName().equals(packageInfo.packageName)||
            version(packageInfo)!=release.version||version(packageInfo)<=version(current)||
            !release.name.equals(packageInfo.versionName))throw fail("Пакет или версия APK не соответствуют обновлению.");
    }

    private static byte[] hex(String s){
        byte[] bytes=new byte[s.length()/2];
        for(int i=0;i<bytes.length;i++)bytes[i]=(byte)Integer.parseInt(s.substring(2*i,2*i+2),16);
        return bytes;
    }
    private static void copy(String address,OutputStream output,long limit,long expected,Task task,Progress progress,MessageDigest digest) throws Exception {
        task.check();
        HttpURLConnection connection=(HttpURLConnection)new URL(address).openConnection();
        task.connection=connection;
        long deadline=android.os.SystemClock.elapsedRealtime()+(expected>0?600000L:45000L);
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);connection.setReadTimeout(12000);
            connection.setUseCaches(false);connection.setRequestProperty("Accept-Encoding","identity");
            int status=connection.getResponseCode();
            if(android.os.SystemClock.elapsedRealtime()>=deadline)throw fail("Превышено время загрузки обновления.");
            if(status==404)throw fail("Канал staging ещё не опубликован.");
            if(status!=200)throw fail("Сервер обновлений: HTTP "+status+".");
            long length=connection.getContentLengthLong();
            if(length>limit||expected>0&&length>=0&&length!=expected)throw fail("Неожиданный размер загрузки.");
            try(InputStream input=connection.getInputStream()){
                byte[] buffer=new byte[65536];long total=0;int last=-1;
                for(int n;(n=input.read(buffer))!=-1;){
                    task.check();
                    if(android.os.SystemClock.elapsedRealtime()>=deadline)throw fail("Превышено время загрузки обновления.");
                    total+=n;
                    if(total>limit)throw fail("Превышен размер загрузки.");
                    output.write(buffer,0,n);
                    if(digest!=null)digest.update(buffer,0,n);
                    if(expected>0){
                        int percent=(int)(100*total/expected);
                        if(percent!=last){progress.update(percent);last=percent;}
                    }
                }
                if(expected>0&&total!=expected)throw fail("Загрузка оборвалась.");
            }
        } finally {
            task.connection=null;
            connection.disconnect();
        }
    }
}
