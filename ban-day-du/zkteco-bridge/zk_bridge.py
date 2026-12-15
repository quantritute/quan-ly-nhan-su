import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

try:
    from zk import ZK
except ImportError:
    print("Thieu thu vien 'pyzk'. Hay cai dat bang lenh: pip install pyzk")
    sys.exit(1)

VN_TZ = timezone(timedelta(hours=7))


def app_dir() -> str:
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def log(msg: str, log_path: str) -> None:
    ts = datetime.now(VN_TZ).strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line, flush=True)
    try:
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_json(path: str, default):
    if not os.path.exists(path):
        return default
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: str, data) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def ensure_config(cfg_path: str) -> dict:
    if not os.path.exists(cfg_path):
        sample = {
            "hrm_url": "https://ten-mien-hrm-cua-ban.workers.dev",
            "sync_key": "QTT-NHAP-MA-KET-NOI-O-DAY",
            "interval_seconds": 300,
            "initial_days_back": 7,
            "machines": [
                {
                    "name": "ZKTeco Van phong",
                    "ip": "192.168.1.201",
                    "port": 4370,
                    "password": 0,
                    "timeout": 15,
                    "force_udp": False,
                }
            ],
        }
        save_json(cfg_path, sample)
        raise RuntimeError(
            f"Da tao file cau hinh mau tai: {cfg_path}\n"
            "Vui long mo file nay, dien 'hrm_url', 'sync_key' va IP may ZKTeco roi chay lai."
        )
    return load_json(cfg_path, {})


def post_punches(hrm_url: str, sync_key: str, machine_name: str, items: list) -> dict:
    url = hrm_url.rstrip("/") + "/api/sync/cham-may"
    payload = json.dumps({"may": machine_name, "list": items}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {sync_key}",
            "User-Agent": "AlphaBooks-ZKTeco-Bridge/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"HTTP {e.code}: {body}") from e


def pull_machine(m: dict, since_ms: int, log_path: str) -> tuple[list, int]:
    name = m.get("name", m.get("ip", "ZKTeco"))
    ip = m["ip"]
    port = int(m.get("port", 4370))
    password = int(m.get("password", 0))
    timeout = int(m.get("timeout", 15))
    force_udp = bool(m.get("force_udp", False))

    zk = ZK(ip, port=port, timeout=timeout, password=password, force_udp=force_udp, ommit_ping=False)
    conn = None
    try:
        log(f"Dang ket noi {name} ({ip}:{port})...", log_path)
        conn = zk.connect()
        conn.disable_device()
        atts = conn.get_attendance() or []
        conn.enable_device()
    finally:
        if conn is not None:
            try:
                conn.disconnect()
            except Exception:
                pass

    items = []
    max_t = since_ms
    for a in atts:
        dt = a.timestamp
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=VN_TZ)
        t_ms = int(dt.timestamp() * 1000)
        if t_ms < since_ms:
            continue
        if t_ms > max_t:
            max_t = t_ms
        # ZKTeco punch: 0/4 = Check-in, 1/5 = Check-out; cac gia tri khac de 'auto'
        punch = getattr(a, "punch", None)
        loai = "vao" if punch in (0, 4) else ("ra" if punch in (1, 5) else "auto")
        # Tuy nhien nhieu may khuon mat khong bam phim Vao/Ra (luon tra punch=0) -> de 'auto' neu muon server tu chia Vao/Ra theo luot trong ngay
        if m.get("auto_in_out", True):
            loai = "auto"
        items.append({"mcc": str(a.user_id).strip(), "t": t_ms, "loai": loai, "may": name})
    return items, max_t


def sync_once(cfg: dict, state_path: str, log_path: str) -> None:
    hrm_url = str(cfg.get("hrm_url", "")).strip()
    sync_key = str(cfg.get("sync_key", "")).strip()
    if not hrm_url or not sync_key or "NHAP-MA-KET-NOI" in sync_key:
        raise RuntimeError("Chua cau hinh 'hrm_url' hoac 'sync_key' trong config.json.")

    state = load_json(state_path, {})
    days_back = int(cfg.get("initial_days_back", 7))
    default_since = int((datetime.now(VN_TZ) - timedelta(days=days_back)).timestamp() * 1000)

    for m in cfg.get("machines", []):
        m_key = f"{m.get('ip')}:{m.get('port', 4370)}"
        # Lui lai 2 gio so voi moc cuoi de tranh sot luot cham sat gio, server se tu loc trung
        last_t = int(state.get(m_key, 0))
        since_ms = max(0, last_t - 7200 * 1000) if last_t else default_since
        try:
            items, max_t = pull_machine(m, since_ms, log_path)
            if not items:
                log(f"{m.get('name', m_key)}: Khong co luot cham moi.", log_path)
                continue
            log(f"{m.get('name', m_key)}: Tai duoc {len(items)} luot cham, dang day len HRM...", log_path)
            total_add, total_dup, unk = 0, 0, set()
            for i in range(0, len(items), 500):
                res = post_punches(hrm_url, sync_key, m.get("name", m_key), items[i : i + 500])
                if not res.get("ok"):
                    raise RuntimeError(res.get("loi", "Loi khong xac dinh tu server"))
                total_add += int(res.get("them", 0))
                total_dup += int(res.get("trung", 0))
                for u in res.get("khong_khop", []):
                    unk.add(u)
            if max_t > last_t:
                state[m_key] = max_t
                save_json(state_path, state)
            msg = f"{m.get('name', m_key)}: Xong! Them moi {total_add}, bo qua trung {total_dup}."
            if unk:
                msg += f" Chua khop Ma cham cong: {', '.join(sorted(unk))}"
            log(msg, log_path)
        except Exception as e:
            log(f"LOI ({m.get('name', m_key)}): {e}", log_path)


def main() -> int:
    parser = argparse.ArgumentParser(description="Alpha Books ZKTeco LAN Bridge")
    parser.add_argument("--loop", action="store_true", help="Chay lien tuc theo chu ky")
    parser.add_argument("--once", action="store_true", help="Dong bo 1 lan roi thoat (mac dinh)")
    args = parser.parse_args()

    base = app_dir()
    cfg_path = os.path.join(base, "config.json")
    state_path = os.path.join(base, "last_sync.json")
    log_path = os.path.join(base, "zk_bridge.log")

    try:
        cfg = ensure_config(cfg_path)
    except Exception as e:
        log(str(e), log_path)
        if not args.loop and sys.stdin and sys.stdin.isatty():
            input("Nhan Enter de dong...")
        return 1

    if args.loop:
        interval = max(30, int(cfg.get("interval_seconds", 300)))
        log(f"Bat dau che do tu dong (chu ky {interval} giay)...", log_path)
        while True:
            try:
                sync_once(cfg, state_path, log_path)
            except Exception as e:
                log(f"LOI: {e}", log_path)
            time.sleep(interval)
    else:
        try:
            sync_once(cfg, state_path, log_path)
        except Exception as e:
            log(f"LOI: {e}", log_path)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
