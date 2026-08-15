#!/usr/bin/env python3
"""Hermes Proxy 核心模块：订阅解析 + 配置生成 + mihomo 进程管理。
独立于 Clash Verge GUI 运行，供 Hermes 桌面插件后端调用。
"""
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

# 数据目录（插件后端运行时用 ~/.hermes/proxy/，开发测试用项目目录）
DATA_DIR = Path(os.environ.get("HERMES_PROXY_DIR", str(Path.home() / "AppData/Local/hermes/proxy")))
MIHOMO_EXE = Path(os.environ.get("HERMES_MIHOMO_EXE", r"C:\Program Files\Clash Verge\verge-mihomo.exe"))

MIXED_PORT = 7896          # 独立代理端口（避开 Clash Verge 的 7897）
CTRL_PORT = 9096           # external-controller 端口（避开 Verge 未监听的 9097）
CTRL_SECRET = "hermes-proxy"  # controller secret
# 订阅地址不硬编码：从 subscriptions.json 读取（active 订阅），保护隐私
SUBSCRIPTION_URL = ""
TEST_URL = "http://www.gstatic.com/generate_204"

INFO_NAME_PATTERNS = re.compile(r"(剩余流量|重置|到期|套餐|流量)")


def decode_subscription(content: bytes) -> tuple[str, list[dict]]:
    """订阅内容 → (格式, 代理列表)。
    机场对 clash 客户端 UA 返回完整 yaml；对通用 UA 返回 base64 的 vless 链接列表。
    返回 'yaml' 或 'vless' 两种格式的解析结果。
    """
    text = content.decode("utf-8", errors="ignore")
    # 1) 先试 yaml（含 proxies 键即视为 clash 配置）
    if "proxies:" in text:
        try:
            import yaml
            cfg = yaml.safe_load(text)
            proxies = cfg.get("proxies") or []
            return "yaml", proxies
        except Exception:
            pass
    # 2) base64 vless 链接列表
    try:
        text = base64.b64decode(content).decode("utf-8", errors="ignore")
    except Exception:
        pass
    uris = [ln.strip() for ln in text.splitlines() if ln.strip().startswith("vless://")]
    proxies = []
    for u in uris:
        p = parse_vless(u)
        if p and not INFO_NAME_PATTERNS.search(p["name"]):
            proxies.append(p)
    return "vless", proxies


def parse_vless(uri: str) -> dict | None:
    """vless://uuid@server:port?params#name → mihomo proxy dict"""
    rest = uri[len("vless://"):]
    try:
        userinfo, at_rest = rest.split("@", 1)
        hostport, _, frag = at_rest.partition("#")
        hostport, _, params = hostport.partition("?")
        server, port = hostport.rsplit(":", 1)
        qs = urllib.parse.parse_qs(params)
        name = urllib.parse.unquote(frag).strip()
        if not name:
            return None
        p = {
            "name": name,
            "type": "vless",
            "server": server,
            "port": int(port),
            "uuid": userinfo,
            "network": qs.get("type", [""])[0] or "tcp",
            "tls": qs.get("security", [""])[0] == "tls",
        }
        sni = qs.get("sni") or qs.get("host")
        if sni:
            p["servername"] = sni[0]
        if p["network"] == "ws":
            ws = {"path": (qs.get("path") or ["/"])[0]}
            host = qs.get("host")
            if host:
                ws["headers"] = {"Host": host[0]}
            p["ws-opts"] = ws
        return p
    except Exception:
        return None


def build_config(proxies: list[dict], mixed_port=MIXED_PORT, ctrl_port=CTRL_PORT,
                 secret=CTRL_SECRET) -> dict:
    """生成完整 mihomo 配置（节点 + 分组 + 基础规则）"""
    names = [p["name"] for p in proxies]
    return {
        "mixed-port": mixed_port,
        "allow-lan": False,
        "mode": "rule",
        "log-level": "warning",
        "ipv6": False,
        "external-controller": f"127.0.0.1:{ctrl_port}",
        "secret": secret,
        "proxy-groups": [
            {"name": "🚀 节点选择", "type": "select",
             "proxies": ["♻️ 自动选择"] + names},
            {"name": "♻️ 自动选择", "type": "url-test",
             "url": TEST_URL, "interval": 300, "tolerance": 50, "proxies": names},
            {"name": "🐟 漏网之鱼", "type": "select",
             "proxies": ["🚀 节点选择", "♻️ 自动选择", "DIRECT"]},
        ],
        "rules": [
            "GEOIP,CN,DIRECT",
            "MATCH,🐟 漏网之鱼",
        ],
        "proxies": proxies,
    }


def ensure_geoip_files(data_dir: Path):
    """mihomo 需要 geodata 数据（GEOIP/GEOSITE 规则用）。从 Clash Verge 资源目录复制。"""
    import shutil
    src_dir = Path(r"C:\Program Files\Clash Verge\resources")
    for fname in ("Country.mmdb", "geoip.dat", "geosite.dat"):
        src = src_dir / fname
        dst = data_dir / fname
        if not dst.exists() and src.exists():
            try:
                shutil.copy2(src, dst)
            except Exception:
                pass


def fetch_subscription(url: str, proxy: str | None = None) -> bytes:
    """拉取订阅。proxy 形如 http://127.0.0.1:7897（借 Clash Verge 拉首包）"""
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "clash-verge/2.5.2"})
    if proxy:
        handler = urllib.request.ProxyHandler({"http": proxy, "https": proxy})
        opener = urllib.request.build_opener(handler)
    else:
        opener = urllib.request.build_opener()
    with opener.open(req, timeout=40) as r:
        return r.read()


