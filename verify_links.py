"""
Optional local link checker for OSINT India Directory.

Run:
    python3 verify_links.py

This checks every URL in tools.json concurrently using standard Python libraries,
keeps reachable sites (including WAF/auth-protected sites returning 401/403/405/429/999),
removes unreachable / dead links, and updates tools.json + data.js automatically.
"""

import concurrent.futures
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
JSON_PATH = os.path.join(BASE_DIR, "tools.json")
JS_PATH = os.path.join(BASE_DIR, "data.js")
REPORT_PATH = os.path.join(BASE_DIR, "removed_links.json")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}

CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def probe(url, method="HEAD", timeout=8):
    req = urllib.request.Request(url, headers=HEADERS, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=CTX) as resp:
            return resp.getcode(), ""
    except urllib.error.HTTPError as e:
        return e.code, f"HTTP {e.code}"
    except Exception as e:
        return 0, f"{type(e).__name__}: {str(e)[:120]}"


def target_for(url):
    p = urllib.parse.urlparse(url)
    if any(tok in url for tok in ("<", ">", "%3C", "%3E", "PHOTO-ID-HERE", "USERNAME")):
        return f"{p.scheme}://{p.netloc}/"
    return url


def check_tool(tool):
    target = target_for(tool["url"])
    code, err = probe(target, method="HEAD", timeout=7)
    if code in (0, 400, 403, 404, 405, 406, 429, 500, 501, 502, 503):
        code2, err2 = probe(target, method="GET", timeout=8)
        if code2 > 0 or code == 0:
            code, err = code2, err2

    # Alive if 2xx/3xx or active WAF/login/rate-limit response
    alive = (200 <= code < 400) or code in (401, 403, 405, 406, 429, 999)
    return tool, alive, code, err


def main():
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    tools = data["tools"]
    total = len(tools)
    print(f"Checking {total} websites...")

    kept = []
    removed = []
    done = 0
    t0 = time.time()

    with concurrent.futures.ThreadPoolExecutor(max_workers=24) as ex:
        futs = [ex.submit(check_tool, t) for t in tools]
        for fut in concurrent.futures.as_completed(futs):
            tool, alive, code, err = fut.result()
            done += 1
            if alive:
                kept.append(tool)
            else:
                removed.append({"name": tool["name"], "url": tool["url"], "code": code, "reason": err})
            if done % 100 == 0 or done == total:
                print(f"  {done}/{total} checked ({int(time.time() - t0)}s) · alive: {len(kept)} · removed: {len(removed)}")

    # Preserve original ordering & refresh category counts
    kept_ids = {t["id"] for t in kept}
    ordered_kept = [t for t in tools if t["id"] in kept_ids]

    counts = {}
    in_counts = {}
    for t in ordered_kept:
        counts[t["category"]] = counts.get(t["category"], 0) + 1
        if t["scope"] in ("india-direct", "india-popular"):
            in_counts[t["category"]] = in_counts.get(t["category"], 0) + 1

    new_cats = []
    for c in data["categories"]:
        cnt = counts.get(c["name"], 0)
        if cnt > 0:
            c["count"] = cnt
            c["indiaCount"] = in_counts.get(c["name"], 0)
            new_cats.append(c)

    data["tools"] = ordered_kept
    data["categories"] = new_cats
    data["meta"]["keptTotal"] = len(ordered_kept)
    data["meta"]["categoryCount"] = len(new_cats)
    data["meta"]["liveChecked"] = True
    data["meta"]["checkedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    data["meta"]["removedDeadCount"] = len(removed)

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    with open(JS_PATH, "w", encoding="utf-8") as f:
        f.write("window.OSINT_DATA = ")
        json.dump(data, f, ensure_ascii=False)
        f.write(";\n")

    with open(REPORT_PATH, "w", encoding="utf-8") as f:
        json.dump(removed, f, indent=2, ensure_ascii=False)

    print(f"\nDone! Kept {len(ordered_kept)} working sites, removed {len(removed)} unreachable sites.")
    print(f"Updated tools.json and data.js. Removed list saved to removed_links.json.")


if __name__ == "__main__":
    main()

