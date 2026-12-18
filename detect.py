"""本地行人检测。仅接收图片字节，网络输入没有任何路径或标注信息。"""
from __future__ import annotations
import os, io, hashlib, time, threading
from pathlib import Path
os.environ.setdefault("OPENBLAS_NUM_THREADS","1")
import numpy as np
from PIL import Image, ImageOps
import onnxruntime as ort
ort.disable_telemetry_events()

BASE=Path(__file__).resolve().parent
ROOT=Path(os.getenv("SAIG_DATA_ROOT",BASE/"saig-data")).resolve()
MODELROOT=Path(os.environ.get("SAIG_MODEL_ROOT",BASE/"models")).resolve()
MODEL=Path(os.environ.get("SAIG01_MODEL",MODELROOT/"object_detection_yolox_2022nov.onnx"))
SHA="c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063"
LARGE_SHA="7860ae79de6c89a3c1eb72ae9a2756c0ccfbe04b7791bb5880afabd97855a411"
if MODEL.name.lower()=="yolox_l.onnx":SHA=LARGE_SHA
THREADS=int(os.environ.get("SAIG01_THREADS",4))
now=time.perf_counter
def ms(t):return round(1000*(now()-t),2)

def nms(d,threshold=.53):
    order=d[:,4].argsort()[::-1]
    use=[]
    area=(d[:,2]-d[:,0])*(d[:,3]-d[:,1])
    while order.size:
        i=order[0];use.append(i);order=order[1:]
        inter=np.maximum(0,np.minimum(d[i,2:4],d[order,2:4])-np.maximum(d[i,:2],d[order,:2])).prod(axis=1)
        order=order[inter<=threshold*(area[i]+area[order]-inter)]
    return d[use]

def decode(buf):
    try:
        with Image.open(io.BytesIO(buf),formats=['JPEG','PNG','WEBP','BMP']) as im:
            if im.width*im.height>24000000 or getattr(im,'n_frames',1)>1 or min(im.size)<16:raise ValueError()
            return ImageOps.exif_transpose(im).convert("RGB")
    except Exception:raise ValueError("无法读取图片。请重选 16 像素以上、2400 万像素以内的 JPG、PNG、BMP 或静态 WebP。") from None

class AcceleratorError(RuntimeError): pass

