"""简单模糊匹配：精确 > 子串 > 子序列 > 编辑距离。返回按匹配度排序的结果。"""


def _levenshtein(a, b):
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _is_subsequence(q, s):
    it = iter(s)
    return all(ch in it for ch in q)


def _score(name, query):
    nl = name.lower()
    ql = query.lower().strip()
    if not ql:
        return 0, False
    if ql == nl:
        return 10000 - len(nl), True
    if ql in nl:
        return 9000 - len(nl), True
    if _is_subsequence(ql, nl):
        return 5000 - len(nl), True
    d = _levenshtein(ql, nl)
    if d <= max(2, len(ql) // 2):
        return 1000 - d * 50, True
    return -1, False


def fuzzy_filter(rows, query):
    """rows: list of dicts，每项需含 name 字段。返回按匹配度从高到低排序的新列表。"""
    query = (query or "").strip()
    if not query:
        return rows
    scored = []
    for r in rows:
        s, ok = _score(r["name"], query)
        if ok:
            scored.append((s, r))
    scored.sort(key=lambda x: -x[0])
    return [r for _, r in scored]
