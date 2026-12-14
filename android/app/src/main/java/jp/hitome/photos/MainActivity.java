package jp.hitome.photos;

import android.Manifest;
import android.app.Activity;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Size;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.util.*;

public final class MainActivity extends Activity {
 private static final String HOST="appassets.androidplatform.net", ORIGIN="https://"+HOST, START=ORIGIN+"/app/index.html";
 private WebView web;
 private final Handler main=new Handler(Looper.getMainLooper());
 private boolean observerRegistered=false, loaded=false, requesting=false;
 private final Runnable notifyChange=()->{if(web!=null&&loaded)web.evaluateJavascript("window.galleryChanged&&window.galleryChanged()",null);};
 private final ContentObserver observer=new ContentObserver(main){@Override public void onChange(boolean selfChange,Uri uri){main.removeCallbacks(notifyChange);main.postDelayed(notifyChange,450);}};
 private GalleryAccess gallery;
 private String access(){return gallery.access();}
 private boolean resumed=false;
 private void permissions(){
  if(requesting)return;
  requesting=true;
  String[] p=Build.VERSION.SDK_INT>=34?new String[]{Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VIDEO,"android.permission.READ_MEDIA_VISUAL_USER_SELECTED"}:Build.VERSION.SDK_INT>=33?new String[]{Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VIDEO}:new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
  requestPermissions(p,100);
 }
 @Override public void onRequestPermissionsResult(int code,String[] p,int[] results){super.onRequestPermissionsResult(code,p,results);if(code==100){requesting=false;watch();notifyChange.run();}else if(code==101){launchScan();}}
 private void watch(){if(observerRegistered||access().equals("none"))return;try{getContentResolver().registerContentObserver(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL),true,observer);getContentResolver().registerContentObserver(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL),true,observer);observerRegistered=true;}catch(Exception ignored){}}
 @Override protected void onCreate(Bundle b){super.onCreate(b);gallery=new GalleryAccess(this);
  web=new WebView(this);setContentView(web);GalleryAccess.configure(web);
  web.addJavascriptInterface(new Gallery(),"NativeGallery");
  web.setWebChromeClient(new WebChromeClient());
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !START.equals(r.getUrl().toString());}
   @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){return gallery.intercept(req,false);}
   @Override public void onPageFinished(WebView v,String url){if(START.equals(url)){loaded=true;notifyChange.run();if(access().equals("none")&&!getPreferences(0).getBoolean("asked",false)){getPreferences(0).edit().putBoolean("asked",true).apply();permissions();}}}
  });
  web.loadUrl(START);
 }
 public final class Gallery {
  @JavascriptInterface public String access(){return MainActivity.this.access();}
  @JavascriptInterface public void requestAccess(){main.post(()->permissions());}
  @JavascriptInterface public void openSettings(){main.post(()->startActivity(new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()))));}
  @JavascriptInterface public String list(){return gallery.list();}
  @JavascriptInterface public void playVideo(String path){main.post(()->{try{String[] parts=path.split("/");if(parts.length!=4||!"video".equals(parts[1]))return;gallery.play(parts[2],parts[3]);}catch(Exception e){android.widget.Toast.makeText(MainActivity.this,"動画を開けませんでした",android.widget.Toast.LENGTH_SHORT).show();}});}

  @JavascriptInterface public String scanStatus(){return ScanService.status();}
  @JavascriptInterface public boolean startScan(String mode,boolean rebuild){
   if(rebuild&&!"full".equals(access()))return false;
   if(!ScanService.reserve(mode,rebuild))return false;
   main.post(()->{
    if(!resumed||access().equals("none")){ScanService.startFailed("アプリを開いて写真アクセスを許可してください。");return;}
    if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED&&!getPreferences(0).getBoolean("notificationsAsked",false)){
     getPreferences(0).edit().putBoolean("notificationsAsked",true).apply();
     requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},101);
    }else launchScan();
   });return true;
  }
  @JavascriptInterface public void stopScan(){ScanService.cancel();}

 }
 private void launchScan(){if(ScanService.isCancelled()){ScanService.startFailed("分類を中止しました。");return;}try{startForegroundService(new android.content.Intent(this,ScanService.class));}catch(Exception e){ScanService.startFailed("バックグラウンド処理を開始できませんでした。");}}
 @Override protected void onPause(){resumed=false;super.onPause();}
 @Override protected void onResume(){super.onResume();resumed=true;watch();main.removeCallbacks(notifyChange);main.postDelayed(notifyChange,200);}
 @Override protected void onDestroy(){main.removeCallbacksAndMessages(null);if(observerRegistered)getContentResolver().unregisterContentObserver(observer);if(web!=null){web.removeJavascriptInterface("NativeGallery");web.destroy();web=null;}super.onDestroy();}
 @Override public void onBackPressed(){if(web!=null)web.evaluateJavascript("window.closePhoto&&window.closePhoto()",v->{if(!"true".equals(v))finish();});else super.onBackPressed();}
}