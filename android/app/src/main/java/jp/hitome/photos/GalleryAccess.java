package jp.hitome.photos;
import android.Manifest;
import android.content.Context;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.util.*;
final class GalleryAccess {
 static final String HOST="appassets.androidplatform.net", ORIGIN="https://"+HOST;
 private final Context context;
 private final NativeFaceDetector nativeDetector=new NativeFaceDetector();
 void close(){nativeDetector.close();}
 GalleryAccess(Context c){context=c;}
  private boolean granted(String permission){return context.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
 boolean fullImages(){return Build.VERSION.SDK_INT>=33?granted(Manifest.permission.READ_MEDIA_IMAGES):granted(Manifest.permission.READ_EXTERNAL_STORAGE);}
 boolean fullVideos(){return Build.VERSION.SDK_INT>=33?granted(Manifest.permission.READ_MEDIA_VIDEO):granted(Manifest.permission.READ_EXTERNAL_STORAGE);}
 boolean partial(){return Build.VERSION.SDK_INT>=34&&granted("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");}
 String access(){return fullImages()&&fullVideos()?"full":fullImages()||fullVideos()||partial()?"partial":"none";}
 private Uri mediaUri(String volume,String id,boolean video){
  if(!volume.matches("[A-Za-z0-9_-]+")||!id.matches("[0-9]+"))throw new IllegalArgumentException("Invalid media");
  if(video?!(fullVideos()||partial()):!(fullImages()||partial()))throw new SecurityException("No permission");
  return ContentUris.withAppendedId(video?MediaStore.Video.Media.getContentUri(volume):MediaStore.Images.Media.getContentUri(volume),Long.parseLong(id));
 }
 void play(String volume,String id){Uri uri=mediaUri(volume,id,true);Intent i=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"video/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_ACTIVITY_NEW_TASK);context.startActivity(i);}


  private WebResourceResponse response(String mime,InputStream data,boolean asset){
  Map<String,String> headers=new HashMap<>();headers.put("Cache-Control",asset?"no-cache":"no-store");headers.put("X-Content-Type-Options","nosniff");
  return new WebResourceResponse(mime,mime.startsWith("text/")||mime.equals("application/javascript")||mime.equals("application/json")?"UTF-8":null,200,"OK",headers,data);
 }
 private WebResourceResponse error(int status,String reason){return new WebResourceResponse("text/plain","UTF-8",status,reason,Collections.emptyMap(),new ByteArrayInputStream(reason.getBytes(java.nio.charset.StandardCharsets.UTF_8)));}
 private WebResourceResponse picture(String volume,String id,String size,boolean video)throws IOException{
  Uri uri=mediaUri(volume,id,video);boolean fast=size.equals("fastscan");int n=size.equals("thumb")?360:(size.equals("scan")||fast)?1600:2048;
  if(!size.equals("thumb")&&!size.equals("scan")&&!size.equals("view")&&!fast)return error(400,"Bad size");
  Bitmap b=context.getContentResolver().loadThumbnail(uri,new Size(n,n),null);
  return jpeg(b,size.equals("thumb")?82:94,fast);
 }
 private WebResourceResponse jpeg(Bitmap b,int quality,boolean fast)throws IOException{
  if(b==null)return error(404,"No frame");
  try(ByteArrayOutputStream out=new ByteArrayOutputStream()){
   String boxes=fast?nativeDetector.detect(b):null;
   if(!b.compress(Bitmap.CompressFormat.JPEG,quality,out))return error(500,"Decode failed");
   WebResourceResponse res=response("image/jpeg",new ByteArrayInputStream(out.toByteArray()),false);
   if(boxes!=null){Map<String,String> headers=new HashMap<>(res.getResponseHeaders());headers.put("X-Hitome-Faces",boxes);res.setResponseHeaders(headers);}
   return res;
  }finally{b.recycle();}
 }
 private WebResourceResponse frame(String volume,String id,String position,boolean fast)throws IOException{
  Uri uri=mediaUri(volume,id,true);long ms=Long.parseLong(position);if(ms<0||ms>86400000L)return error(400,"Bad timestamp");
  MediaMetadataRetriever r=new MediaMetadataRetriever();try{
   r.setDataSource(context,uri);
   int w=Integer.parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)),h=Integer.parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
   double s=Math.min(1,1280.0/Math.max(w,h));Bitmap b=r.getScaledFrameAtTime(ms*1000L,MediaMetadataRetriever.OPTION_CLOSEST,Math.max(1,(int)(w*s)),Math.max(1,(int)(h*s)));
   return jpeg(b,92,fast);
  }finally{r.release();}
 }
 private void query(JSONArray items,boolean video)throws Exception{
  String[] projection=video?new String[]{"_id","volume_name","_display_name","datetaken","date_modified","_size","bucket_display_name","duration"}:new String[]{"_id","volume_name","_display_name","datetaken","date_modified","_size","bucket_display_name"};
  Uri uri=video?MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL):MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL);
  try(Cursor c=context.getContentResolver().query(uri,projection,null,null,"datetaken DESC, date_modified DESC")){
   if(c==null)throw new IOException("MediaStore query returned null");
   while(c.moveToNext()){String volume=c.getString(1);long id=c.getLong(0);if(volume==null)continue;JSONObject p=new JSONObject();
    p.put("id",(video?"v:":"")+volume+":"+id);p.put("path",(video?"/video/":"/photo/")+volume+"/"+id+"/");p.put("type",video?"video":"photo");p.put("name",c.isNull(2)?(video?"動画":"写真"):c.getString(2));long modified=c.getLong(4)*1000L,taken=c.getLong(3);p.put("date",taken>0?taken:modified);p.put("key",modified+":"+c.getLong(5));p.put("album",c.isNull(6)?"":c.getString(6));if(video)p.put("duration",Math.max(0,c.getLong(7)));items.put(p);
   }
  }
 }
 String list(){
  JSONObject result=new JSONObject();JSONArray items=new JSONArray();String mode=access();
  try{
   result.put("access",mode);result.put("items",items);result.put("fullImages",fullImages());result.put("fullVideos",fullVideos());
   if(mode.equals("none"))return result.toString();
   boolean failed=false;
   if(fullImages()||partial())try{query(items,false);}catch(Exception e){android.util.Log.e("Hitome","Image query failed",e);failed=true;}
   if(fullVideos()||partial())try{query(items,true);}catch(Exception e){android.util.Log.e("Hitome","Video query failed",e);failed=true;}
   if(failed)result.put("error","一部の写真・動画一覧を取得できませんでした");
  }catch(Exception e){android.util.Log.e("Hitome","Media list failed",e);}
  return result.toString();
 }
 WebResourceResponse intercept(WebResourceRequest req,boolean worker){
  Uri u=req.getUrl();if(!"https".equals(u.getScheme())||!HOST.equals(u.getHost())||!"GET".equals(req.getMethod()))return error(403,"Blocked");
  List<String> path=u.getPathSegments();try{
   if(path.size()==4&&("photo".equals(path.get(0))||"video".equals(path.get(0)))){
    if("fastscan".equals(path.get(3))&&!worker)return error(403,"Blocked");
    return picture(path.get(1),path.get(2),path.get(3),"video".equals(path.get(0)));
   }
   if(path.size()==5&&"video".equals(path.get(0))&&("frame".equals(path.get(3))||"fastframe".equals(path.get(3)))){
    if(!worker)return error(403,"Blocked");return frame(path.get(1),path.get(2),path.get(4),"fastframe".equals(path.get(3)));
   }
   if(path.size()>=2&&"app".equals(path.get(0))){
    String rel=String.join("/",path.subList(1,path.size()));
    if(rel.contains("..")||rel.contains("\\")||!rel.matches("[a-zA-Z0-9_./-]+"))return error(403,"Blocked");
    if(worker&&!(rel.equals("scan-worker.html")||rel.equals("scan-worker.js")||rel.equals("photo-engine.js")||rel.equals("fast-engine.js")||rel.equals("quality-engine.js")||rel.equals("scan-storage.js")||rel.startsWith("ai/")))return error(403,"Blocked");
    String mime=rel.endsWith(".html")?"text/html":rel.endsWith(".js")?"application/javascript":rel.endsWith(".css")?"text/css":rel.endsWith(".json")?"application/json":"application/octet-stream";
    return response(mime,context.getAssets().open(rel),true);
   }
  }catch(Exception e){return error(404,"Unavailable");}return error(404,"Not found");
 }
 static void configure(WebView w){
  WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setBlockNetworkLoads(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
 }
}