def _active_sub_url() -> str:
    """当前激活的订阅地址（来自 subscriptions.json，用户通过面板添加/切换）"""
    try:
        return _load_subs().get("active", "") or SUBSCRIPTION_URL
    except Exception:
        return SUBSCRIPTION_URL or ""


def refresh_subscription(proxy: str | None = None) -> list[dict]:
    """拉订阅 → 解析 → 过滤信息伪节点 → 写配置 → 重启内核。
    直连失败时自动借 Clash Verge 的 7897 端口拉首包（鸡生蛋问题：第一次拉订阅需要代理）。
    拉取失败时返回错误（不抛异常），保留本地缓存配置继续使用。
    """
    sub_url = _active_sub_url()
    if not sub_url:
        return {"ok": False, "count": 0,
                "error": "未配置订阅链接，请先在面板「订阅信息」中添加"}
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ensure_geoip_files(DATA_DIR)
    content = None
    err = ""
    try:
        content = fetch_subscription(sub_url)
    except Exception as e1:
        # 降级链：自己的内核(7896) → Clash Verge(7897)
        attempts = []
        if status()["running"]:
            attempts.append(("本插件内核", f"http://127.0.0.1:{MIXED_PORT}"))
        attempts.append(("Clash Verge", proxy or "http://127.0.0.1:7897"))
        for label, p in attempts:
            try:
                content = fetch_subscription(sub_url, p)
                break
            except Exception as e:
                err += f"{label}: {str(e)[:50]}; "
        if content is None:
            err = "直连: " + str(e1)[:50] + "; " + err
    if content is None:
        # 拉取失败：保留缓存配置（若有），返回错误
        if (DATA_DIR / "config.yaml").exists():
            return {"ok": False, "count": 0, "error": "订阅拉取失败（" + err + "），已保留本地缓存配置", "cached": True}
        return {"ok": False, "count": 0, "error": "订阅拉取失败（" + err + "）且无本地缓存"}
    (DATA_DIR / "subscription.cache").write_bytes(content)
    fmt, proxies = decode_subscription(content)
    if not proxies:
        return {"ok": False, "count": 0, "format": fmt, "names": [],
                "error": "订阅解析失败（格式: " + fmt + "）"}
    import yaml
    if fmt == "yaml":
        # 订阅自带完整配置：保留 proxy-groups/rules，只注入端口与 controller
        raw_cfg = yaml.safe_load(content.decode("utf-8", errors="ignore"))
        cfg = {k: v for k, v in raw_cfg.items() if k not in
               ("mixed-port", "port", "socks-port", "external-controller",
                "secret", "allow-lan", "mode", "ipv6", "tun")}
        cfg.update({
            "mixed-port": MIXED_PORT, "allow-lan": False, "mode": "rule",
            "ipv6": False, "external-controller": f"127.0.0.1:{CTRL_PORT}",
            "secret": CTRL_SECRET,
            "external-controller-cors": {
                "allow-private-network": True,
                "allow-origins": ["*"],   # Hermes 桌面端(Electron)直连控制口
            },
        })
    else:
        cfg = build_config(proxies)
    (DATA_DIR / "config.yaml").write_text(
        yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False), encoding="utf-8")
    return {"ok": True, "count": len(proxies), "format": fmt,
            "names": [p["name"] for p in proxies]}


