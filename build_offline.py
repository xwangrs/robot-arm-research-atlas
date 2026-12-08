"""运行 python3 build_offline.py，将网站源码的修改打包进可直接打开的 HTML。"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "打开图谱.html"


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def inline_import(match):
    names, filename = match.groups()
    source = re.sub(r"^export (?=function )", "", read(filename), flags=re.MULTILINE)
    # Each module keeps its own private declarations in the portable version.
    return f"const {{{names}}} = (() => {{\n{source}\nreturn {{{names}}};\n}})();"


def replace_once(text, original, replacement):
    if text.count(original) != 1:
        raise ValueError(f"在页面中需要一个入口 {original}")
    return text.replace(original, replacement)


def build():
    html = read("index.html").replace("在线图谱", "离线工作副本")
    html = replace_once(html, '<link rel="stylesheet" href="styles.css">', "<style>\n" + read("styles.css") + "\n</style>")
    graph = json.loads(read("data.json"))["focus_graph"]
    content = json.dumps(graph, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    scripts = [f'<script id="atlas-data" type="application/json">{content}</script>']
    code = re.sub(r"^import \{([^}]+)\} from '\./([\w.-]+\.js)';$", inline_import, read("app.js"), flags=re.MULTILINE)
    if re.search(r"^import\b", code, flags=re.MULTILINE) or "</script" in code.lower():
        raise ValueError("请检查尚未内嵌的模块或脚本结束标签")
    scripts.append('<script type="module">\n' + code + "\n</script>")
    html = replace_once(html, '<script type="module" src="app.js"></script>', "\n".join(scripts))
    temporary = OUTPUT.with_suffix(".tmp")
    temporary.write_text(html, encoding="utf-8")
    temporary.replace(OUTPUT)


if __name__ == "__main__":
    build()
