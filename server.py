"""Loopback storefront and transactional local garment catalogue."""
import argparse
import base64
import binascii
import errno
from contextlib import closing
from datetime import datetime, timezone
from functools import partial
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
import sys
import threading
import time
from urllib.parse import urlsplit
import uuid
import webbrowser

from PIL import Image
from garment import CAPACITY, MAX_FILE, build_model, cloth_colour, convert_image

ROOT = Path(__file__).resolve().parent
DATABASE_DIR = Path(os.environ.get("MERA_KAPDA_DATA", ROOT/"data"))
LOCK = threading.Lock()
BUILD_SLOTS = threading.BoundedSemaphore(2)
META = "id,name,category,slot,width,height,depth,created_at,updated_at,basis"
MODEL_ROUTE = re.compile(r"/api/products/([a-f0-9]{32})/(model\.glb|photo\.png)")
PRODUCT_ROUTE = re.compile(r"/api/products/([a-f0-9]{32})")


class RequestProblem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


class BoutiqueHTTPServer(ThreadingHTTPServer):
    # The browser loads ES modules, fonts and textures concurrently on first entry.
    request_queue_size = 64


def connect():
    db = sqlite3.connect(DATABASE_DIR/"catalog.sqlite3",timeout=12)
    db.row_factory = sqlite3.Row
    return db


def setup():
    DATABASE_DIR.mkdir(parents=True,exist_ok=True)
    with closing(connect()) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("""CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, slot INTEGER NOT NULL,
            width REAL NOT NULL, height REAL NOT NULL, depth REAL NOT NULL,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL, basis TEXT NOT NULL,
            source BLOB NOT NULL, model BLOB NOT NULL, photo BLOB NOT NULL,
            UNIQUE(category,slot))""")


def serialize(row):
    base = "/api/products/"+row["id"]
    return {**{k:row[k] for k in ("id","name","category","slot","width","height","depth")},
            "createdAt":row["created_at"], "assignmentBasis":row["basis"],
            "modelUrl":base+"/model.glb?v="+row["updated_at"],"imageUrl":base+"/photo.png"}


def catalog():
    with closing(connect()) as db:
        rows = db.execute("SELECT "+META+" FROM products ORDER BY created_at,id").fetchall()
    return {"products":[serialize(r) for r in rows],"capacity":CAPACITY}


def free_slot(db,category):
    occupied = {r[0] for r in db.execute("SELECT slot FROM products WHERE category=?",(category,))}
    for slot in range(CAPACITY[category]):
        if slot not in occupied:
            return slot
    raise RequestProblem(409,category.title()+" is full. Move or remove an item to free a display position.")


def category_value(value, auto=False):
    if auto and value in (None,"","auto"):
        return None
    if not isinstance(value,str) or value not in CAPACITY:
        raise ValueError("Choose a valid garment category.")
    return value


def product_name(value):
    if not isinstance(value,str) or not 1 <= len(value.strip()) <= 80:
        raise ValueError("Enter a product name between 1 and 80 characters.")
    return value.strip()


def create_product(payload):
    name = product_name(payload.get("name"))
    preferred = category_value(payload.get("category"),auto=True)
    photo = payload.get("image")
    if not isinstance(photo,str) or len(photo) > (MAX_FILE+2)//3*4:
        raise ValueError("Choose a photo up to 8 MB.")
    try:
        raw = base64.b64decode(photo,validate=True)
    except (ValueError,binascii.Error):
        raise ValueError("The uploaded photo is incomplete. Please select it again.") from None
    hint = name+" "+str(payload.get("fileName",""))[:180]
    category,basis,model,dims,source,thumb = convert_image(raw,hint,preferred)
    item_id = uuid.uuid4().hex
    created = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        slot = free_slot(db,category)
        db.execute("INSERT INTO products VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (item_id,name,category,slot,*dims,created,str(time.time_ns()),"selected" if preferred else basis,
                    source,model,thumb))
    return item_id


