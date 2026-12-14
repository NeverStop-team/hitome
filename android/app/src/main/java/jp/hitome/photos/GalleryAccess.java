package jp.hitome.photos;
import android.Manifest;
import android.content.Context;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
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
 GalleryAccess(Context c){context=c;}
  private boolean granted(String permission){return context.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}
 String access(){if(Build.VERSION.SDK_INT>=33){if(granted(Manifest.permission.READ_MEDIA_IMAGES))return "full";if(Build.VERSION.SDK_INT>=34&&granted("android.permission.READ_MEDIA_VISUAL_USER_SELECTED"))return "partial";return "none";}return granted(Manifest.permission.READ_EXTERNAL_STORAGE)?"full":"none";}

  private WebResourceResponse response(String mime,InputStream data,boolean asset){
  Map<String,String> headers=new HashMap<>();headers.put("Cache-Control",asset?"no-cache":"no-store");headers.put("X-Content-Type-Options","nosniff");
  return new WebResourceResponse(mime,mime.startsWith("text/")||mime.equals("application/javascript")||mime.equals("application/json")?"UTF-8":null,200,"OK",headers,data);
 }
 private WebResourceResponse error(int status,String reason){return new WebResourceResponse("text/plain","UTF-8",status,reason,Collections.emptyMap(),new ByteArrayInputStream(reason.getBytes(java.nio.charset.StandardCharsets.UTF_8)));}
 private WebResourceResponse picture(String volume,String id,String size)throws IOException{
  if(access().equals("none")||!volume.matches("[A-Za-z0-9_-]+")||!id.matches("[0-9]+")||!(size.equals("thumb")||size.equals("scan")||size.equals("view")))return error(403,"Denied");
  Uri uri=ContentUris.withAppendedId(MediaStore.Images.Media.getContentUri(volume),Long.parseLong(id));int n=size.equals("thumb")?360:size.equals("scan")?1600:2048;
  Bitmap b=context.getContentResolver().loadThumbnail(uri,new Size(n,n),null);
  try(ByteArrayOutputStream out=new ByteArrayOutputStream()){if(!b.compress(Bitmap.CompressFormat.JPEG,size.equals("thumb")?82:94,out))return error(500,"Decode failed");return response("image/jpeg",new ByteArrayInputStream(out.toByteArray()),false);}finally{b.recycle();}
 }

  String list(){
   JSONObject result=new JSONObject();JSONArray items=new JSONArray();String mode=access();
   try{result.put("access",mode);result.put("items",items);if(mode.equals("none"))return result.toString();
    String[] projection={"_id","volume_name","_display_name","datetaken","date_modified","_size","bucket_display_name"};
    try(Cursor c=context.getContentResolver().query(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL),projection,null,null,"datetaken DESC, date_modified DESC")){
     if(c==null)throw new IOException("MediaStore query returned null");
     while(c.moveToNext()){String volume=c.getString(1);long id=c.getLong(0);if(volume==null)continue;JSONObject p=new JSONObject();p.put("id",volume+":"+id);p.put("path","/photo/"+volume+"/"+id+"/");p.put("name",c.isNull(2)?"写真":c.getString(2));long modified=c.getLong(4)*1000L,taken=c.getLong(3);p.put("date",taken>0?taken:modified);p.put("key",modified+":"+c.getLong(5));p.put("album",c.isNull(6)?"":c.getString(6));items.put(p);}
    }
   }catch(Exception e){try{result.put("error","写真一覧を読み込めませんでした");}catch(Exception ignored){}}
   return result.toString();
  }
 WebResourceResponse intercept(WebResourceRequest req,boolean worker){
  Uri u=req.getUrl();if(!"https".equals(u.getScheme())||!HOST.equals(u.getHost())||!"GET".equals(req.getMethod()))return error(403,"Blocked");
  List<String> path=u.getPathSegments();try{
   if(path.size()==4&&"photo".equals(path.get(0)))return picture(path.get(1),path.get(2),path.get(3));
   if(path.size()>=2&&"app".equals(path.get(0))){
    String rel=String.join("/",path.subList(1,path.size()));
    if(rel.contains("..")||rel.contains("\\")||!rel.matches("[a-zA-Z0-9_./-]+"))return error(403,"Blocked");
    if(worker&&!(rel.equals("scan-worker.html")||rel.equals("scan-worker.js")||rel.equals("photo-engine.js")||rel.startsWith("ai/")))return error(403,"Blocked");
    String mime=rel.endsWith(".html")?"text/html":rel.endsWith(".js")?"application/javascript":rel.endsWith(".css")?"text/css":rel.endsWith(".json")?"application/json":"application/octet-stream";
    return response(mime,context.getAssets().open(rel),true);
   }
  }catch(Exception e){return error(404,"Unavailable");}return error(404,"Not found");
 }
 static void configure(WebView w){
  WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setBlockNetworkLoads(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
 }
}