"""MySQL 连接、建表与旧数据迁移。"""
from contextlib import contextmanager

import pymysql

import config

_SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS restaurants (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      price DECIMAL(10,2) NULL DEFAULT NULL,
      notes VARCHAR(500) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_rest_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS food_groups (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      description VARCHAR(500) NOT NULL DEFAULT '',
      mode VARCHAR(20) NOT NULL DEFAULT 'equal',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS group_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      group_id INT NOT NULL,
      restaurant_id INT NOT NULL,
      weight DECIMAL(12,4) NULL DEFAULT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      UNIQUE KEY uq_group_rest (group_id, restaurant_id),
      CONSTRAINT fk_gi_group FOREIGN KEY (group_id) REFERENCES food_groups(id) ON DELETE CASCADE,
      CONSTRAINT fk_gi_rest FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS tags (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tag_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS restaurant_tags (
      restaurant_id INT NOT NULL,
      tag_id INT NOT NULL,
      PRIMARY KEY (restaurant_id, tag_id),
      CONSTRAINT fk_rt_rest FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      CONSTRAINT fk_rt_tag FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
]


def _connect(with_db=True):
    kw = dict(
        host=config.MYSQL_HOST,
        port=config.MYSQL_PORT,
        user=config.MYSQL_USER,
        password=config.MYSQL_PASSWORD,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
    )
    if with_db:
        kw["database"] = config.MYSQL_DB
    return pymysql.connect(**kw)


@contextmanager
def get_conn():
    conn = _connect(True)
    try:
        conn.autocommit(True)
        yield conn
    finally:
        conn.close()


def _table_exists(cur, table):
    cur.execute(
        "SELECT COUNT(*) AS c FROM information_schema.tables "
        "WHERE table_schema=%s AND table_name=%s",
        (config.MYSQL_DB, table),
    )
    return cur.fetchone()["c"] > 0


def _column_exists(cur, table, column):
    cur.execute(
        "SELECT COUNT(*) AS c FROM information_schema.columns "
        "WHERE table_schema=%s AND table_name=%s AND column_name=%s",
        (config.MYSQL_DB, table, column),
    )
    return cur.fetchone()["c"] > 0


def init_db():
    # 先确保数据库存在
    conn = _connect(False)
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"CREATE DATABASE IF NOT EXISTS `{config.MYSQL_DB}` "
                "DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
        conn.commit()
    finally:
        conn.close()

    # 建表 + 迁移
    conn = _connect(True)
    try:
        with conn.cursor() as cur:
            for stmt in _SCHEMA:
                cur.execute(stmt)

            # 迁移：旧的 category 字段 → 标签（一家饭店一个旧分类，转成对应标签）
            if _column_exists(cur, "restaurants", "category"):
                cur.execute(
                    "SELECT id, category FROM restaurants "
                    "WHERE category IS NOT NULL AND category <> ''"
                )
                for r in cur.fetchall():
                    cat = (r["category"] or "").strip()
                    if not cat:
                        continue
                    cur.execute("SELECT id FROM tags WHERE name=%s", (cat,))
                    t = cur.fetchone()
                    if not t:
                        cur.execute("INSERT INTO tags (name) VALUES (%s)", (cat,))
                        tid = cur.lastrowid
                    else:
                        tid = t["id"]
                    cur.execute(
                        "INSERT IGNORE INTO restaurant_tags (restaurant_id, tag_id) VALUES (%s,%s)",
                        (r["id"], tid),
                    )
                cur.execute("ALTER TABLE restaurants DROP COLUMN category")

            # 预置默认标签（幂等，不覆盖用户自定义）
            for t in config.DEFAULT_TAGS:
                cur.execute("INSERT IGNORE INTO tags (name) VALUES (%s)", (t,))
        conn.commit()
    finally:
        conn.close()
