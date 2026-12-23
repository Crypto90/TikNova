import re, sys
threads, now = [], None
for line in open(sys.argv[1], encoding="utf-8"):
    if re.match(r"(Current thread|Thread) 0x", line): now = []; threads.append(now)
    elif line.startswith("  File ") and now is not None: now.append(re.sub(r".*/", "", line.strip().replace(chr(34), "")))
for t in threads:
    if any("process_request_thread" in x for x in t): print("REQUEST", " < ".join(t[:10]))
print(len(threads), "threads")
