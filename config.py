"""全局配置。

所有项都可用环境变量覆盖。敏感信息（如数据库密码）请放到项目根目录的 .env 文件里，
该文件已被 .gitignore 忽略、不会提交到 git；可参考 .env.example 填写。
"""
import os

_BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_dotenv(path):
    """极简 .env 加载器：读取 KEY=VALUE 写入环境变量（不覆盖已存在的变量）。"""
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


_load_dotenv(os.path.join(_BASE_DIR, ".env"))

# MySQL 连接
MYSQL_HOST = os.environ.get("FOOD_MYSQL_HOST", "127.0.0.1")
MYSQL_PORT = int(os.environ.get("FOOD_MYSQL_PORT", "3306"))
MYSQL_USER = os.environ.get("FOOD_MYSQL_USER", "root")
MYSQL_PASSWORD = os.environ.get("FOOD_MYSQL_PASSWORD", "")
MYSQL_DB = os.environ.get("FOOD_MYSQL_DB", "food_lottery")

# 服务监听
HOST = os.environ.get("FOOD_HOST", "0.0.0.0")
PORT = int(os.environ.get("FOOD_PORT", "8000"))

# 首次初始化时预置的默认标签（可自行新建、删除、多选）
DEFAULT_TAGS = ["自助餐", "漂亮饭", "火锅", "烧烤"]

# 三种抽奖模式
MODES = {
    "equal": "平均概率",
    "economy": "经济模式",
    "custom": "自定义概率",
}