def start(proxy: str | None = None) -> dict:
    """确保 mihomo 在跑（配置不存在则先拉订阅）。返回状态。"""
    cfg_path = DATA_DIR / "config.yaml"
    if not cfg_path.exists():
        refresh_subscription(proxy)
    if not MIHOMO_EXE.exists():
        return {"ok": False, "error": f"内核不存在: {MIHOMO_EXE}"}
    if status()["running"]:
        return {"ok": True, "running": True}
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    # DETACHED_PROCESS: 内核独立常驻，不随 Hermes gateway 退出——系统代理模式下
    # 关闭 Hermes 也不会断网（7896 仍有人监听）
    flags = subprocess.CREATE_NO_WINDOW
    if os.name == "nt":
        flags |= getattr(subprocess, "DETACHED_PROCESS", 0)
    proc = subprocess.Popen(
        [str(MIHOMO_EXE), "-d", str(DATA_DIR), "-f", str(cfg_path)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=flags)
    # 等 controller 就绪
    for _ in range(30):
        time.sleep(0.3)
        if status()["running"]:
            return {"ok": True, "running": True, "pid": proc.pid}
    return {"ok": False, "running": False, "error": "内核启动超时"}


def stop() -> dict:
    """停止 mihomo（按进程名+工作目录匹配，避免误杀 Clash Verge 的内核）"""
    import psutil
    for p in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            if p.info["name"] and "mihomo" in p.info["name"].lower():
                cmd = " ".join(p.info["cmdline"] or [])
                if str(DATA_DIR) in cmd:
                    p.kill()
        except Exception:
            pass
    return {"ok": True, "running": False}


def status() -> dict:
    """代理状态：进程 + controller API 可达性"""
    import urllib.request
    try:
        req = urllib.request.Request(
            f"http://127.0.0.1:{CTRL_PORT}/version",
            headers={"Authorization": f"Bearer {CTRL_SECRET}"})
        with urllib.request.urlopen(req, timeout=2) as r:
            v = json.loads(r.read())
            return {"running": True, "version": v.get("version", "")}
    except Exception:
        return {"running": False}


def api(path: str, method: str = "GET", body: dict | None = None) -> dict:
    """中转 mihomo REST API（给前端调用）"""
    import urllib.request
    url = f"http://127.0.0.1:{CTRL_PORT}{path}"
    headers = {"Authorization": f"Bearer {CTRL_SECRET}"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as r:
        raw = r.read()
        return json.loads(raw) if raw else {}


def check_env() -> dict:
    """检查用户级环境变量 HTTPS_PROXY（读注册表 HKCU\Environment，反映持久设置而非当前进程）"""
    return {"https_proxy": read_user_proxy_env(),
            "active": bool(read_user_proxy_env())}


def read_user_proxy_env() -> str:
    """读 HKCU\Environment 的 HTTPS_PROXY（setx 持久设置存这里）"""
    if os.name != "nt":
        return os.environ.get("HTTPS_PROXY") or ""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
            v, _ = winreg.QueryValueEx(k, "HTTPS_PROXY")
            return str(v or "")
    except FileNotFoundError:
        return ""
    except Exception:
        return ""


def write_user_proxy_env(value: str) -> dict:
    """写/删 HKCU\Environment 的 HTTPS_PROXY，并广播 WM_SETTINGCHANGE 让系统刷新。
    同时写入当前进程 os.environ —— Hermes 的 gateway 就是本进程，Python 的
    httpx/requests 每次请求时读 os.environ，因此**立即生效，无需重启 Hermes**。
    value 为空串 = 删除（切回直连）。"""
    # 安全阀：开启前必须确认内核在跑，否则 Hermes 请求会打到死端口 ECONNREFUSED
    # （2026-08 断网事故根因：插件崩溃后 HTTPS_PROXY 残留指向已死的 7896）
    if value and not status()["running"]:
        return {"ok": False, "error": "代理内核未运行，请先「启动」代理再开启 Hermes 走代理"}
    if os.name != "nt":
        return {"ok": False, "error": "仅 Windows 支持"}
    import winreg
    import ctypes
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment",
                        0, winreg.KEY_SET_VALUE) as k:
        if value:
            winreg.SetValueEx(k, "HTTPS_PROXY", 0, winreg.REG_SZ, value)
        else:
            try:
                winreg.DeleteValue(k, "HTTPS_PROXY")
            except FileNotFoundError:
                pass
    # 当前进程立即生效（Hermes gateway 的 API 请求走 httpx，请求时读 os.environ）
    if value:
        os.environ["HTTPS_PROXY"] = value
        os.environ["https_proxy"] = value
    else:
        os.environ.pop("HTTPS_PROXY", None)
        os.environ.pop("https_proxy", None)
    # 广播环境变量变更，让 explorer/新进程感知
    try:
        HWND_BROADCAST = 0xFFFF
        WM_SETTINGCHANGE = 0x001A
        ctypes.windll.user32.SendMessageTimeoutW(
            HWND_BROADCAST, WM_SETTINGCHANGE, 0, "Environment", 2, 5000, None)
    except Exception:
        pass
    return {"ok": True, "https_proxy": read_user_proxy_env(),
            "immediate": True, "note": "当前 Hermes 进程已生效"}


"""---------------------- 新增功能模块 ----------------------"""

import time as _time
import urllib.request as _ur
import urllib.parse as _up

_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"


def _opener(via_proxy: bool):
    if via_proxy:
        proxy = f"http://127.0.0.1:{MIXED_PORT}"
        return _ur.build_opener(_ur.ProxyHandler({"http": proxy, "https": proxy}))
    # 显式空 ProxyHandler 禁用环境变量代理（HTTPS_PROXY 打开时会污染"直连"探测）
    return _ur.build_opener(_ur.ProxyHandler({}))


def _probe(url: str, via_proxy: bool, timeout: float = 12,
           upload: bytes | None = None, max_download_s: float = 15) -> dict:
    """单次探测：延迟 + 状态码 + 可选上传/下载速率。失败返回 error。
    max_download_s: 下载读取的总时间上限（慢速流会无限阻塞，必须截断）。"""
    t0 = _time.monotonic()
    data = None
    headers = {"User-Agent": _UA}
    if upload is not None:
        data = upload
        headers["Content-Length"] = str(len(upload))
    req = _ur.Request(url, data=data, headers=headers)
    try:
        with _opener(via_proxy).open(req, timeout=timeout) as r:
            # 下载测速：最多读 6MB 且总耗时不超过 max_download_s（防止慢速流卡死）
            read = 0
            t1 = _time.monotonic()
            while read < 6 * 1024 * 1024 and (_time.monotonic() - t1) < max_download_s:
                chunk = r.read(64 * 1024)
                if not chunk:
                    break
                read += len(chunk)
            t2 = _time.monotonic()
        latency = round((t1 - t0) * 1000)
        speed = round(read / 1024 / 1024 / max(t2 - t1, 1e-6), 2) if read else None
        return {"url": url, "via_proxy": via_proxy, "status": r.status,
                "latency_ms": latency, "speed_mbps": speed, "bytes": read}
    except Exception as e:
        return {"url": url, "via_proxy": via_proxy, "error": str(e)[:120],
                "latency_ms": round((_time.monotonic() - t0) * 1000)}


def _speedtest_cli() -> dict:
    """Ookla Speedtest 官方节点测速（经代理）。约 60-90s。"""
    try:
        import speedtest
    except ImportError:
        return {"error": "speedtest-cli 未安装"}
    old = {k: os.environ.get(k) for k in ("HTTPS_PROXY", "HTTP_PROXY")}
    os.environ["HTTPS_PROXY"] = f"http://127.0.0.1:{MIXED_PORT}"
    os.environ["HTTP_PROXY"] = f"http://127.0.0.1:{MIXED_PORT}"
    try:
        s = speedtest.Speedtest()
        s.get_best_server()
        server = s.best
        s.download()
        s.upload()
        r = s.results.dict()
        return {"download_mbps": round(r["download"] / 1e6, 2),
                "upload_mbps": round(r["upload"] / 1e6, 2),
                "ping_ms": round(r["ping"]),
                "server": f"{server['host']} ({server.get('country', '')})"}
    except Exception as e:
        return {"error": str(e)[:100]}
    finally:
        for k, v in old.items():
            if v:
                os.environ[k] = v
            else:
                os.environ.pop(k, None)


def speed_test() -> dict:
    """测速：Speedtest 官方节点（下载/上传/延迟）+ AI API + 被墙站连通性（走代理并行）"""
    if not status()["running"]:
        return {"ok": False, "error": "代理内核未运行，请先启动"}
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=4) as ex:
        f_speed = ex.submit(_speedtest_cli)
        f_lat = ex.submit(_probe, "http://www.gstatic.com/generate_204", True, 10, None)
        f_ai = ex.submit(lambda: {
            "opencode.ai": _probe("https://opencode.ai/zen/go/v1/models", True, timeout=15),
            "api.openai.com": _probe("https://api.openai.com/v1/models", True, timeout=15),
            "api.anthropic.com": _probe("https://api.anthropic.com/v1/models", True, timeout=15),
        })
        f_sites = ex.submit(lambda: {
            "Google": _probe("https://www.google.com/generate_204", True, timeout=12),
            "GitHub": _probe("https://github.com", True, timeout=12),
            "YouTube": _probe("https://www.youtube.com/generate_204", True, timeout=12),
            "X/Twitter": _probe("https://x.com", True, timeout=12),
        })
        sp = f_speed.result()
        latency = f_lat.result()
        ai_apis = f_ai.result()
        blocked_sites = f_sites.result()
    speed_ok = "error" not in sp
    return {"ok": True,
            "download_mbps": sp.get("download_mbps") if speed_ok else None,
            "upload_mbps": sp.get("upload_mbps") if speed_ok else None,
            "ping_ms": sp.get("ping_ms") if speed_ok else None,
            "speed_server": sp.get("server") if speed_ok else None,
            "speed_error": sp.get("error") if not speed_ok else None,
            "latency_ms": latency.get("latency_ms"), "latency_status": latency.get("status"),
            "ai_apis": ai_apis, "blocked_sites": blocked_sites}