class Detector:
    def __init__(self,model=MODEL,expected=SHA,enhance=True,cpu=False):
        t=now()
        if not model.is_file() or hashlib.sha256(model.read_bytes()).hexdigest()!=expected:
            raise ValueError("权重缺失或损坏，请核对文件 "+str(model)+"；SHA-256 应为 "+expected)
        opt=ort.SessionOptions()
        opt.intra_op_num_threads=THREADS;opt.inter_op_num_threads=1
        opt.add_session_config_entry("session.intra_op.allow_spinning","0")
        providers=["CPUExecutionProvider"]
        self.backup=None
        device="cpu" if cpu else os.getenv("SAIG01_DEVICE","0")
        if device.lower()!="cpu" and "DmlExecutionProvider" in ort.get_available_providers():
            opt.enable_mem_pattern=False
            providers.insert(0,("DmlExecutionProvider",{"device_id":int(device)}))
        self.sess=ort.InferenceSession(str(model),providers=providers,sess_options=opt)
        self.name=self.sess.get_inputs()[0].name; self.lock=threading.Lock()
        grid=[];stride=[]
        for s in (8,16,32):
            n=640//s
            grid.append(np.mgrid[:n,:n][::-1].reshape(2,-1).T)
            stride.extend([s]*(n*n))
        self.grid=np.concatenate(grid);self.stride=np.array(stride).reshape(-1,1)
        self.large=None
        self.label="YOLOX-S" if expected!=LARGE_SHA else "YOLOX-L"
        large=Path(os.environ.get("SAIG01_LARGE",MODELROOT/"yolox_l.onnx"))
        if enhance and expected!=LARGE_SHA and self.sess.get_providers()[0]=="DmlExecutionProvider" and os.getenv("SAIG01_MODE","auto")!="s":
            if large.is_file():
                self.large=Detector(large,LARGE_SHA,False)
                self.label="YOLOX-L + S"
            elif os.getenv("SAIG01_MODE","auto")=="dual":raise ValueError("双模型缺少 "+str(large))
            else:print("未检测到大模型，将使用 YOLOX-S。")
        self.load_ms=ms(t)
    def predict(self,im,low=.015):
        t=now()
        w,h=im.size;scale=640/max(w,h)
        a=np.full((1,3,640,640),114,np.float32)
        img=im.resize((max(1,int(w*scale)),max(1,int(h*scale))),Image.Resampling.BILINEAR)
        a[0,:,:img.height,:img.width]=np.asarray(img)[:,:,::-1].transpose(2,0,1)
        prep=ms(t);t=now()
        with self.lock:
            try:out=self.sess.run(None,{self.name:a})[0][0]
            except Exception:
                if self.sess.get_providers()[0]!="DmlExecutionProvider":raise
                try:out=self.sess.run(None,{self.name:a})[0][0]
                except Exception as e:raise AcceleratorError("DirectML 连续失败") from e
        infer=ms(t);t=now()
        scores=out[:,4]*out[:,5];idx=scores>=low
        xy=(out[idx,:2]+self.grid[idx])*self.stride[idx]
        wh=np.exp(out[idx,2:4])*self.stride[idx]/2
        box=(np.c_[xy-wh,xy+wh]/[w,h,w,h]/scale).clip(0,1)
        valid=np.all(box[:,2:4]>box[:,:2],axis=1)
        result=np.c_[box,scores[idx]][valid]
        return result,dict(prep=prep,infer=infer,decode_boxes=ms(t))
    def detect(self,buf):
        t=now()
        try:
            data=self.analyse(buf)
            data['backend']=self.sess.get_providers()[0].split("Execution")[0]
        except AcceleratorError:
            with self.lock:
                if self.backup is None:self.backup=Detector(enhance=False,cpu=True)
            data=self.backup.analyse(buf)
            data['backend']='CPU 回退'
            data['time']['server']=ms(t)
        return data
    def analyse(self,buf):
        start=now();im=decode(buf);dec=ms(start)
        a,times=(self.large or self).predict(im)
        # 在独显上以 20%（全图尺度）重叠裁切二次识别。内部拼缝处截断的框丢弃，避免重复计数。
        pieces=[a]
        mult,threshold,iou=(1.,.28,.30) if self.large else (.8,.22,.34)
        t=now()
        if self.sess.get_providers()[0]=='DmlExecutionProvider':
            w,h=im.size
            for j in (0,.4):
                for i in (0,.4):
                    x,y,u,v=(int(w*i),int(h*j),round(w*(i+.6)),round(h*(j+.6)))
                    b,part=self.predict(im.crop((x,y,u,v)))
                    for k in times:times[k]+=part[k]
                    valid=(b[:,0]>.008 if x else True)&(b[:,1]>.008 if y else True)&(b[:,2]<.992 if u<w else True)&(b[:,3]<.992 if v<h else True)
                    b=b[valid]
                    b[:,:4]=(b[:,:4]*[u-x,v-y,u-x,v-y]+[x,y,x,y])/[w,h,w,h]
                    b[:,4]*=mult
                    pieces.append(b)
        else:threshold=.1
        t=now();a=np.concatenate(pieces)
        result=nms(a[a[:,4]>=threshold],iou)
        if self.large and (result[:,4]>=.65).sum()>=10:
            threshold,iou=.20,.42
            result=nms(a[a[:,4]>=threshold],iou)
        times.update(decode=dec,post=round(times.pop("decode_boxes")+ms(t),2),server=ms(start))
        return {"size":im.size,"boxes":result.round(6).tolist(),"time":{k:round(v,2) for k,v in times.items()},"sha":hashlib.sha256(buf).hexdigest(),"passes":len(pieces),"threshold":threshold,"iou":iou}
