"""三种抽奖概率模式的权重计算。

- equal   ：每个权重都等于 1
- economy ：越贵概率越低，权重 = 1 / 人均价格（价格缺失/<=0 时按 1 处理）
- custom  ：直接用用户给的自定义权重（全部为 0 时退化为平均）
"""


def compute_weights(items, mode):
    """items: list[dict]，每项含 price(可选) 与 custom_weight(自定义模式可选)。

    返回新列表，每项额外带上 weight(参与抽奖的权重) 与 probability(百分比)。
    """
    items = [dict(it) for it in items]
    n = len(items)

    if mode == "economy":
        raw = []
        for it in items:
            p = it.get("price")
            try:
                p = float(p)
            except (TypeError, ValueError):
                p = 0.0
            raw.append((1.0 / p) if p and p > 0 else 1.0)
    elif mode == "custom":
        raw = []
        for it in items:
            w = it.get("custom_weight")
            try:
                w = float(w)
            except (TypeError, ValueError):
                w = 0.0
            raw.append(w if w > 0 else 0.0)
        if sum(raw) <= 0:
            raw = [1.0] * n
    else:  # equal
        raw = [1.0] * n

    total = sum(raw) or 1.0
    for it, w in zip(items, raw):
        it["weight"] = round(w, 6)
        it["probability"] = round(w / total * 100.0, 2)
    return items