def ip_info() -> dict:
    """直连本机出口 IP vs 代理出口 IP + 地理位置"""
    direct_ip = ""
    try:
        with _opener(False).open("https://myip.ipip.net", timeout=8) as r:
            text = r.read().decode("utf-8", errors="ignore")
        m = re.search(r"\d+\.\d+\.\d+\.\d+", text)
        direct_ip = m.group(0) if m else text.strip()[:40]
    except Exception:
        pass
    proxied = _probe("https://api.ipify.org", True, timeout=10)
    geo = {}
    try:
        import json as _json
        with _opener(True).open("https://ipinfo.io/json", timeout=10) as r:
            geo = _json.loads(r.read().decode())
    except Exception:
        pass
    return {"direct_ip": direct_ip,
            "proxy_ip": _extract_ip_from_probe(proxied),
            "geo": geo}


def _extract_ip_from_probe(p: dict) -> str:
    """_probe 不保留 body；这里用独立请求取纯 IP"""
    try:
        with _opener(p["via_proxy"]).open(p["url"], timeout=8) as r:
            return r.read().decode().strip()[:64]
    except Exception:
        return ""


"""---------------------- 流量统计 ----------------------"""


def traffic_stats() -> dict:
    """持久化流量统计：今日/累计（采样 mihomo 累计字节，差值按天归档）"""
    if not status()["running"]:
        return _read_traffic_file()
    import json as _json
    try:
        conn = api("/connections")
        dtotal = conn.get("downloadTotal", 0)
        utotal = conn.get("uploadTotal", 0)
    except Exception:
        return _read_traffic_file()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    f = DATA_DIR / "traffic.json"
    data = {"days": {}, "last": None}
    if f.exists():
        try:
            data = _json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            pass
    today = _time.strftime("%Y-%m-%d")
    last = data.get("last")
    if last and last.get("date") == today:
        dd = max(0, dtotal - last.get("d", dtotal))
        du = max(0, utotal - last.get("u", utotal))
        day = data["days"].setdefault(today, {"down": 0, "up": 0})
        day["down"] += dd
        day["up"] += du
    data["last"] = {"date": today, "d": dtotal, "u": utotal}
    # 清理 60 天前的数据
    import datetime
    cutoff = (datetime.date.today() - datetime.timedelta(days=60)).isoformat()
    for k in list(data["days"]):
        if k < cutoff:
            data["days"].pop(k)
    f.write_text(_json.dumps(data), encoding="utf-8")
    today_stats = data["days"].get(today, {"down": 0, "up": 0})
    total_down = sum(v["down"] for v in data["days"].values())
    total_up = sum(v["up"] for v in data["days"].values())
    return {"today": today_stats, "total": {"down": total_down, "up": total_up},
            "session": {"down": dtotal, "up": utotal}, "days": len(data["days"])}


