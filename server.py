"""仅监听本机。数据文件只读，检测不落盘，配置及人工复核结果写入 state。"""
import argparse, json, socket, datetime, traceback, webbrowser, csv, uuid, sys
import sqlite3, time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from detect import *
STATE=Path(os.getenv('SAIG01_STATE',BASE/'state'))
STATE.mkdir(exist_ok=True,parents=True)
CONFIG=STATE/'levels.json'
REVIEW=STATE/'reviews.jsonl'
DB=STATE/'crowd01.sqlite3'
DEFAULT=[10,25,50]
DISK=threading.Lock()
def check_levels(v):
    if not isinstance(v,list) or len(v)!=3 or any(type(k) not in (int,float) or not 0<k<=100000 for k in v) or not v[0]<v[1]<v[2]:
        raise ValueError("三项阈值应大于 0、严格递增且不超过 10 万。")
    return v
def init_db():
    """保留旧文件。重复启动时接收仍在运行的旧版新增记录，不覆盖新版修改。"""
    with closing(sqlite3.connect(DB,timeout=10)) as con, con:
        con.execute("BEGIN IMMEDIATE")
        con.execute("""CREATE TABLE IF NOT EXISTS thresholds(
            id INTEGER PRIMARY KEY CHECK(id=1), yellow REAL, orange REAL, red REAL,
            changed_ns INTEGER NOT NULL, CHECK(0<yellow AND yellow<orange AND orange<red AND red<=100000))""")
        con.execute("""CREATE TABLE IF NOT EXISTS reviews(
            seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, at TEXT NOT NULL,
            status TEXT NOT NULL, detail TEXT NOT NULL)""")
        con.execute("INSERT OR IGNORE INTO thresholds VALUES (1,?,?,?,0)", DEFAULT)
        if CONFIG.is_file():
            try:
                stamp=CONFIG.stat().st_mtime_ns
                levels=check_levels(json.loads(CONFIG.read_text(encoding="utf-8-sig")))
            except ValueError:
                print("旧阈值无效，保留数据库设置。",file=sys.stderr)
            else:
                con.execute("UPDATE thresholds SET yellow=?,orange=?,red=?,changed_ns=? WHERE changed_ns<?",
                            (*levels,stamp,stamp))
        if REVIEW.is_file():
            with REVIEW.open(encoding="utf-8-sig") as rows:
                for n,line in enumerate(rows,1):
                    try:
                        row=json.loads(line)
                        if not all(isinstance(row[k],str) for k in ("id","at","status")):
                            raise ValueError()
                    except (ValueError,KeyError,TypeError):
                        print(f"旧复核日志第 {n} 行无法识别，已保留原文件。",file=sys.stderr)
                        continue
                    con.execute("INSERT INTO reviews(id,at,status,detail) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING",
                                (row["id"],row["at"],row["status"],line.strip()))

def settings():
    with closing(sqlite3.connect(DB)) as con:
        return list(con.execute("SELECT yellow,orange,red FROM thresholds WHERE id=1").fetchone())

def save_levels(levels):
    with closing(sqlite3.connect(DB)) as con, con:
        con.execute("UPDATE thresholds SET yellow=?,orange=?,red=?,changed_ns=? WHERE id=1",
                    (*check_levels(levels),time.time_ns()))

def logs():
    with closing(sqlite3.connect(DB)) as con:
        return [json.loads(row[0]) for row in con.execute("SELECT detail FROM reviews ORDER BY seq DESC LIMIT 100")]
def examples():
    # 严格仅读取图序和时基字段。没有读取 GT 或库中任何框与计数文件。
    root=ROOT/'05_CrowdSim2'
    result={}
    if (root/'index.csv').is_file():
        with open(root/'index.csv',encoding='utf-8-sig') as f:
            for r in csv.DictReader(f):
                if r['package'] not in ('Sun','Snow'):continue
                path=(root/r['image']).resolve()
                if not path.is_relative_to(root.resolve()) or path.suffix.lower()!='.jpg':continue
                result.setdefault(r['package'],[]).append((float(r['time_s']),path))
    for key in list(result):
        result[key].sort()
        if len(result[key])!=750 or any(abs(t-i/25)>1e-5 for i,(t,p) in enumerate(result[key])):del result[key]
    if not result and (BASE/'example/001.jpg').is_file():
        result['Demo']=[(i*.4,p) for i,p in enumerate(sorted((BASE/'example').glob('*.jpg')))]
    return result
def save_review(r):
    if r.get("status") not in ("已确认","误报","已忽略"):raise ValueError("请选择复核意见。")
    row={"id":uuid.uuid4().hex[:12],"at":datetime.datetime.now().isoformat(timespec="seconds")}
    for key in ("sha","status","source","risk","count","density","levels","polygon","stamp","entry","exit"):
        row[key]=r[key]
    with closing(sqlite3.connect(DB)) as con, con:
        con.execute("INSERT INTO reviews(id,at,status,detail) VALUES (?,?,?,?)",
                    (row["id"],row["at"],row["status"],json.dumps(row,ensure_ascii=False)))
    return row

