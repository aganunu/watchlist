package io.github.aganunu.watchlistnative;

import android.app.Instrumentation;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Bundle;
import java.io.*;
import java.security.MessageDigest;
import org.json.JSONObject;

/** Run against a disposable emulator with the staging APK copied to cache/updater_fixture.apk. */
public final class UpdateVerifierFixture extends Instrumentation {
    private boolean remoteFixture, embeddedFixture, episodeFixture, controlledSoak;
    private String torrentFixture, controlledHash;
    @Override public void onCreate(Bundle options){
        super.onCreate(options);
        final String mode=options==null?"":options.getString("fixture","");
        remoteFixture=true;
        switch(mode){
            case "episode-journal":episodeFixture=true;remoteFixture=false;break;
            case "embedded-engine":embeddedFixture=true;remoteFixture=false;break;
            case "embedded-controlled-soak":
            case "embedded-controlled-media":
                controlledSoak=mode.equals("embedded-controlled-soak");
                controlledHash=options.getString("hash","");
                remoteFixture=false;
                break;
            case "dpad":break;
            case "torrent-dpad":
                torrentFixture=options.getString("torrent","");
                if(StreamPolicy.validate(torrentFixture)==null)throw new IllegalArgumentException("Expected an external loopback stream");
                break;
            case "embedded-torrent-dpad":
                torrentFixture=options.getString("torrent","");
                if(StreamPolicy.embeddedPath(torrentFixture)==null)throw new IllegalArgumentException("Expected an embedded stream");
                break;
            case "open-mp4-dpad":torrentFixture=NativeDpadFixture.OPEN_MP4;break;
            case "spring-dpad":torrentFixture=NativeDpadFixture.SPRING;break;
            case "cosmos-dpad":torrentFixture=NativeDpadFixture.COSMOS;break;
            case "tears-dpad":torrentFixture=NativeDpadFixture.TEARS;break;
            case "xiph-dpad":torrentFixture=NativeDpadFixture.XIPH_TEARS;break;
            case "sintel-dpad":torrentFixture=NativeDpadFixture.SINTEL;break;
            default:remoteFixture=false;
        }
        start();
    }

    @Override public void onStart(){
        Bundle report=new Bundle();
        try{
            if(episodeFixture){
                EpisodeJournalFixture.run(getTargetContext());
                report.putString("stream","\nPASS: episode journal isolation, reopen, progress and stale receipt\n");
                finish(android.app.Activity.RESULT_OK,report);
                return;
            }
            if(controlledHash!=null){
                EmbeddedEngineFixture.controlledMedia(this,controlledHash,controlledSoak);
                report.putString("stream",controlledSoak?"\nPASS: five minutes of embedded TorrServer playback\n":"\nPASS: controlled two-file embedded TorrServer playback\n");
                finish(android.app.Activity.RESULT_OK,report);
                return;
            }
            if(embeddedFixture){
                EmbeddedEngineFixture.run(getTargetContext());
                report.putString("stream","\nPASS: Android embedded engine, loopback auth, crash restart and idle reclaim\n");
                finish(android.app.Activity.RESULT_OK,report);
                return;
            }
            if(remoteFixture){
                NativeDpadFixture.run(this,torrentFixture);
                report.putString("stream","\nPASS: native center, right and left keys, playback position and Back\n");
                finish(android.app.Activity.RESULT_OK,report);
                return;
            }
            Context app=getTargetContext();
            File apk=new File(app.getCacheDir(),"updater_fixture.apk");
            if(!apk.isFile())throw new IOException("Fixture was not copied to app cache");
            PackageInfo installed=ApkUpdate.installed(app);
            long version=ApkUpdate.version(installed);
            byte[] hash=digest(apk);
            JSONObject manifest=new JSONObject().put("schema",1).put("channel","staging")
                .put("applicationId",app.getPackageName()).put("versionCode",version)
                .put("versionName",installed.versionName).put("sourceSha","0000000000000000000000000000000000000001")
                .put("sha256",hex(hash)).put("notes","Проверка обновления").put("size",apk.length());
            ApkUpdate.Release release=new ApkUpdate.Release(manifest,app.getPackageName());
            expectFailure(()->ApkUpdate.verify(app,installed,release,apk,hash));
            if(android.os.Build.VERSION.SDK_INT>=28)installed.setLongVersionCode(version-1);
            else installed.versionCode=(int)version-1;
            ApkUpdate.verify(app,installed,release,apk,hash);
            expectFailure(()->ApkUpdate.verify(app,installed,release,apk,new byte[32]));
            File tampered=File.createTempFile("verifier",".apk",app.getCacheDir());
            try{
                try(FileInputStream in=new FileInputStream(apk);FileOutputStream out=new FileOutputStream(tampered)){
                    byte[] block=new byte[8192];
                    for(int n;(n=in.read(block))!=-1;)out.write(block,0,n);
                }
                try(RandomAccessFile file=new RandomAccessFile(tampered,"rw")){
                    file.seek(1024);int value=file.read();file.seek(1024);file.write(value^255);
                }
                byte[] corruptedHash=digest(tampered);
                ApkUpdate.Release corrupted=new ApkUpdate.Release(manifest.put("sha256",hex(corruptedHash)),app.getPackageName());
                expectFailure(()->ApkUpdate.verify(app,installed,corrupted,tampered,corruptedHash));
            }finally{tampered.delete();}
            expectFailure(()->new ApkUpdate.Release(manifest.put("applicationId","invalid.fixture"),app.getPackageName()));
            report.putString("stream","\nPASS: matching signer, equal version rejection, checksum, modified signed bytes and foreign package\n");
            finish(android.app.Activity.RESULT_OK,report);
        }catch(Throwable error){
            report.putString("stream","\nFAIL: "+error.getClass().getSimpleName()+" "+error.getMessage()+"\n");
            finish(android.app.Activity.RESULT_CANCELED,report);
        }
    }
    interface Attempt {void run() throws Exception;}
    private static void expectFailure(Attempt attempt) throws Exception{
        try{attempt.run();}catch(Exception expected){return;}
        throw new AssertionError("Rejected fixture was accepted");
    }
    private static byte[] digest(File file) throws Exception{
        MessageDigest md=MessageDigest.getInstance("SHA-256");
        try(FileInputStream input=new FileInputStream(file)){
            byte[] buffer=new byte[8192];
            for(int n;(n=input.read(buffer))!=-1;)md.update(buffer,0,n);
        }
        return md.digest();
    }
    private static String hex(byte[] bytes){
        StringBuilder text=new StringBuilder(bytes.length*2);
        for(byte value:bytes)text.append(String.format(java.util.Locale.ROOT,"%02x",value&255));
        return text.toString();
    }
}
