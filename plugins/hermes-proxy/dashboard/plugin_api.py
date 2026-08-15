"""Hermes Proxy 插件后端 — 管理独立 mihomo 内核（不依赖 Clash Verge GUI）。

挂载于 /api/plugins/hermes-proxy/。前端通过 ctx.rest('/start') 等调用。

注意：web_server 用 spec_from_file_location 加载本文件，不会把本目录加入
sys.path——同目录的 proxy_core 必须手动注入路径才能 import。
"""
import json
import os
import sys
import time as _time
from pathlib import Path

# 关键：把本文件所在目录加入 sys.path，否则同目录的 proxy_core 无法导入
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi import APIRouter

# 让 proxy_core 使用插件数据目录（~/.hermes/proxy/）
_HOME = Path(os.environ.get("HERMES_HOME", str(Path.home() / "AppData/Local/hermes")))
os.environ.setdefault("HERMES_PROXY_DIR", str(_HOME / "proxy"))

from proxy_core import (  # noqa: E402  (同目录 proxy_core.py)
    MIXED_PORT,
    CTRL_PORT,
    CTRL_SECRET,
    api as _mihomo_api,
    check_env,
    heal_system_proxy,
    ip_info,
    network_mode,
    node_flags,
    probe_target,
    read_user_proxy_env,
    recommend_nodes,
    refresh_subscription,
    set_network_mode,
    speed_test,
    start,
    status,
    stop,
    subscription_add,
    subscription_info,
    subscription_remove,
    subscription_switch,
    traffic_stats,
    write_user_proxy_env,
)

router = APIRouter()

# 启动自愈：若系统代理指向本插件端口但内核没跑（上次 Hermes 关闭时留下的），
# 自动关闭系统代理，防止用户电脑断网。模块加载即执行一次。
try:
    heal_system_proxy()
except Exception:
    pass

# 前端直连 mihomo 控制口需要的常量（暴露给前端，前端 fetch 9096 用）
@router.get("/meta")
async def meta():
    return {
        "ctrl_port": CTRL_PORT,
        "ctrl_secret": CTRL_SECRET,
        "mixed_port": MIXED_PORT,
    }


@router.api_route("/status", methods=["GET", "POST"])
async def api_status():
    s = status()
    s["mixed_port"] = MIXED_PORT
    return s


@router.api_route("/start", methods=["GET", "POST"])
async def api_start():
    return start()


@router.api_route("/stop", methods=["GET", "POST"])
async def api_stop():
    return stop()


@router.api_route("/refresh", methods=["GET", "POST"])
def api_refresh():
    return refresh_subscription()


@router.api_route("/env", methods=["GET", "POST"])
def api_env(body: dict | None = None, value: str = ""):
    """GET/POST 均支持。value: http://127.0.0.1:7896 或空（关闭）。body 优先于 query。"""
    if body is not None and "https_proxy" in body:
        value = body.get("https_proxy", "")
    if body is None and not value:
        # 纯 GET 无参数 = 读状态
        return check_env()
    if value and not value.startswith("http"):
        return {"ok": False, "error": "HTTPS_PROXY 必须以 http:// 开头"}
    return write_user_proxy_env(value)


@router.post("/mihomo/{path:path}")
async def api_mihomo(path: str):
    """中转任意 mihomo REST API（POST 兼容 GET/PUT/DELETE）"""
    return _mihomo_api("/" + path)


@router.put("/mihomo/{path:path}")
async def api_mihomo_put(path: str, body: dict | None = None):
    return _mihomo_api("/" + path, method="PUT", body=body)


@router.api_route("/proxies", methods=["GET", "POST"])
async def api_proxies():
    return _mihomo_api("/proxies")


@router.api_route("/configs", methods=["GET", "POST"])
async def api_configs():
    return _mihomo_api("/configs")


"""------------------ 新增功能端点 ------------------"""


@router.api_route("/speedtest", methods=["GET", "POST"])
def api_speedtest():
    return speed_test()


@router.api_route("/ipinfo", methods=["GET", "POST"])
def api_ipinfo():
    return ip_info()


@router.api_route("/netmode", methods=["GET", "POST"])
def api_netmode(body: dict | None = None, mode: str = ""):
    if body and body.get("mode"):
        mode = body["mode"]
    if mode:
        return set_network_mode(mode)
    return network_mode()


@router.api_route("/traffic", methods=["GET", "POST"])
def api_traffic():
    return traffic_stats()


@router.api_route("/subinfo", methods=["GET", "POST"])
def api_subinfo(body: dict | None = None, action: str = "", url: str = ""):
    """GET/POST: {action: switch|add|remove, url} 或 query ?action=&url="""
    if body is not None:
        action = body.get("action", action)
        url = body.get("url", url)
    if body is None and not action:
        return subscription_info()
    if action == "switch":
        return subscription_switch(url)
    if action == "add":
        return subscription_add(url)
    if action == "remove":
        return subscription_remove(url)
    return {"ok": False, "error": "未知操作"}


@router.api_route("/nodeflags", methods=["GET", "POST"])
def api_nodeflags():
    """节点名 → 区域码映射（JP/SG/US...）"""
    return node_flags()


@router.api_route("/recommend", methods=["GET", "POST"])
def api_recommend(limit: int = 40):
    """实测所有节点对 AI API + 被墙站的连通性，推荐最优节点（约 1-2 分钟）"""
    return recommend_nodes(limit=limit)


@router.api_route("/probe", methods=["GET", "POST"])
def api_probe(body: dict | None = None, target: str = ""):
    """单项目标探测。POST body {target} 或 GET ?target=xxx"""
    if body is not None:
        target = body.get("target", target)
    if not target:
        return {"ok": False, "error": "缺少 target"}
    try:
        return probe_target(target)
    except Exception as e:
        # 记录异常便于排查
        try:
            import traceback
            logf = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "proxy", "api_error.log")
            with open(logf, "a", encoding="utf-8") as f:
                f.write(f"{_time.strftime('%Y-%m-%d %H:%M:%S')} /probe {target} ERROR: {e}\n{traceback.format_exc()}\n")
        except Exception:
            pass
        return {"ok": False, "error": f"后端异常: {str(e)[:100]}"}