class API(BaseHTTPRequestHandler):
    def log_message(self, *a):pass
    def respond(self,data,code=200,mime="application/json; charset=utf-8"):
        if not isinstance(data,bytes):data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(data)
    def handle_call(self,post):
        allowed=[h+":"+str(self.server.server_port) for h in ("127.0.0.1","localhost")]
        host=self.headers.get("Host")
        if host not in allowed or self.headers.get("Origin","http://"+host)!="http://"+host:return self.respond({},403)
        u=urlparse(self.path)
        if post:
            cap=20*1024*1024 if u.path=="/infer" else 16384
            size=int(self.headers.get("Content-Length",0))
            if not 0<size<=cap:raise ValueError("空文件或体积超限，请选择不超过 20 MB 的图片。")
            body=self.rfile.read(size)
            if u.path=="/infer":return self.respond(detector.detect(body))
            data=json.loads(body)
            with DISK:
                if u.path=="/levels":
                    save_levels(data)
                    return self.respond(data)
                if u.path=="/review":return self.respond(save_review(data))
        elif u.path=="/meta":
            return self.respond({"storage":"crowd01.sqlite3","levels":settings(),"logs":logs(),"device":detector.sess.get_providers()[0].split("Execution")[0],"model":detector.label,"load":detector.load_ms,"warm":warm,"scenes":{k:[t for t,_ in v] for k,v in scenes.items()}})
        elif u.path=="/sample":
            q=parse_qs(u.query);k=q["scene"][0];idx=int(q["frame"][0])
            if idx<0 or k not in scenes or idx>=len(scenes[k]) or not scenes[k][idx][1].is_file():
                raise ValueError("图片组不可用，请检查 SAIG_DATA_ROOT 或导入本地图片。")
            return self.respond(scenes[k][idx][1].read_bytes(),mime="image/jpeg")
        elif u.path in ("/","/app.js","/style.css","/logic.js"):
            name,mime={"/":("index.html","text/html"),"/app.js":("app.js","application/javascript"),"/logic.js":("logic.js","application/javascript"),"/style.css":("style.css","text/css")}[u.path]
            return self.respond((BASE/name).read_bytes(),mime=mime+"; charset=utf-8")
        return self.respond({"error":"入口不存在"},404)
    def dispatch(self,post):
        try:self.handle_call(post)
        except (BrokenPipeError,ConnectionError):pass
        except (ValueError,KeyError,IndexError,TypeError) as e:self.respond({"error":str(e)[:180]},400)
        except Exception:
            traceback.print_exc()
            self.respond({"error":"处理异常，请检查文件、磁盘空间或重启后重试。"},500)
    def do_GET(self):self.dispatch(False)
    def do_POST(self):self.dispatch(True)

class Local(ThreadingHTTPServer):
    allow_reuse_address=False
    def server_bind(self):
        if hasattr(socket,"SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--port",type=int,default=int(os.getenv("SAIG01_PORT",8001)))
    p.add_argument("--open",action="store_true")
    p.add_argument("--check",action="store_true")
    args=p.parse_args()
    init_db()
    scenes=examples()
    print("本地环境",sys.version.split()[0],"ONNX Runtime",ort.__version__,"数据",ROOT,"图序",list(scenes) or "缺少图序，请指定 SAIG_DATA_ROOT 后重启。仍可导入本地图片。")
    detector=Detector()
    warm=detector.predict(Image.new("RGB",(640,640)))[1]["infer"]
    if detector.large:warm=round(warm+detector.large.predict(Image.new("RGB",(640,640)))[1]["infer"],2)
    print(detector.label,MODEL,detector.sess.get_providers(),"模型加载",detector.load_ms,"ms 预热",warm,"ms")
    if args.check:sys.exit(0)
    # 旧演示端口 8011 已由第 11 题保留。只在本题的备用端口重试。
    port=8001 if args.port==8011 else args.port
    for candidate in dict.fromkeys((port,8001,8101,8201)):
        try:
            http=Local(("127.0.0.1",candidate),API)
            break
        except OSError as exc:
            if exc.errno not in (13,48,98,10013,10048):raise
    else:raise SystemExit("本题首选和备用端口均已占用，请指定空闲的本题端口。")
    url="http://127.0.0.1:"+str(http.server_port)
    (STATE/"url.txt").write_text(url)
    print("客流研判已启动",url,"按 Ctrl+C 退出",flush=True)
    if args.open:webbrowser.open(url)
    try:http.serve_forever()
    except KeyboardInterrupt:pass
    finally:http.server_close()
