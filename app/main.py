"""FastAPI 主应用：饭店库(标签) / 美食组(箱子) / 导出离线分享文件。"""
import datetime
import os
from contextlib import asynccontextmanager
from typing import Optional

import pymysql
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import config
from . import db, export as export_mod, fuzzy, weights

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="开饭 Kaifan", lifespan=lifespan)


# ---------- 请求模型 ----------
class RestaurantIn(BaseModel):
    name: str
    tags: list[str] = []
    price: Optional[float] = None
    notes: str = ""


class GroupIn(BaseModel):
    name: str
    description: str = ""
    mode: str = "equal"


class ItemIn(BaseModel):
    restaurant_id: int
    weight: Optional[float] = None


# ---------- 工具 ----------
def _validate_mode(mode: str):
    if mode not in config.MODES:
        raise HTTPException(400, "模式必须是 equal / economy / custom")


def _norm_restaurant(row):
    if row.get("price") is not None:
        row["price"] = float(row["price"])
    return row


def _load_tags_for_restaurants(cur, ids):
    result = {i: [] for i in ids}
    if not ids:
        return result
    fmt = ",".join(["%s"] * len(ids))
    cur.execute(
        "SELECT rt.restaurant_id AS rid, t.name "
        "FROM restaurant_tags rt JOIN tags t ON rt.tag_id = t.id "
        "WHERE rt.restaurant_id IN (%s) ORDER BY t.id" % fmt,
        tuple(ids),
    )
    for row in cur.fetchall():
        result[row["rid"]].append(row["name"])
    return result


def _set_restaurant_tags(conn, rid, tag_names):
    """把饭店的标签同步成 tag_names（去重、去空白，自动创建不存在的标签）。"""
    tags, seen = [], set()
    for t in tag_names:
        t = (t or "").strip()
        if t and t not in seen:
            seen.add(t)
            tags.append(t)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM restaurant_tags WHERE restaurant_id=%s", (rid,))
        for t in tags:
            cur.execute("SELECT id FROM tags WHERE name=%s", (t,))
            row = cur.fetchone()
            if row:
                tid = row["id"]
            else:
                cur.execute("INSERT INTO tags (name) VALUES (%s)", (t,))
                tid = cur.lastrowid
            cur.execute(
                "INSERT IGNORE INTO restaurant_tags (restaurant_id, tag_id) VALUES (%s,%s)",
                (rid, tid),
            )


def _group_items(cur, group_id):
    cur.execute(
        """SELECT gi.id AS item_id, gi.weight AS custom_weight,
                  r.id, r.name, r.price, r.notes
           FROM group_items gi JOIN restaurants r ON gi.restaurant_id = r.id
           WHERE gi.group_id = %s ORDER BY gi.sort_order, gi.id""",
        (group_id,),
    )
    rows = cur.fetchall()
    ids = [r["id"] for r in rows]
    tags_map = _load_tags_for_restaurants(cur, ids)
    for r in rows:
        r = _norm_restaurant(r)
        r["tags"] = tags_map.get(r["id"], [])
        if r.get("custom_weight") is not None:
            r["custom_weight"] = float(r["custom_weight"])
    return rows


# ---------- 健康检查 ----------
@app.get("/api/health")
def health():
    try:
        with db.get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        return {"ok": True, "db": "connected"}
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"数据库连接失败：{e}")