def _read_traffic_file() -> dict:
    import json as _json
    f = DATA_DIR / "traffic.json"
    if not f.exists():
        return {"today": {"down": 0, "up": 0}, "total": {"down": 0, "up": 0},
                "session": {"down": 0, "up": 0}, "days": 0}
    try:
        data = _json.loads(f.read_text(encoding="utf-8"))
        today = _time.strftime("%Y-%m-%d")
        today_stats = data.get("days", {}).get(today, {"down": 0, "up": 0})
        total_down = sum(v["down"] for v in data.get("days", {}).values())
        total_up = sum(v["up"] for v in data.get("days", {}).values())
        return {"today": today_stats, "total": {"down": total_down, "up": total_up},
                "session": {"down": 0, "up": 0}, "days": len(data.get("days", {}))}
    except Exception:
        return {"today": {"down": 0, "up": 0}, "total": {"down": 0, "up": 0},
                "session": {"down": 0, "up": 0}, "days": 0}


"""---------------------- 订阅管理 ----------------------"""

SUB_FILE = DATA_DIR / "subscriptions.json"


def _load_subs() -> dict:
    import json as _json
    if SUB_FILE.exists():
        try:
            return _json.loads(SUB_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"active": SUBSCRIPTION_URL, "list": [SUBSCRIPTION_URL]}


def _save_subs(subs: dict):
    import json as _json
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SUB_FILE.write_text(_json.dumps(subs, ensure_ascii=False), encoding="utf-8")


def subscription_info() -> dict:
    """订阅信息：剩余流量/重置/到期（解析订阅缓存里的信息伪节点）+ 当前订阅 + 列表"""
    import json as _json
    import re as _re
    subs = _load_subs()
    info = {"remaining": None, "reset": None, "expiry": None, "raw": []}
    cache = DATA_DIR / "subscription.cache"
    if cache.exists():
        text = cache.read_text(encoding="utf-8", errors="ignore")
        # yaml 格式：节点名带信息
        for m in _re.finditer(r"name:\s*[\"']?([^\"'\n]+)", text):
            n = m.group(1)
            if "剩余流量" in n:
                gb = _re.search(r"[\d.]+(?:\s*GB|\s*GiB)", n)
                info["remaining"] = gb.group(0) if gb else n[:40]
                info["raw"].append(n)
            elif "重置" in n:
                info["reset"] = n[:48]
            elif "到期" in n:
                d = _re.search(r"20\d{2}[-/]\d{1,2}[-/]\d{1,2}", n)
                info["expiry"] = d.group(0) if d else n[:48]
        # base64 vless 格式
        if not info["raw"]:
            try:
                import base64 as _b64
                dec = _b64.b64decode(text).decode("utf-8", errors="ignore")
                for line in dec.splitlines():
                    if "#" in line:
                        n = _up.unquote(line.split("#", 1)[1])
                        if "剩余流量" in n:
                            gb = _re.search(r"[\d.]+(?:\s*GB|\s*GiB)", n)
                            info["remaining"] = gb.group(0) if gb else n[:40]
                            info["raw"].append(n)
                        elif "重置" in n:
                            info["reset"] = n[:48]
                        elif "到期" in n:
                            d = _re.search(r"20\d{2}[-/]\d{1,2}[-/]\d{1,2}", n)
                            info["expiry"] = d.group(0) if d else n[:48]
            except Exception:
                pass
    return {"ok": True, "info": info, "active": subs["active"], "list": subs["list"],
            "count": len(subs["list"])}


def subscription_add(url: str) -> dict:
    subs = _load_subs()
    if url not in subs["list"]:
        subs["list"].append(url)
    _save_subs(subs)
    return {"ok": True, "list": subs["list"]}


def subscription_switch(url: str) -> dict:
    subs = _load_subs()
    if url not in subs["list"]:
        return {"ok": False, "error": "订阅不在列表中"}
    subs["active"] = url
    _save_subs(subs)
    # 重新拉取；成功则重启内核加载新配置，失败则保持旧配置继续运行
    try:
        r = refresh_subscription()
    except Exception as e:
        r = {"ok": False, "error": str(e)[:100]}
    if r.get("ok"):
        stop()
        start()
    else:
        if not status()["running"]:
            start()
    return {**r, "active": url}


def subscription_remove(url: str) -> dict:
    subs = _load_subs()
    if url in subs["list"]:
        subs["list"].remove(url)
    if subs["active"] == url and subs["list"]:
        subs["active"] = subs["list"][0]
    _save_subs(subs)
    return {"ok": True, "active": subs["active"], "list": subs["list"]}


"""---------------------- 网络模式 ----------------------"""

SYS_PROXY_EXE = Path(r"C:\Program Files\Clash Verge\resources\sysproxy.exe")


