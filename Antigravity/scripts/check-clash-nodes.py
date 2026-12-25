#!/usr/bin/env python3
"""
Clash Verge / Mihomo 多维节点体检工具（专为 AI & Antigravity Remote Control 设计）

非破坏性运行：在临时目录拉起独立 Mihomo 进程（不影响正在运行的 Clash Verge 代理与选点），
批量检测指定订阅的全部节点：
  1. HTTP 204 延迟与存活率（gstatic/generate_204）
  2. Cloudflare 出口 IP 与地区
  3. Google GeoIP（检测是否被误判 CN/HK 导致 403）与 Gemini / OpenAI / Claude / CloudCode 连通
  4. Antigravity Remote Control 信令（jetski-webchannel.googleapis.com）3 连测稳定性
  5. WebRTC STUN/TURN（turn.goog:3478 & stun.l.google.com:19302）UDP 丢包率、稳态延迟与 Full-Cone NAT

最后自动汇总推荐节点，并生成可直接粘贴到 Clash Verge Script.js / Loon 的黑名单排除建议。

用法示例：
  check-clash-nodes                           # 自动体检 Clash Verge 当前激活的订阅
  check-clash-nodes --list                    # 列出本机 Clash Verge 的所有远程订阅
  check-clash-nodes --profile CloudFisher     # 按名称或 YAML 路径体检指定订阅
  check-clash-nodes --filter "日本|新加坡|美国"  # 只体检匹配正则的节点
"""

import argparse
import concurrent.futures
import glob
import json
import os
import random
import re
import shutil
import signal
import socket
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import yaml

INFO_RE = re.compile(
    r"剩[余餘]流量|流量剩[余餘]|流量重置|下次重置|重置时[间間]|到期时[间間]|套餐到期|有效期至|"
    r"官[网網]地址|订阅地址|建议.*更新.*订阅|更新订阅|更新软件|升级客户端|无法使用|"
    r"Traffic Left|Expire Date|Reset Date",
    re.I,
)
BLOCKED_GL = {"CN", "HK", "MO", "RU", "BY", "CU", "IR", "KP", "SY"}


def detect_clash_verge_dir():
    candidates = glob.glob("/mnt/c/Users/*/AppData/Roaming/io.github.clash-verge-rev.clash-verge-rev")
    for c in candidates:
        if os.path.isfile(os.path.join(c, "profiles.yaml")):
            return c
    return None


def detect_mihomo_bin():
    for p in (
        "/mnt/c/Program Files/Clash Verge/verge-mihomo.exe",
        "/mnt/c/Program Files/Clash Verge/verge-mihomo-alpha.exe",
        shutil.which("mihomo") or "",
    ):
        if p and os.path.isfile(p):
            return p
    return None


def is_windows_exe(path):
    return path.lower().endswith(".exe")


def to_win_path(wsl_path):
    r = subprocess.run(["wslpath", "-w", wsl_path], capture_output=True, text=True, check=True)
    return r.stdout.strip()


def load_profiles(verge_dir):
    with open(os.path.join(verge_dir, "profiles.yaml"), encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    cur = data.get("current")
    items = [i for i in (data.get("items") or []) if i.get("type") == "remote" and i.get("file")]
    return cur, items


def resolve_profile(verge_dir, profile_arg):
    if profile_arg and os.path.isfile(profile_arg):
        return os.path.basename(profile_arg), profile_arg
    if not verge_dir:
        sys.exit("未找到 Clash Verge 配置目录，请通过 --profile 指定 Clash 订阅 YAML 路径。")
    cur, items = load_profiles(verge_dir)
    if not profile_arg:
        item = next((i for i in items if i.get("uid") == cur), None)
        if not item:
            sys.exit("未找到当前激活的远程订阅，请用 --list 查看并用 --profile 指定。")
    else:
        item = next(
            (i for i in items if profile_arg.lower() in str(i.get("name", "")).lower() or i.get("uid") == profile_arg),
            None,
        )
        if not item:
            sys.exit(f"未匹配到订阅 {profile_arg!r}，请用 --list 查看可用订阅。")
    return item.get("name") or item.get("uid"), os.path.join(verge_dir, "profiles", item["file"])


def find_free_ports(count):
    """使用 connect_ex 探测避免在 WSL2 mirrored 模式下用 Linux bind() 抢占随后要给 Windows .exe 绑定的端口。"""
    base = random.randint(24000, 44000 - count - 10)
    ports = []
    p = base
    while len(ports) < count and p < 49000:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.05)
        try:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                ports.append(p)
        finally:
            s.close()
        p += 1
    if len(ports) < count:
        raise RuntimeError("可用本地端口不足")
    return ports


