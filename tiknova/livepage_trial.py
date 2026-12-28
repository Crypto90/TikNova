"""How TikTok's own page (tiknova/livepage.py) does on this computer, tried without the app around it:

    TikNova --live-page-trial <an account that is live> --minutes 3        or --hours 9; --report <file> writes the lines into a file as well

It finds the LIVE as the app does, opens the page of it and only counts what comes: nothing becomes an event, nothing is stored, and the service
that signs connections is not asked. It says one line a minute, numbers alone: no name and no word of anybody is in them. After a drop it goes on as
the app would, so the breaks of a night can be counted. It ends with 0 if messages came to the end, with 1 if not, and with 2 if there is no LIVE."""
import asyncio
import time

from . import livepage, tiktok

MINUTE = 60
AGAIN = 2, 60                      # seconds until the next try: after a drop, and after a page that brought nothing
MOST = "hidden", "late"            # of these the largest of the minute counts, the script says them anew every half minute


async def room_of(name: str) -> int | None:
    """The number of the LIVE, None if there is none."""
    from TikTokLive import TikTokLiveClient
    from TikTokLive.client.errors import UserOfflineError
    client = TikTokLiveClient(unique_id=name)
    try:
        room = int(await client.web.fetch_room_id_from_html(name))
        return room if await client.web.fetch_is_live(room_id=room) else None
    except UserOfflineError:
        return None
    finally:
        await tiktok._close(client)


def cost(helper) -> str:
    """What the program and the processes of its engine take: memory now, and time of the processor since they began."""
    try:
        import psutil
    except ImportError:
        return "what it costs is not known here"
    count = memory = seconds = 0
    numbers = {helper.pid, *helper.processes} if helper else set()
    try:
        numbers |= {one.pid for one in psutil.Process(helper.pid).children(recursive=True)}
    except (AttributeError, psutil.Error, TypeError, ValueError):
        pass
    for number in numbers - {None}:
        try:
            one = psutil.Process(number)
            memory, times, count = memory + one.memory_info().rss, one.cpu_times(), count + 1
            seconds += times.user + times.system
        except psutil.Error:                          # it has just ended
            pass
    return f"{count} processes, {memory // 2 ** 20} MB, {seconds:.1f} s of the processor"


async def trial(name: str, seconds: float, say, origin: str = livepage.ORIGIN) -> int:
    began, breaks, minute = time.monotonic(), 0, 1
    room = await room_of(name)
    if not room:
        say("there is no LIVE of this account right now")
        return 2
    page, most = livepage.Page(name, asyncio.get_running_loop(), origin), dict.fromkeys(MOST, 0)

    def line() -> str:
        seen = page.about()
        seen.update(most)
        return ", ".join([f"{one} {value}" for one, value in seen.items() if one not in ("why", "engine")]) + ", " + cost(page.helper)

    async def look(until: float) -> None:
        """Read what the page brings, for so long or until it ends."""
        nonlocal minute
        line_ = page.line
        while time.monotonic() < until and not page.why:
            try:
                if (came := await asyncio.wait_for(line_.get(), 1)) is None:
                    break
                page.read(line_, came[1])
            except asyncio.TimeoutError:
                pass
            most.update({one: max(value, page.seen[one]) for one, value in most.items()})
            if time.monotonic() - began >= minute * MINUTE:
                say(f"minute {minute}: {line()}")
                minute += 1
                most.update(dict.fromkeys(MOST, 0))
        page.left(line_)
    try:
        while True:
            asked = time.monotonic()
            good = await page.begin(room)
            if good:
                say(f"the first message after {time.monotonic() - asked:.1f} s, {page.about()['engine']}")
                await look(began + seconds)
                if not page.why:
                    say(f"the end after {(time.monotonic() - began) / 60:.1f} minutes, breaks {breaks}: {line()}")
                    return 0
            breaks += 1
            say(f"{'a break' if good else 'no message'} after {(time.monotonic() - began) / 60:.1f} minutes: {page.why}")
            wait = AGAIN[0 if good else 1]
            if time.monotonic() + wait - began >= seconds:
                return 1
            await asyncio.sleep(wait)
            if not await room_of(name):
                say("the LIVE is over")
                return 0 if good else 1
    finally:
        page.close()


def main(name: str, seconds: float, report: str = "", origin: str = livepage.ORIGIN) -> int:
    file = open(report, "a", encoding="utf-8") if report else None  # noqa: SIM115 - closed below, and a line is in it as soon as it is said

    def say(line: str) -> None:
        line = time.strftime("%H:%M:%S ") + line
        print(line, flush=True)
        if file:
            file.write(line + "\n")
            file.flush()
    try:
        return asyncio.run(trial(tiktok.clean_username(name), seconds, say, origin))
    except Exception as error:  # noqa: BLE001 - whatever it is, it is the answer
        say(f"it cannot be tried: {error.__class__.__name__}")      # without the words of the error: an address with the name may be in them
        return 1
    finally:
        livepage.shut_down()
        if file:
            file.close()
