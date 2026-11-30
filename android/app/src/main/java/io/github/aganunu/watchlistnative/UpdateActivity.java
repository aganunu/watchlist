package io.github.aganunu.watchlistnative;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.core.content.FileProvider;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class UpdateActivity extends Activity {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final ExecutorService cancellation=Executors.newSingleThreadExecutor();
    private ApkUpdate.Task active;
    private ApkUpdate.Release release;
    private File apk;
    private boolean installerOpened;
    private TextView status,details;
    private Button check,download,install,cancel;
    private ProgressBar progress;
    private long installedVersion;

    @Override protected void onCreate(Bundle saved){
        super.onCreate(saved);
        setTitle("Обновление приложения");
        ScrollView scroll=new ScrollView(this);
        LinearLayout form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int inset=(int)(18*getResources().getDisplayMetrics().density);
        form.setPadding(inset,inset,inset,inset);
        scroll.addView(form);
        TextView heading=text(form);
        heading.setTextSize(23);
        heading.setText("Обновление Watchlist");
        TextView current=text(form);
        try{
            android.content.pm.PackageInfo installed=ApkUpdate.installed(this);
            installedVersion=ApkUpdate.version(installed);
            current.setText("Канал: тестовый (staging)\nУстановлена "+installed.versionName+" · "+installedVersion);
        }catch(Exception error){current.setText("Версию установленного приложения определить не удалось.");}
        status=text(form);status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        details=text(form);
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);progress.setVisibility(View.GONE);form.addView(progress);
        check=button(form,"Проверить обновление",this::findRelease);
        download=button(form,"Скачать и проверить",this::fetchRelease);
        install=button(form,"Открыть системный установщик",this::openInstaller);
        cancel=button(form,"Отменить загрузку",this::cancel);
        button(form,"Назад",this::finish);
        setContentView(scroll);
        render();
        check.requestFocus();
    }

    private TextView text(LinearLayout form){TextView view=new TextView(this);view.setTextSize(17);form.addView(view);return view;}
    private Button button(LinearLayout form,String label,Runnable onClick){
        Button control=new Button(this);control.setText(label);control.setOnClickListener(v->onClick.run());form.addView(control);return control;
    }
    private void render(){
        boolean busy=active!=null;
        check.setEnabled(!busy&&installedVersion>0);
        download.setVisibility(!busy&&release!=null&&release.version>installedVersion&&apk==null?View.VISIBLE:View.GONE);
        install.setVisibility(!busy&&apk!=null?View.VISIBLE:View.GONE);
        cancel.setVisibility(busy?View.VISIBLE:View.GONE);
    }
    private void findRelease(){
        discard();
        release=null;details.setText("");
        ApkUpdate.Task task=new ApkUpdate.Task();active=task;render();status.setText("Проверяю…");
        worker.execute(()->{
            try{
                ApkUpdate.Release found=ApkUpdate.check(this,task);
                runOnUiThread(()->{
                    if(active!=task)return;
                    release=found;active=null;
                    status.setText(found.version>installedVersion?"Доступно обновление.":"Установлена актуальная версия.");
                    details.setText("Версия "+found.name+" · "+found.version+"\n"+
                        ((found.size+1023)/1024)+" КиБ · исходный коммит "+found.source+"\nSHA-256 "+found.sha+"\n\n"+found.notes);
                    render();if(found.version>installedVersion)download.requestFocus();
                });
            }catch(Exception error){failed(task,error);}
        });
    }
    private void fetchRelease(){
        if(release==null||active!=null)return;
        ApkUpdate.Release selected=release;
        ApkUpdate.Task task=new ApkUpdate.Task();active=task;render();
        progress.setProgress(0);progress.setVisibility(View.VISIBLE);status.setText("Скачиваю и проверяю APK…");cancel.requestFocus();
        worker.execute(()->{
            try{
                File ready=ApkUpdate.download(this,selected,task,percent->runOnUiThread(()->{if(active==task)progress.setProgress(percent);}));
                runOnUiThread(()->{
                    if(active!=task){ready.delete();return;}
                    apk=ready;active=null;status.setText("Подпись проверена. Подтвердите установку в Android.");
                    render();install.requestFocus();
                });
            }catch(Exception error){failed(task,error);}
        });
    }
    private void failed(ApkUpdate.Task task,Exception error){
        runOnUiThread(()->{
            if(active!=task)return;
            active=null;progress.setVisibility(View.GONE);
            String reason=error instanceof java.io.IOException?error.getMessage():null;
            if(reason==null||!reason.matches("[А-Яа-яЁё].{0,160}"))reason="Проверка обновления завершилась ошибкой. Проверьте сеть и повторите.";
            status.setText(reason);render();check.requestFocus();
        });
    }
    private void cancel(){
        ApkUpdate.Task task=active;active=null;
        if(task!=null){
            task.cancel();
            cancellation.execute(()->{java.net.HttpURLConnection connection=task.connection;if(connection!=null)connection.disconnect();});
        }
        progress.setVisibility(View.GONE);status.setText("Операция отменена.");render();
    }
    private void openInstaller(){
        if(apk==null)return;
        try {
            if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
                status.setText("Разрешите установку для Watchlist в настройках Android и вернитесь к обновлению.");
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));
                return;
            }
            Uri uri=FileProvider.getUriForFile(this,getPackageName()+".updates",apk);
            Intent launch=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(launch,31);installerOpened=true;
        }catch(RuntimeException error){status.setText("Не удалось открыть системный установщик.");}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==31){installerOpened=false;status.setText("Подтверждение завершено. При отмене можно открыть установщик снова.");}
    }
    private void discard(){if(apk!=null&&!installerOpened){apk.delete();apk=null;}}
    @Override protected void onDestroy(){
        if(active!=null)cancel();
        discard();worker.shutdownNow();cancellation.shutdown();super.onDestroy();
    }
}