def network_mode() -> dict:
    """当前模式：tun / system-proxy / proxy（仅端口）"""
    cfg_path = DATA_DIR / "config.yaml"
    tun = False
    if cfg_path.exists():
        import yaml as _yaml
        try:
            cfg = _yaml.safe_load(cfg_path.read_text(encoding="utf-8"))
            tun = bool((cfg.get("tun") or {}).get("enable"))
        except Exception:
            pass
    sys_proxy = False
    sys_proxy_addr = ""
    if os.name == "nt":
        import winreg as _wr
        try:
            with _wr.OpenKey(_wr.HKEY_CURRENT_USER,
                             r"Software\Microsoft\Windows\CurrentVersion\Internet Settings") as k:
                sys_proxy = bool(_wr.QueryValueEx(k, "ProxyEnable")[0])
                try:
                    sys_proxy_addr = _wr.QueryValueEx(k, "ProxyServer")[0] or ""
                except Exception:
                    pass
        except Exception:
            pass
    mode = "tun" if tun else ("system" if sys_proxy else "proxy")
    return {"mode": mode, "tun": tun, "system_proxy": sys_proxy,
            "system_proxy_addr": sys_proxy_addr, "port": MIXED_PORT}


def heal_system_proxy() -> dict:
    """启动自愈：代理（HTTPS_PROXY 环境变量或 Windows 系统代理）指向本插件端口
    但内核未运行 → 自动清除/关闭，防止 Hermes 请求全部打到死端口断网。
    在 Hermes 启动、插件后端加载时调用一次。

    2026-08-16 新增环境变量自愈：此前只处理系统代理，HTTPS_PROXY 残留
    （插件崩溃/异常退出留下）会把 Hermes 自身请求全部打进死端口——断网事故根因。
    """
    actions = []
    # 0) HTTPS_PROXY 环境变量自愈（Hermes 自身 httpx 请求读 os.environ / 注册表持久值）
    cur = read_user_proxy_env()
    if cur and f"127.0.0.1:{MIXED_PORT}" in cur and not status()["running"]:
        write_user_proxy_env("")
        actions.append("cleared HTTPS_PROXY env")
    # 1) Windows 系统代理自愈（仅当系统代理指向我们端口且内核没跑时；指向别处如
    #    Clash Verge 不动）
    nm = network_mode()
    if (nm["system_proxy"] and f":{MIXED_PORT}" in nm.get("system_proxy_addr", "")
            and not status()["running"] and os.name == "nt"):
        import winreg as _wr
        import ctypes as _ct
        try:
            with _wr.OpenKey(_wr.HKEY_CURRENT_USER,
                             r"Software\Microsoft\Windows\CurrentVersion\Internet Settings",
                             0, _wr.KEY_SET_VALUE) as k:
                _wr.SetValueEx(k, "ProxyEnable", 0, _wr.REG_DWORD, 0)
            _ct.windll.user32.SendMessageTimeoutW(
                0xFFFF, 0x001A, 0, "Internet Settings", 2, 3000, None)
            actions.append("disabled system proxy")
        except Exception as e:
            return {"ok": False, "error": str(e)}
    if not actions:
        return {"ok": True, "action": "none"}
    return {"ok": True, "action": "healed", "detail": "; ".join(actions),
            "reason": "代理内核未运行，已自动恢复网络（防断网自愈）"}


def set_network_mode(mode: str) -> dict:
    """切换模式：'proxy'（仅代理端口）/ 'system'（+系统代理）/ 'tun'（全局虚拟网卡）"""
    import winreg as _wr
    import ctypes as _ct
    if mode not in ("proxy", "system", "tun"):
        return {"ok": False, "error": "未知模式"}
    # 1) 系统代理开关（HKCU Internet Settings）
    if os.name == "nt":
        key = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings"
        with _wr.OpenKey(_wr.HKEY_CURRENT_USER, key, 0, _wr.KEY_SET_VALUE) as k:
            if mode == "system":
                _wr.SetValueEx(k, "ProxyEnable", 0, _wr.REG_DWORD, 1)
                _wr.SetValueEx(k, "ProxyServer", 0, _wr.REG_SZ, f"127.0.0.1:{MIXED_PORT}")
            else:
                _wr.SetValueEx(k, "ProxyEnable", 0, _wr.REG_DWORD, 0)
        try:
            _ct.windll.user32.SendMessageTimeoutW(
                0xFFFF, 0x001A, 0, "Internet Settings", 2, 3000, None)
        except Exception:
            pass
    # 2) TUN 开关（改配置 + 重启内核）
    cfg_path = DATA_DIR / "config.yaml"
    if cfg_path.exists():
        import yaml as _yaml
        cfg = _yaml.safe_load(cfg_path.read_text(encoding="utf-8"))
        tun = cfg.setdefault("tun", {})
        tun["enable"] = (mode == "tun")
        tun.setdefault("stack", "gvisor")
        tun.setdefault("auto-route", True)
        tun.setdefault("auto-detect-interface", True)
        tun.setdefault("dns-hijack", ["any:53"])
        cfg_path.write_text(_yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False),
                            encoding="utf-8")
        if status()["running"]:
            stop()
            start()
    return {**network_mode(), "ok": True,
            "note": "TUN 模式需要管理员权限，若未生效请以管理员运行 Hermes"}


"""---------------------- 节点国旗与单点探测 ----------------------
Windows 的字体不支持 emoji 国旗（显示空白/字母），改用区域码徽章（JP/SG/US），
即 Clash Verge 同款展示方式。"""