def socks5_udp_stun(proxy_host, proxy_port, dst_ip, dst_port, n=5, timeout=2.0):
    ok = 0
    dts = []
    tcp = None
    try:
        tcp = socket.create_connection((proxy_host, proxy_port), timeout=2.5)
        tcp.sendall(b"\x05\x01\x00")
        if tcp.recv(2) != b"\x05\x00":
            return 0, [], None, False
        tcp.sendall(b"\x05\x03\x00\x01\x00\x00\x00\x00\x00\x00")
        rep = tcp.recv(10)
        if len(rep) < 10 or rep[1] != 0 or rep[3] != 1:
            return 0, [], None, False
        rhost = socket.inet_ntoa(rep[4:8])
        rport = struct.unpack("!H", rep[8:10])[0]
        if rhost == "0.0.0.0":
            rhost = proxy_host

        udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        udp.settimeout(timeout)

        def probe(ip, port):
            tid = os.urandom(12)
            stun = struct.pack("!HHI12s", 0x0001, 0, 0x2112A442, tid)
            hdr = b"\x00\x00\x00\x01" + socket.inet_aton(ip) + struct.pack("!H", port)
            t0 = time.monotonic()
            udp.sendto(hdr + stun, (rhost, rport))
            data, _ = udp.recvfrom(2048)
            dt = (time.monotonic() - t0) * 1000
            if len(data) < 30 or data[3] != 1:
                return dt, None
            payload = data[10:]
            off = 20
            mapped = None
            while off + 4 <= len(payload):
                at, al = struct.unpack("!HH", payload[off : off + 4])
                val = payload[off + 4 : off + 4 + al]
                if at == 0x0020 and al >= 8:
                    mp = struct.unpack("!H", val[2:4])[0] ^ 0x2112
                    mip = socket.inet_ntoa(struct.pack("!I", struct.unpack("!I", val[4:8])[0] ^ 0x2112A442))
                    mapped = f"{mip}:{mp}"
                off += 4 + ((al + 3) & ~3)
            return dt, mapped

        m1 = None
        for _ in range(n):
            try:
                dt, m = probe(dst_ip, dst_port)
                dts.append(dt)
                ok += 1
                if m:
                    m1 = m
            except Exception:
                pass

        full_cone = False
        if m1:
            try:
                _, m2 = probe("74.125.250.129", 19302)
                full_cone = m2 == m1
            except Exception:
                pass
        udp.close()
        return ok, dts, m1, full_cone
    except Exception:
        return 0, [], None, False
    finally:
        if tcp:
            try:
                tcp.close()
            except Exception:
                pass


def curl_text(port, url, timeout=5, extra=()):
    r = subprocess.run(
        ["curl", "-sS", "-m", str(timeout), "-x", f"http://127.0.0.1:{port}", *extra, url],
        capture_output=True,
    )
    return r.returncode, r.stdout.decode("utf-8", errors="replace")


def detect_win_temp_dir(verge_dir=None):
    if verge_dir:
        m = re.match(r"^(/mnt/[a-z]/Users/[^/]+)/", verge_dir, re.I)
        if m:
            cand = os.path.join(m.group(1), "AppData/Local/Temp")
            if os.path.isdir(cand) and os.access(cand, os.W_OK):
                return cand
    for d in sorted(glob.glob("/mnt/c/Users/*/AppData/Local/Temp")):
        if os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(d)))).lower() in ("default", "public"):
            continue
        if os.access(d, os.W_OK):
            return d
    return "/tmp"


