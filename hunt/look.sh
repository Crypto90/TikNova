for p in $(pgrep -f "chrom.*--(type|headless)|headless_shell"); do
  echo "### $p $(tr '\0' ' ' < /proc/$p/cmdline | grep -oE -- '--(type|utility-sub-type|renderer-client-id|enable-unsafe-swiftshader)[^ ]*' | tr '\n' ' ') cpu $(ps -o %cpu=,rss=,stat= -p $p) fds $(ls /proc/$p/fd | wc -l)"
  for t in /proc/$p/task/*; do echo "$(cat $t/comm) $(awk '{print $3, $14+$15}' <<< "$(sed 's/([^)]*)/(x)/' $t/stat)") $(sudo cat $t/wchan) $(sudo cat $t/syscall 2>/dev/null | cut -d' ' -f1)"; done | sort | uniq -c | sort -rn | head -45
done
ss -tanp 2>/dev/null | awk '{print $1, $2, $3, $4, $5, substr($6,1,60)}' | sort | uniq -c | sort -rn | head -70
sudo apt-get install -y gdb > /dev/null 2>&1
B=$(pgrep -of "headless_shell|chrome.*--headless"); for p in $B $(pgrep -f "utility-sub-type=network") $(pgrep -f "utility-sub-type=audio") $(pgrep -f "type=gpu"); do echo "=== stacks $p"; sudo timeout 60 gdb -p $p -batch -ex "set pagination off" -ex "thread apply all bt 14" 2>/dev/null | grep -E "^(Thread|#)" | cut -c1-170 | head -400; done