@app.get("/api/tags")
def list_tags():
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT t.id, t.name, COUNT(rt.restaurant_id) AS count
                   FROM tags t LEFT JOIN restaurant_tags rt ON rt.tag_id = t.id
                   GROUP BY t.id ORDER BY t.id"""
            )
            return cur.fetchall()


# ---------- 饭店库 ----------
@app.get("/api/restaurants")
def list_restaurants(q: str = Query(""), tag: str = Query("")):
    sql = "SELECT id, name, price, notes, created_at FROM restaurants"
    conds, args = [], []
    if tag:
        conds.append(
            "id IN (SELECT rt.restaurant_id FROM restaurant_tags rt "
            "JOIN tags t ON rt.tag_id = t.id WHERE t.name = %s)"
        )
        args.append(tag)
    if conds:
        sql += " WHERE " + " AND ".join(conds)
    sql += " ORDER BY id DESC"
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, args)
            rows = cur.fetchall()
            ids = [r["id"] for r in rows]
            tags_map = _load_tags_for_restaurants(cur, ids)
    for r in rows:
        r = _norm_restaurant(r)
        r["tags"] = tags_map.get(r["id"], [])
    return fuzzy.fuzzy_filter(rows, q)


@app.post("/api/restaurants")
def create_restaurant(body: RestaurantIn):
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "名称不能为空")
    try:
        with db.get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO restaurants (name, price, notes) VALUES (%s,%s,%s)",
                    (name, body.price, body.notes.strip()),
                )
                rid = cur.lastrowid
            _set_restaurant_tags(conn, rid, body.tags)
    except pymysql.err.IntegrityError:
        raise HTTPException(409, f"「{name}」已存在，请直接搜索选用或换个名字")
    return {"id": rid}


@app.put("/api/restaurants/{rid}")
def update_restaurant(rid: int, body: RestaurantIn):
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "名称不能为空")
    try:
        with db.get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM restaurants WHERE id=%s", (rid,))
                if not cur.fetchone():
                    raise HTTPException(404, "饭馆不存在")
                cur.execute(
                    "UPDATE restaurants SET name=%s, price=%s, notes=%s WHERE id=%s",
                    (name, body.price, body.notes.strip(), rid),
                )
            _set_restaurant_tags(conn, rid, body.tags)
    except pymysql.err.IntegrityError:
        raise HTTPException(409, f"「{name}」已存在")
    return {"ok": True}


@app.delete("/api/restaurants/{rid}")
def delete_restaurant(rid: int):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM restaurants WHERE id=%s", (rid,))
    return {"ok": True}


# ---------- 美食组(箱子) ----------
@app.get("/api/groups")
def list_groups():
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT g.id, g.name, g.description, g.mode, g.created_at,
                          COUNT(gi.id) AS item_count
                   FROM food_groups g LEFT JOIN group_items gi ON gi.group_id = g.id
                   GROUP BY g.id ORDER BY g.id DESC"""
            )
            return cur.fetchall()


@app.post("/api/groups")
def create_group(body: GroupIn):
    _validate_mode(body.mode)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "名称不能为空")
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO food_groups (name, description, mode) VALUES (%s,%s,%s)",
                (name, body.description.strip(), body.mode),
            )
            gid = cur.lastrowid
    return {"id": gid}


@app.get("/api/groups/{gid}")
def get_group(gid: int):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM food_groups WHERE id=%s", (gid,))
            g = cur.fetchone()
            if not g:
                raise HTTPException(404, "美食组不存在")
            items = _group_items(cur, gid)
    g["items"] = weights.compute_weights(items, g["mode"])
    return g


@app.put("/api/groups/{gid}")
def update_group(gid: int, body: GroupIn):
    _validate_mode(body.mode)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "名称不能为空")
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM food_groups WHERE id=%s", (gid,))
            if not cur.fetchone():
                raise HTTPException(404, "美食组不存在")
            cur.execute(
                "UPDATE food_groups SET name=%s, description=%s, mode=%s WHERE id=%s",
                (name, body.description.strip(), body.mode, gid),
            )
    return {"ok": True}


@app.delete("/api/groups/{gid}")
def delete_group(gid: int):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM food_groups WHERE id=%s", (gid,))
    return {"ok": True}


# ---------- 美食组成员 ----------
@app.post("/api/groups/{gid}/items")
def add_item(gid: int, body: ItemIn):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM food_groups WHERE id=%s", (gid,))
            if not cur.fetchone():
                raise HTTPException(404, "美食组不存在")
            try:
                cur.execute(
                    "INSERT INTO group_items (group_id, restaurant_id, weight) VALUES (%s,%s,%s)",
                    (gid, body.restaurant_id, body.weight),
                )
            except pymysql.err.IntegrityError:
                raise HTTPException(409, "该饭馆已在此组中")
            iid = cur.lastrowid
    return {"id": iid}


@app.put("/api/groups/{gid}/items/{iid}")
def update_item(gid: int, iid: int, body: ItemIn):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE group_items SET weight=%s WHERE id=%s AND group_id=%s",
                (body.weight, iid, gid),
            )
    return {"ok": True}


@app.delete("/api/groups/{gid}/items/{iid}")
def delete_item(gid: int, iid: int):
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM group_items WHERE id=%s AND group_id=%s", (iid, gid))
    return {"ok": True}


# ---------- 导出 ----------
@app.get("/api/export")
def export_html():
    with db.get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, name, description, mode FROM food_groups ORDER BY id")
            groups = cur.fetchall()
            for g in groups:
                g["items"] = weights.compute_weights(_group_items(cur, g["id"]), g["mode"])
    data = {
        "generated_at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "groups": groups,
    }
    html = export_mod.build_export_html(data)
    return Response(html, media_type="text/html; charset=utf-8")


# ---------- 静态资源与首页 ----------
@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