FLAG_MAP = {
    "日本": "JP", "东京": "JP", "大阪": "JP",
    "新加坡": "SG",
    "美国": "US", "圣何塞": "US", "洛杉矶": "US", "硅谷": "US",
    "香港": "HK",
    "台湾": "TW",
    "韩国": "KR",
    "英国": "GB", "伦敦": "GB",
    "德国": "DE", "法兰克福": "DE",
    "法国": "FR",
    "俄罗斯": "RU",
    "加拿大": "CA",
    "澳大利亚": "AU",
    "泰国": "TH",
    "越南": "VN",
    "印度": "IN",
    "菲律宾": "PH",
    "马来西亚": "MY",
    "印尼": "ID",
    "土耳其": "TR",
    "荷兰": "NL",
    "阿联酋": "AE",
    "巴西": "BR",
    "意大利": "IT",
    "西班牙": "ES",
    "沙特": "SA",
}

_SERVER_FLAG_SUFFIX = [
    (".jp", "JP"), (".sg", "SG"), (".us", "US"), (".hk", "HK"),
    (".tw", "TW"), (".kr", "KR"), (".de", "DE"), (".uk", "GB"),
    (".fr", "FR"), (".ca", "CA"), (".au", "AU"), (".th", "TH"),
    (".vn", "VN"), (".in", "IN"), (".my", "MY"), (".ph", "PH"),
    (".id", "ID"), (".tr", "TR"), (".nl", "NL"), (".ae", "AE"),
    (".br", "BR"), (".it", "IT"), (".es", "ES"),
]

_EMOJI_FLAG_RE = re.compile(r"[\U0001F1E6-\U0001F1FF]{2}")


def _emoji_to_code(emoji: str) -> str:
    """🇯🇵 → JP（emoji 国旗转 ISO 区域码）"""
    try:
        return "".join(chr(ord(ch) - 0x1F1E6 + ord("A")) for ch in emoji)
    except Exception:
        return "ZZ"


def node_flags() -> dict:
    """解析 config.yaml 的节点，返回 {节点名: 区域码} 映射（JP/SG/US...，未知名 ZZ）"""
    import yaml as _yaml
    cfg_path = DATA_DIR / "config.yaml"
    flags = {}
    if not cfg_path.exists():
        return {"flags": flags}
    try:
        cfg = _yaml.safe_load(cfg_path.read_text(encoding="utf-8"))
    except Exception:
        return {"flags": flags}
    for p in cfg.get("proxies") or []:
        name = p.get("name", "")
        if not name:
            continue
        m = _EMOJI_FLAG_RE.search(name)
        if m:
            flags[name] = _emoji_to_code(m.group(0))
            continue
        code = next((c for kw, c in FLAG_MAP.items() if kw in name), None)
        if not code:
            server = str(p.get("server", "")).lower()
            code = next((c for suf, c in _SERVER_FLAG_SUFFIX if server.endswith(suf)), None)
        flags[name] = code or "ZZ"
    return {"flags": flags}


PROBE_TARGETS = {
    "download": ("https://proof.ovh.net/files/10Mb.dat", "download"),
    "upload": ("http://httpbin.org/post", "upload"),
    "latency": ("http://www.gstatic.com/generate_204", "latency"),
    "opencode": ("https://opencode.ai/zen/go/v1/models", "latency"),
    "openai": ("https://api.openai.com/v1/models", "latency"),
    "anthropic": ("https://api.anthropic.com/v1/models", "latency"),
    "google": ("https://www.google.com/generate_204", "latency"),
    "github": ("https://github.com", "latency"),
    "youtube": ("https://www.youtube.com/generate_204", "latency"),
    "x": ("https://x.com", "latency"),
}


def _speedtest_runner(do_download: bool, do_upload: bool) -> dict:
    """Speedtest 官方节点测速（经代理，get_best_server 按代理出口 IP 自动选服务器）"""
    try:
        import speedtest
    except ImportError:
        return {"error": "speedtest-cli 未安装"}
    old = {k: os.environ.get(k) for k in ("HTTPS_PROXY", "HTTP_PROXY")}
    os.environ["HTTPS_PROXY"] = f"http://127.0.0.1:{MIXED_PORT}"
    os.environ["HTTP_PROXY"] = f"http://127.0.0.1:{MIXED_PORT}"
    try:
        s = speedtest.Speedtest()
        s.get_best_server()
        server = s.best
        if do_download:
            s.download()
        if do_upload:
            s.upload()
        r = s.results.dict()
        return {"download_mbps": round(r["download"] / 1e6, 2) if do_download else None,
                "upload_mbps": round(r["upload"] / 1e6, 2) if do_upload else None,
                "ping_ms": round(r["ping"]),
                "server": f"{server['host']} ({server.get('country', '')})"}
    except Exception as e:
        return {"error": str(e)[:100]}
    finally:
        for k, v in old.items():
            if v:
                os.environ[k] = v
            else:
                os.environ.pop(k, None)


