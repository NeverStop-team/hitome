package jp.hitome.photos;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.webkit.*;
import org.json.JSONObject;

public final class ScanService extends Service {
 private static final String CHANNEL="hitome_scan", STOP="jp.hitome.photos.STOP_SCAN", URL=GalleryAccess.ORIGIN+"/app/scan-worker.html";
 private static final int NOTIFICATION=4102;
 private static boolean active=false,cancelled=false,reanalysis=false;
 private static String mode="quality";
 private static int done=0,total=0,failed=0,revision=0;
 private static String message="";
 private WebView engine;
 private GalleryAccess gallery;
 private PowerManager.WakeLock wake;
 private NotificationManager nm;
 private final Handler main=new Handler(Looper.getMainLooper());
 private long lastProgress=0,lastNotification=0;
 private boolean ending=false;
 public static synchronized boolean reserve(String requested,boolean rebuild){if(active)return false;mode=rebuild?("partial".equals(requested)?"partial":"quality".equals(requested)?"quality":"adaptive"):("fast".equals(requested)||"accurate".equals(requested)||"quality".equals(requested)?requested:"adaptive");reanalysis=rebuild;active=true;cancelled=false;done=total=failed=0;message="AIを準備中…";revision++;return true;}
 public static synchronized boolean isCancelled(){return cancelled;}
 private static synchronized String scanMode(){return mode;}
 private static synchronized boolean isReanalysis(){return reanalysis;}
 public static synchronized void cancel(){if(active){cancelled=true;message="中止処理中…";revision++;}}
 public static synchronized void startFailed(String s){active=false;cancelled=false;message=s;revision++;}
 public static synchronized String status(){JSONObject o=new JSONObject();try{o.put("active",active);o.put("reanalysis",reanalysis);o.put("mode",mode);o.put("cancelled",cancelled);o.put("done",done);o.put("total",total);o.put("failed",failed);o.put("message",message);o.put("revision",revision);}catch(Exception ignored){}return o.toString();}
 private static synchronized void update(int d,int t,int f,String s){done=d;total=t;failed=f;if(!cancelled)message=s;revision++;}
 private static synchronized boolean running(){return active;}
 @Override public IBinder onBind(Intent i){return null;}
 @Override public void onCreate(){super.onCreate();gallery=new GalleryAccess(this);nm=getSystemService(NotificationManager.class);NotificationChannel ch=new NotificationChannel(CHANNEL,"写真の人物分類",NotificationManager.IMPORTANCE_LOW);ch.setShowBadge(false);ch.setLockscreenVisibility(Notification.VISIBILITY_SECRET);nm.createNotificationChannel(ch);}
 private Notification notification(boolean finished){
  int d,t,f;String s;boolean c;synchronized(ScanService.class){d=done;t=total;f=failed;s=message;c=cancelled;}
  PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
  Notification.Builder n=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_menu_gallery).setContentTitle("ひとめ · 人物分類").setContentText(s).setContentIntent(open).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_SECRET).setLocalOnly(true).setOngoing(!finished);
  if(!finished){n.setProgress(t,d+f,t==0);PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,ScanService.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);n.addAction(new Notification.Action.Builder(null,c?"中止処理中":"中止",stop).build());}
  else n.setAutoCancel(true);
  return n.build();
 }
 @Override public int onStartCommand(Intent i,int flags,int id){
  if(i!=null&&STOP.equals(i.getAction())){cancel();if(engine!=null)nm.notify(NOTIFICATION,notification(false));else stopSelf();return START_NOT_STICKY;}
  if(engine!=null)return START_NOT_STICKY;
  if(!running()){stopSelf();return START_NOT_STICKY;}
  try{
   if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,notification(false),ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);else startForeground(NOTIFICATION,notification(false));
   if(gallery.access().equals("none")||isCancelled()){finish("写真のアクセスが許可されていないか、中止されました。");return START_NOT_STICKY;}
   PowerManager pm=getSystemService(PowerManager.class);wake=pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"hitome:face-scan");wake.setReferenceCounted(false);wake.acquire(6*60*60*1000L);
   engine=new WebView(this);GalleryAccess.configure(engine);engine.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT,false);
   engine.addJavascriptInterface(new Control(),"ScanControl");
   engine.setWebChromeClient(new WebChromeClient());
   engine.setWebViewClient(new WebViewClient(){
    @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !URL.equals(r.getUrl().toString());}
    @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return gallery.intercept(r,true);}
    @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){finish("AI処理が中断されました。続きから再開できます。");return true;}
    @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())finish("認識エンジンを起動できませんでした。");}
   });
   int size=android.view.View.MeasureSpec.makeMeasureSpec(1,android.view.View.MeasureSpec.EXACTLY);engine.measure(size,size);engine.layout(0,0,1,1);engine.onResume();lastProgress=SystemClock.elapsedRealtime();engine.loadUrl(URL);main.postDelayed(watchdog,15000);
  }catch(Exception e){finish("認識サービスを開始できませんでした。");}
  return START_NOT_STICKY;
 }
 private final Runnable watchdog=new Runnable(){public void run(){
  if(ending)return;
  if(gallery.access().equals("none")){finish("写真のアクセス権限が変更されたため中断しました。");return;}
  long elapsed=SystemClock.elapsedRealtime()-lastProgress;
  if(elapsed>(isCancelled()?120000:240000)){finish("認識が中断されました。続きから再開できます。");return;}
  main.postDelayed(this,15000);
 }};
 private void finish(String s){if(ending)return;ending=true;startFailed(s);main.removeCallbacks(watchdog);stopForeground(STOP_FOREGROUND_REMOVE);try{nm.notify(NOTIFICATION,notification(true));}catch(Exception ignored){}stopSelf();}
 public final class Control {
  @JavascriptInterface public String list(){return gallery.list();}
  @JavascriptInterface public String mode(){return scanMode();}
  @JavascriptInterface public boolean reanalysis(){return isReanalysis();}
  @JavascriptInterface public boolean cancelled(){return isCancelled()||gallery.access().equals("none");}
  @JavascriptInterface public void progress(int d,int t,int f,String s){main.post(()->{if(ending)return;lastProgress=SystemClock.elapsedRealtime();update(d,t,f,s);if(lastProgress-lastNotification>=1000||d+f==t){lastNotification=lastProgress;try{nm.notify(NOTIFICATION,notification(false));}catch(Exception ignored){}}});}
  @JavascriptInterface public void complete(String s){main.post(()->finish(s));}
 }
 @Override public void onTaskRemoved(Intent i){super.onTaskRemoved(i);}
 @Override public void onDestroy(){main.removeCallbacksAndMessages(null);if(engine!=null){engine.removeJavascriptInterface("ScanControl");engine.stopLoading();engine.destroy();engine=null;}if(gallery!=null)gallery.close();if(wake!=null&&wake.isHeld())wake.release();if(!ending)startFailed("分類を中断しました。続きから再開できます。");super.onDestroy();}
}