"""把当前数据快照打包进一个离线自包含的 HTML 分享文件。"""
import json
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")


def build_export_html(data):
    tpl_path = os.path.join(STATIC_DIR, "export_template.html")
    lottery_path = os.path.join(STATIC_DIR, "lottery.js")

    with open(tpl_path, "r", encoding="utf-8") as f:
        html = f.read()
    with open(lottery_path, "r", encoding="utf-8") as f:
        lottery_js = f.read()

    # 防止数据里的 </script> 破坏 HTML；把 < 转义成 JSON 的 \u003c
    data_json = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")

    html = html.replace("__LOTTERY_JS__", lottery_js)
    html = html.replace("__DATA_JSON__", data_json)
    html = html.replace("__EXPORT_TIME__", data.get("generated_at", ""))
    return html
