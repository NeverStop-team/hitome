package jp.hitome.photos;

import android.graphics.Bitmap;
import android.graphics.Rect;
import android.util.Log;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.face.Face;
import com.google.mlkit.vision.face.FaceDetection;
import com.google.mlkit.vision.face.FaceDetector;
import com.google.mlkit.vision.face.FaceDetectorOptions;
import org.json.JSONArray;
import java.util.List;
import java.util.concurrent.TimeUnit;

/** Bundled, offline native face detector. Null means the caller must use its legacy detector. */
final class NativeFaceDetector {
 private FaceDetector detector;
 private boolean closed=false, unavailable=false;
 private synchronized FaceDetector get(){
  if(closed||unavailable)return null;
  if(detector==null){
   detector=FaceDetection.getClient(new FaceDetectorOptions.Builder()
    .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
    .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_NONE)
    .setContourMode(FaceDetectorOptions.CONTOUR_MODE_NONE)
    .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_NONE)
    .setMinFaceSize(0.03f).build());
  }
  return detector;
 }
 String detect(Bitmap bitmap){
  Bitmap copy=null;
  try{
   FaceDetector d=get();if(d==null)return null;
   if(bitmap.getConfig()==Bitmap.Config.HARDWARE){copy=bitmap.copy(Bitmap.Config.ARGB_8888,false);if(copy==null)return null;}
   Bitmap source=copy==null?bitmap:copy;
   List<Face> found=Tasks.await(d.process(InputImage.fromBitmap(source,0)),30,TimeUnit.SECONDS);
   JSONArray boxes=new JSONArray();int w=source.getWidth(),h=source.getHeight();
   for(Face f:found){
    Rect b=f.getBoundingBox();int l=Math.max(0,b.left),t=Math.max(0,b.top),r=Math.min(w,b.right),bottom=Math.min(h,b.bottom);
    if(r-l<24||bottom-t<24)continue;
    // Relative boxes preserve the original full-frame crop geometry.
    boxes.put(new JSONArray().put((double)l/w).put((double)t/h).put((double)(r-l)/w).put((double)(bottom-t)/h));
    if(boxes.length()>=60)break;
   }
   return boxes.toString();
  }catch(InterruptedException e){Thread.currentThread().interrupt();return null;}
   catch(Exception|LinkageError e){synchronized(this){unavailable=true;}Log.w("Hitome","Native face detector unavailable; legacy fallback",e);return null;}
  finally{if(copy!=null)copy.recycle();}
 }
 synchronized void close(){closed=true;if(detector!=null){try{detector.close();}catch(Exception ignored){}detector=null;}}
}