def change_product(item_id,payload):
    category = category_value(payload.get("category"))
    with closing(connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT category,source FROM products WHERE id=?",(item_id,)).fetchone()
        if not row:
            raise RequestProblem(404,"This product has already been removed.")
        if category == row["category"]:
            return
        slot = free_slot(db,category)
        with Image.open(BytesIO(row["source"])) as image:
            model,dims = build_model(image,category,cloth_colour(image))
        db.execute("""UPDATE products SET category=?,slot=?,model=?,width=?,height=?,depth=?,
                   updated_at=?,basis='selected' WHERE id=?""",
                   (category,slot,model,*dims,str(time.time_ns()),item_id))


class StoreHandler(SimpleHTTPRequestHandler):
    server_version = "MeraKapda/1"

    def address_ok(self):
        host = self.headers.get("Host","")
        if host not in self.server.local_hosts:
            self.error_json(400,"Open the local storefront using the address in the launcher.")
            return False
        return True

    def authorized(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie","")).get(self.server.cookie_name)
            return bool(cookie and secrets.compare_digest(cookie.value,self.server.cookie))
        except (TypeError,ValueError):
            return False

    def end_headers(self):
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Frame-Options","DENY")
        super().end_headers()

    def response(self,status,data,kind="application/json; charset=utf-8",cookie=False,head=False):
        self.send_response(status)
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        if cookie:
            self.send_header("Set-Cookie",self.server.cookie_name+"="+self.server.cookie+"; Path=/; HttpOnly; SameSite=Strict")
        self.end_headers()
        if not head:
            self.wfile.write(data)

    def json(self,status,data,cookie=False,head=False):
        self.response(status,json.dumps(data,ensure_ascii=False).encode(),cookie=cookie,head=head)

    def error_json(self,status,message):
        self.json(status,{"error":message},head=self.command=="HEAD")

    def list_directory(self,path):
        self.error_json(404,"Page unavailable.")
        return None

    def read(self,head=False):
        if not self.address_ok():
            return
        path = urlsplit(self.path).path
        if path == "/api/catalog":
            self.json(200,catalog(),head=head)
        elif path == "/api/session":
            self.json(200,{"admin":self.authorized()},head=head)
        elif match := MODEL_ROUTE.fullmatch(path):
            item_id,kind = match.groups()
            col = "model" if kind=="model.glb" else "photo"
            with closing(connect()) as db:
                row = db.execute("SELECT "+col+" FROM products WHERE id=?",(item_id,)).fetchone()
            if row:
                self.response(200,row[0],"model/gltf-binary" if col=="model" else "image/png",head=head)
            else:
                self.error_json(404,"Product unavailable.")
        elif path.startswith("/studio-open/"):
            with LOCK:
                good = bool(self.server.open_token and secrets.compare_digest(path[13:],self.server.open_token))
                if good and not head:
                    self.server.open_token = ""
            if not good:
                self.error_json(403,"This launcher link has expired. Open the storefront and enter the studio key.")
                return
            self.send_response(303)
            self.send_header("Location","/")
            self.send_header("Cache-Control","no-store")
            self.send_header("Set-Cookie",self.server.cookie_name+"="+self.server.cookie+"; Path=/; HttpOnly; SameSite=Strict")
            self.end_headers()
        elif path.startswith("/api/"):
            self.error_json(404,"Unknown catalogue route.")
        elif head:
            super().do_HEAD()
        else:
            super().do_GET()

    def do_GET(self):
        self.read()

    def do_HEAD(self):
        self.read(head=True)

    def body(self):
        if self.headers.get_content_type() != "application/json":
            raise RequestProblem(415,"Send JSON data.")
        try:
            length = int(self.headers.get("Content-Length",""))
        except ValueError:
            raise RequestProblem(411,"A content length is required.") from None
        if not 0 < length <= (MAX_FILE+2)//3*4+4096:
            raise RequestProblem(413,"Choose a photo up to 8 MB.")
        try:
            value = json.loads(self.rfile.read(length))
        except (ValueError,UnicodeDecodeError):
            raise ValueError("Could not read the submitted form.") from None
        if not isinstance(value,dict):
            raise ValueError("Invalid form data.")
        return value

    def mutate(self):
        if not self.address_ok():
            return
        origin = self.headers.get("Origin")
        if origin and origin != "http://"+self.headers["Host"]:
            raise RequestProblem(403,"Open the studio in its local storefront tab.")
        path = urlsplit(self.path).path
        if path == "/api/studio/login" and self.command=="POST":
            supplied = self.body().get("key","")
            if not isinstance(supplied,str) or not supplied.isascii() or not secrets.compare_digest(supplied,self.server.key):
                raise RequestProblem(403,"That studio key did not match the launcher.")
            self.json(200,{"admin":True},cookie=True)
            return
        if not self.authorized():
            raise RequestProblem(403,"Sign in with the studio key from the local launcher.")
        if self.command=="POST" and path=="/api/products":
            payload = self.body()
            with BUILD_SLOTS:
                item_id = create_product(payload)
            self.json(201,{**catalog(),"productId":item_id})
        elif (match := PRODUCT_ROUTE.fullmatch(path)) and self.command in ("PATCH","DELETE"):
            if self.command=="PATCH":
                change_product(match[1],self.body())
            else:
                with closing(connect()) as db, db:
                    db.execute("DELETE FROM products WHERE id=?",(match[1],))
            self.json(200,catalog())
        else:
            raise RequestProblem(404,"Unknown catalogue route.")

    def write_request(self):
        try:
            self.mutate()
        except RequestProblem as exc:
            self.error_json(exc.status,str(exc))
        except ValueError as exc:
            self.error_json(422,str(exc))
        except sqlite3.Error as exc:
            print("Catalogue database error:",exc,file=sys.stderr)
            self.error_json(503,"The local catalogue could not save the change. Please retry.")
        except (BrokenPipeError,ConnectionResetError):
            pass

    do_POST = do_PATCH = do_DELETE = write_request

    def log_message(self, fmt, *args):
        # Launch links contain a temporary credential. Keep them out of logs.
        if self.path.startswith("/studio-open/"):
            return
        super().log_message(fmt,*args)


def main():
    global DATABASE_DIR
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=8765)
    parser.add_argument("--open",action="store_true",help="Open a local browser with studio access.")
    parser.add_argument("--data-dir",type=Path,default=DATABASE_DIR)
    args = parser.parse_args()
    DATABASE_DIR = args.data_dir.resolve()
    setup()
    mimetypes.add_type("text/javascript",".js")
    mimetypes.add_type("text/javascript",".mjs")
    mimetypes.add_type("model/gltf-binary",".glb")
    handler = partial(StoreHandler,directory=str(ROOT/"public"))
    try:
        listener = BoutiqueHTTPServer(("127.0.0.1",args.port),handler)
    except OSError as error:
        if not args.open or error.errno not in (errno.EADDRINUSE,10048):
            raise
        listener = BoutiqueHTTPServer(("127.0.0.1",0),handler)
    with listener as server:
        port = server.server_port
        server.cookie_name = "merakapda_studio_"+str(port)
        origin = "http://127.0.0.1:"+str(port)
        server.local_hosts = {"127.0.0.1:"+str(port),"localhost:"+str(port)}
        if port==80:
            server.local_hosts.update({"127.0.0.1","localhost"})
        server.cookie = secrets.token_urlsafe(32)
        server.key = secrets.token_urlsafe(18)
        server.open_token = secrets.token_urlsafe(32)
        print("Mera Kapda | Local storefront\n\nStore      "+origin+"/\nStudio     "+origin+"/#studio"+
              "\nStudio key "+server.key+"\nCatalogue  "+str(DATABASE_DIR)+"\n\nKeep this window open while visiting the store.",flush=True)
        if args.open:
            threading.Timer(.25,lambda:webbrowser.open(origin+"/studio-open/"+server.open_token)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
