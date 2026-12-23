export TIKNOVA_UPDATE_FEED=http://127.0.0.1:9/none TIKNOVA_LANGUAGE=en NO_PROXY=127.0.0.1,localhost HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 http_proxy=http://127.0.0.1:9 https_proxy=http://127.0.0.1:9
hangs=0
for n in 1 2 3 4 5 6; do P=$((5600+n)); D=$(mktemp -d)
  python -c "import faulthandler, runpy, signal, sys; sys.argv = sys.argv[1:]; faulthandler.register(signal.SIGUSR1, all_threads=True); runpy.run_path(sys.argv[0], run_name='__main__')" app.py --no-window --port $P --data-dir $D > /dev/null 2> $D/threads.txt & A=$!
  for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:$P/api/app && break; sleep 0.25; done
  t=$SECONDS; TIKNOVA_APP_PID=$A timeout 220 node hunt/check.js http://127.0.0.1:$P dashboard > $D/log.txt 2>&1; c=$?
  echo "RESULT $VARIANT try $n exit $c after $((SECONDS-t)) s"
  if [ $c != 0 ]; then hangs=$((hangs+1)); cat $D/log.txt | cut -c1-1500; echo "--- request threads of the app"; python hunt/threads.py $D/threads.txt; fi
  kill -9 $A; pkill -9 -f headless_shell; pkill -9 -f "chrome.*--headless"; sleep 1
done
echo "TOTAL $VARIANT hangs $hangs of 6"