def _curl_speed(url: str, upload_bytes: bytes | None = None,
                timeout: int = 30) -> dict:
    """用系统 curl 通过代理测速（Cloudflare WAF 拦 urllib 的 TLS 指纹，curl 稳定）。
    返回 {speed_mbps, status, latency_ms} 或 {error}"""
    import subprocess as _sp
    out_dev = "NUL" if os.name == "nt" else "/dev/null"
    fmt = "%{http_code} %{speed_download} %{speed_upload} %{time_starttransfer}"
    cmd = ["curl", "-s", "-o", out_dev, "-w", fmt, "--max-time", str(timeout),
           "-x", f"http://127.0.0.1:{MIXED_PORT}",
           "-H", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0"]
    if upload_bytes is not None:
        cmd += ["-X", "POST", "--data-binary", "@-", url]
    else:
        cmd += [url]
    t0 = _time.monotonic()
    try:
        r = _sp.run(cmd, capture_output=True, input=upload_bytes, timeout=timeout + 5)
        out = r.stdout.decode(errors="ignore").strip()
        parts = out.split()
        if len(parts) >= 4:
            status = int(parts[0])
            speed_bps = float(parts[1]) if upload_bytes is None else float(parts[2])
            ms = round(float(parts[3]) * 1000)
            return {"speed_mbps": round(speed_bps * 8 / 1e6, 2), "status": status,
                    "latency_ms": ms}
        return {"error": f"curl 输出异常: {out[:80]}"}
    except Exception as e:
        return {"error": f"curl 失败: {str(e)[:80]}"}


def probe_target(target: str) -> dict:
    """单项目标探测（独立测速）。download/upload 用 Cloudflare 测速源（curl，绕过 WAF）。"""
    if target not in PROBE_TARGETS:
        return {"ok": False, "error": "未知目标"}
    if not status()["running"]:
        return {"ok": False, "error": "代理内核未运行"}
    if target == "download":
        # Cloudflare 10MB 测速（100MB 会被 403 限流；10MB 实测稳定）
        r = _curl_speed("https://speed.cloudflare.com/__down?bytes=10000000")
        if "error" in r:
            return {"ok": False, "target": target, "error": r["error"]}
        return {"ok": True, "target": target, "speed_mbps": r.get("speed_mbps"),
                "latency_ms": r.get("latency_ms"), "server": "Cloudflare 测速源"}
    if target == "upload":
        r = _curl_speed("https://speed.cloudflare.com/__up", upload_bytes=os.urandom(5 * 1024 * 1024))
        if "error" in r:
            return {"ok": False, "target": target, "error": r["error"]}
        return {"ok": True, "target": target, "speed_mbps": r.get("speed_mbps"),
                "latency_ms": r.get("latency_ms"), "server": "Cloudflare 测速源"}
    url, kind = PROBE_TARGETS[target]
    r = _probe(url, True, timeout=12)
    return {"ok": True, "target": target, "status": r.get("status"),
            "latency_ms": r.get("latency_ms"), "error": r.get("error")}


def recommend_nodes(limit: int = 40) -> dict:
    """遍历节点实测 AI API + 被墙站连通性，评分推荐最优节点。
    解决"延迟测速通过但页面打不开（IP 被目标屏蔽）"的问题——直接实测连通性。"""
    if not status()["running"]:
        return {"ok": False, "error": "代理内核未运行"}
    import yaml as _yaml
    try:
        cfg = _yaml.safe_load((DATA_DIR / "config.yaml").read_text(encoding="utf-8"))
    except Exception as e:
        return {"ok": False, "error": f"读取配置失败: {e}"}
    proxies = cfg.get("proxies") or []
    nodes = [p["name"] for p in proxies
             if p.get("name") and not INFO_NAME_PATTERNS.search(p.get("name", ""))]
    nodes = nodes[:limit]
    # 组名兼容（自带分组可能叫"🚀节点选择"，模板生成是"🚀 节点选择"）
    group_name = None
    old_now = None
    try:
        ps = api("/proxies")
        for cand in ("🚀 节点选择", "🚀节点选择"):
            g = ps.get("proxies", {}).get(cand)
            if g and g.get("type") == "Selector":
                group_name = cand
                old_now = g.get("now")
                break
    except Exception:
        pass
    if not group_name:
        return {"ok": False, "error": "找不到节点选择组"}
    results = []
    gpath = "/proxies/" + _up.quote(group_name)
    for i, name in enumerate(nodes):
        try:
            api(gpath, method="PUT", body={"name": name})
            _time.sleep(0.6)
            ai = _probe("https://opencode.ai/zen/go/v1/models", True, timeout=10)
            g = _probe("https://www.google.com/generate_204", True, timeout=8)
            score = 0
            if ai.get("status") == 200:
                score += 50
            if g.get("status") == 204:
                score += 20
            ai_ms = ai.get("latency_ms")
            if ai_ms is not None:
                score += 30 if ai_ms < 500 else (20 if ai_ms < 1000 else (10 if ai_ms < 2000 else 0))
            results.append({"name": name, "ai_status": ai.get("status"),
                            "ai_ms": ai.get("latency_ms"),
                            "google_status": g.get("status"),
                            "google_ms": g.get("latency_ms"), "score": score})
        except Exception as e:
            results.append({"name": name, "error": str(e)[:60], "score": 0})
    # 恢复原节点
    if old_now:
        try:
            api(gpath, method="PUT", body={"name": old_now})
        except Exception:
            pass
    results.sort(key=lambda r: -r["score"])
    return {"ok": True, "count": len(results),
            "recommended": results[0]["name"] if results and results[0].get("score", 0) > 0 else None,
            "group": group_name, "results": results}


"""---------------------- 旧 CLI 入口保留 ----------------------"""


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "status":
        print(json.dumps(status(), ensure_ascii=False))
    elif cmd == "refresh":
        r = refresh_subscription()
        print(json.dumps(r, ensure_ascii=False))
    elif cmd == "start":
        print(json.dumps(start(), ensure_ascii=False))
    elif cmd == "stop":
        print(json.dumps(stop(), ensure_ascii=False))
    elif cmd == "proxies":
        print(json.dumps(api("/proxies"), ensure_ascii=False)[:3000])