def run_benchmark(proxies, mihomo_bin, timeout_ms=3500, workers=16, verge_dir=None):
    base_tmp = detect_win_temp_dir(verge_dir) if is_windows_exe(mihomo_bin) else "/tmp"

    run_tag = f"mihomo_check_{os.getpid()}"
    tmp_dir = os.path.join(base_tmp, run_tag)
    os.makedirs(tmp_dir, exist_ok=True)
    proc = None
    win_exe = is_windows_exe(mihomo_bin)

    def cleanup(*_):
        nonlocal proc
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except Exception:
                proc.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)

    prev_sigint = signal.signal(signal.SIGINT, lambda *a: (cleanup(), sys.exit(130)))
    prev_sigterm = signal.signal(signal.SIGTERM, lambda *a: (cleanup(), sys.exit(143)))

    try:
        ports = find_free_ports(len(proxies) + 1)
        api_port = ports[0]
        node_ports = ports[1:]

        listeners = [
            {
                "name": f"in-{i}",
                "type": "mixed",
                "port": node_ports[i],
                "listen": "127.0.0.1",
                "udp": True,
                "proxy": p["name"],
            }
            for i, p in enumerate(proxies)
        ]
        cfg = {
            "allow-lan": False,
            "mode": "rule",
            "log-level": "error",
            "ipv6": False,
            "external-controller": f"127.0.0.1:{api_port}",
            "listeners": listeners,
            "proxies": proxies,
            "rules": ["MATCH,DIRECT"],
        }
        cfg_path = os.path.join(tmp_dir, "config.yaml")
        with open(cfg_path, "w", encoding="utf-8") as f:
            yaml.safe_dump(cfg, f, allow_unicode=True, sort_keys=False)

        arg_dir = to_win_path(tmp_dir) if is_windows_exe(mihomo_bin) else tmp_dir
        arg_cfg = to_win_path(cfg_path) if is_windows_exe(mihomo_bin) else cfg_path
        log_path = os.path.join(tmp_dir, "mihomo.log")
        log_f = open(log_path, "w", encoding="utf-8")
        proc = subprocess.Popen(
            [mihomo_bin, "-d", arg_dir, "-f", arg_cfg],
            stdin=subprocess.DEVNULL,
            stdout=log_f,
            stderr=subprocess.STDOUT,
        )

        # Wait for controller (bypass any HTTP_PROXY env var!)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        ready = False
        for _ in range(50):
            if proc.poll() is not None:
                break
            try:
                with opener.open(f"http://127.0.0.1:{api_port}/version", timeout=1) as r:
                    if r.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.15)
        log_f.close()
        if not ready:
            err_detail = open(log_path, encoding="utf-8", errors="replace").read().strip()
            raise RuntimeError(f"临时 Mihomo 进程启动失败 (rc={proc.poll()}): {err_detail[-400:]}")

        # Phase 1: HTTP 204 delay across all nodes
        def delay_one(p):
            q = urllib.parse.quote(p["name"], safe="")
            url = f"http://127.0.0.1:{api_port}/proxies/{q}/delay?timeout={timeout_ms}&url=https://www.gstatic.com/generate_204"
            try:
                with opener.open(url, timeout=timeout_ms / 1000 + 2) as r:
                    return p["name"], json.loads(r.read().decode()).get("delay", -1)
            except Exception:
                return p["name"], -1

        delays = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(24, len(proxies) or 1)) as ex:
            for name, d in ex.map(delay_one, proxies):
                delays[name] = d

        alive_items = [(i, p) for i, p in enumerate(proxies) if delays[p["name"]] > 0]
        dead_names = [p["name"] for p in proxies if delays[p["name"]] <= 0]
        print(f"阶段 1 存活筛查：{len(alive_items)}/{len(proxies)} 存活，{len(dead_names)} 离线/超时")

        # Phase 2: Deep check on alive nodes in parallel
        def deep_one(idx, p):
            port = node_ports[idx]
            name = p["name"]
            # 1. Cloudflare trace
            rc, txt = curl_text(port, "https://www.cloudflare.com/cdn-cgi/trace", timeout=5)
            cf_ip, cf_loc = "-", "-"
            if rc == 0:
                for line in txt.splitlines():
                    if line.startswith("ip="):
                        cf_ip = line.split("=", 1)[1]
                    elif line.startswith("loc="):
                        cf_loc = line.split("=", 1)[1]

            # 2. Google GeoIP via YouTube GL
            rc_yt, yt = curl_text(port, "https://www.youtube.com/premium", timeout=6, extra=("-L", "-A", "Mozilla/5.0"))
            g_gl = "?"
            if rc_yt == 0:
                m = re.search(r'"INNERTUBE_CONTEXT_GL":"([A-Z]{2})"', yt) or re.search(r'"GL":"([A-Z]{2})"', yt)
                if m:
                    g_gl = m.group(1)
                elif "not available in your country" in yt:
                    g_gl = "NOYT"
            else:
                g_gl = f"E{rc_yt}"

            # 3. Jetski 3x stability
            j_ok, j_dts = 0, []
            for _ in range(3):
                rc_j, out_j = curl_text(
                    port,
                    "https://jetski-webchannel.googleapis.com/",
                    timeout=4,
                    extra=("-o", "/dev/null", "-w", "%{http_code} %{time_total}"),
                )
                if rc_j == 0 and out_j.startswith("404"):
                    j_ok += 1
                    j_dts.append(float(out_j.split()[1]) * 1000)
            j_dts.sort()
            j_med = j_dts[len(j_dts) // 2] if j_dts else None

            # 4. OpenAI / Claude / CloudCode quick status
            def hc(u):
                rc_h, out_h = curl_text(port, u, timeout=6, extra=("-o", "/dev/null", "-w", "%{http_code}"))
                return out_h.strip() if rc_h == 0 else f"E{rc_h}"

            oai = hc("https://api.openai.com/v1/models")
            cld = hc("https://api.anthropic.com/v1/messages")
            cc = hc("https://cloudcode-pa.googleapis.com/")

            # 5. UDP STUN 5x + Full-Cone
            u_ok, u_dts, _, fc = socks5_udp_stun("127.0.0.1", port, "74.125.247.131", 3478, n=5, timeout=2.0)
            steady = sorted(u_dts[1:]) if len(u_dts) >= 2 else sorted(u_dts)
            u_med = steady[len(steady) // 2] if steady else None

            # Evaluate quality tier
            reasons = []
            if g_gl in BLOCKED_GL or cf_loc in BLOCKED_GL:
                reasons.append(f"受限地区({g_gl}/{cf_loc})")
            if j_ok < 3:
                reasons.append(f"Jetski丢包({j_ok}/3)")
            if u_ok < 4:
                reasons.append(f"UDP丢包({u_ok}/5)")
            elif not fc:
                reasons.append("非Full-Cone")
            if oai != "401" or cld not in ("405", "401", "400") or cc not in ("404", "403", "200"):
                reasons.append(f"API异常(OAI={oai},CLD={cld},CC={cc})")
            if delays[name] > 1250:
                reasons.append(f"高延迟({delays[name]}ms)")

            score = (u_med if u_med is not None else 9999) + (j_med if j_med is not None else 9999) * 0.3
            if reasons:
                tier = "WARN"
            elif (u_med or 999) <= 260 and (j_med or 9999) <= 1100:
                tier = "GOOD"
            else:
                tier = "OK"

            return {
                "name": name,
                "type": p.get("type", "?"),
                "delay": delays[name],
                "cf_loc": cf_loc,
                "cf_ip": cf_ip,
                "g_gl": g_gl,
                "j_ok": j_ok,
                "j_med": j_med,
                "u_ok": u_ok,
                "u_med": u_med,
                "fc": fc,
                "oai": oai,
                "cld": cld,
                "tier": tier,
                "reasons": reasons,
                "score": score,
            }

        results = []
        if alive_items:
            with concurrent.futures.ThreadPoolExecutor(max_workers=min(workers, len(alive_items))) as ex:
                futs = [ex.submit(deep_one, i, p) for i, p in alive_items]
                for f in concurrent.futures.as_completed(futs):
                    results.append(f.result())

        tier_rank = {"GOOD": 0, "OK": 1, "WARN": 2}
        results.sort(key=lambda r: (tier_rank[r["tier"]], r["score"]))
        return results, dead_names
    finally:
        signal.signal(signal.SIGINT, prev_sigint)
        signal.signal(signal.SIGTERM, prev_sigterm)
        cleanup()


def main():
    ap = argparse.ArgumentParser(description="Clash Verge / Mihomo 多维节点体检（AI & Antigravity WebRTC）")
    ap.add_argument("--profile", "-p", help="订阅名称、UID 或本地 Clash YAML 文件路径（默认自动取当前激活订阅）")
    ap.add_argument("--list", "-l", action="store_true", help="列出本机 Clash Verge 的全部远程订阅")
    ap.add_argument("--filter", "-f", help="只体检名称匹配该正则的节点（例如 '日本|新加坡|美国|韩国'）")
    ap.add_argument("--timeout", type=int, default=3500, help="阶段 1 延迟测速超时（毫秒，默认 3500）")
    ap.add_argument("--mihomo", help="指定 mihomo / verge-mihomo.exe 路径（默认自动检测）")
    args = ap.parse_args()

    verge_dir = detect_clash_verge_dir()
    if args.list:
        if not verge_dir:
            sys.exit("未找到 Clash Verge 配置目录。")
        cur, items = load_profiles(verge_dir)
        for i in items:
            mark = "*" if i.get("uid") == cur else " "
            print(f" {mark} {i.get('name')}  (uid={i.get('uid')}, file={i.get('file')})")
        return

    mihomo_bin = args.mihomo or detect_mihomo_bin()
    if not mihomo_bin:
        sys.exit("未找到 verge-mihomo.exe 或 mihomo，请通过 --mihomo 指定路径。")

    prof_name, yaml_path = resolve_profile(verge_dir, args.profile)
    with open(yaml_path, encoding="utf-8") as f:
        src = yaml.safe_load(f) or {}

    proxies = [
        p for p in (src.get("proxies") or [])
        if isinstance(p, dict) and p.get("name") and not INFO_RE.search(p["name"])
    ]
    if args.filter:
        rx = re.compile(args.filter, re.I)
        proxies = [p for p in proxies if rx.search(p["name"])]
    if not proxies:
        sys.exit("没有符合条件的节点可测试。")

    print(f"订阅：{prof_name}（共 {len(proxies)} 个有效节点）")
    t0 = time.monotonic()
    results, dead = run_benchmark(proxies, mihomo_bin, timeout_ms=args.timeout, verge_dir=verge_dir)
    elapsed = time.monotonic() - t0

    print(f"\n{'评级':4s} | {'节点名称':22s} | {'协议':7s} | {'204':6s} | {'出口':19s} | {'G地区':4s} | {'Jetski':11s} | {'UDP STUN':13s} | 备注")
    print("-" * 124)
    for r in results:
        j_str = f"{r['j_ok']}/3 {r['j_med']:.0f}ms" if r["j_med"] is not None else f"{r['j_ok']}/3 -"
        fc_s = "FC" if r["fc"] else ("NAT" if r["u_ok"] else "X")
        u_str = f"{r['u_ok']}/5 {r['u_med']:.0f}ms {fc_s}" if r["u_med"] is not None else f"{r['u_ok']}/5 - {fc_s}"
        cf_str = f"{r['cf_loc']:2s} {r['cf_ip']:15s}"
        note = "、".join(r["reasons"]) if r["reasons"] else "全项通过"
        print(
            f"{r['tier']:4s} | {r['name']:22s} | {r['type']:7s} | {r['delay']:4d}ms | "
            f"{cf_str:19s} | {r['g_gl']:4s} | {j_str:11s} | {u_str:13s} | {note}"
        )

    good = [r["name"] for r in results if r["tier"] == "GOOD"]
    warn_non_hk = [
        r["name"] for r in results
        if r["tier"] == "WARN" and not re.search(r"香港|HK|HKG", r["name"], re.I)
    ]

    print(f"\n耗时 {elapsed:.1f}s | GOOD={len(good)} | WARN={sum(r['tier']=='WARN' for r in results)} | DEAD={len(dead)}")
    if good:
        print("推荐主力（前 6）：", ", ".join(good[:6]))
    if warn_non_hk:
        print("建议加入 QUALITY_EXCLUDE 黑名单（非香港但实测异常）：", "|".join(re.escape(n) for n in warn_non_hk))
    if dead:
        print(f"离线/超时（{len(dead)} 个）：", ", ".join(dead))


if __name__ == "__main__":
    main()
