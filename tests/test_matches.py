"""The match on the Live page, with the messages of the real library: the way TikTok sent them in the streams that were read for it
(see tiknova/matches.py), and what is missing in them now and then."""
import threading

import pytest

pytest.importorskip("TikTokLive")

from fake_tiktok import FakeTikTok, _packed, chat, gift, person, until  # noqa: E402
from TikTokLiveProto.v3.webcast import im  # noqa: E402
from TikTokLiveProto.v3.webcast.model import base, message  # noqa: E402
from TikTokLiveProto.v3.webcast.model import data as kinds  # noqa: E402
from TikTokLiveProto.v3.webcast.model.live import match as live  # noqa: E402
from TikTokLiveProto.v3.webcast.model.message import battle, linkcore  # noqa: E402
from TikTokLiveProto.v3.webcast.shared.message import CommonMessageData  # noqa: E402

from tiknova import integrations, matches, moderation, tiktok  # noqa: E402
from tiknova.core import app  # noqa: E402

BUILD, CLOCK = tiktok._build_client, matches.clock
MATCH, NOW = 7_400_000_000_000_000_123, 1_800_000_000.0      # longer than a float can count exactly
MELIS, MIA, JO, ANA = 7_100_000_000_000_000_001, 7_100_000_000_000_000_003, 7_100_000_000_000_000_005, 7_100_000_000_000_000_007
NAMES = {MELIS: ("melis", "Melis"), MIA: ("mia.live", "Mia"), JO: ("jo", "Jo"), ANA: ("ana", "Ana")}
_numbers = iter(range(1, 10_000))


@pytest.fixture()
def watch(monkeypatch):
    """A clock that is moved by hand."""
    class Watch:
        now = NOW

        def on(self, seconds):
            """Time goes on, with the look the app takes every second."""
            for _ in range(int(seconds)):
                self.now += 1
                with app.app_context():
                    matches.tick()
    here = Watch()
    monkeypatch.setattr(matches, "clock", lambda: here.now)
    return here


@pytest.fixture()
def bar():
    def shown():
        with app.app_context():
            return matches.state()
    return shown


# ── The messages ─────────────────────────────────────────────────────────────


def common(at=0.0):
    return CommonMessageData(msg_id=8_000_000_000_000_000_000 + next(_numbers), create_time=int(at * 1000))


def settings(start=NOW, length=300, extra=0, status="STARTED", kind="UNKNOWN"):
    return battle.BattleSetting(battle_id=MATCH, start_time_ms=int(start * 1000), duration=length, extra_duration_second=extra, status=kinds.BattleSettingsBattleStatus["BATTLE_" + status],
                                battle_type=next(one for one in kinds.BattleType if one.name.startswith(kind)))


def hosts(*numbers):
    return [battle.BattleUserInfoWrapper(key=number, value=live.BattleUserInfo(user=live.BattleBaseUserInfo(
        user_id=number, display_id=NAMES[number][0], nick_name=NAMES[number][1], avatar_thumb=base.ImageModel(url_list=[f"https://p16.example/{NAMES[number][0]}.webp"])))) for number in numbers]


def army(points, *helpers):
    """``helpers``: (number, name, points) in any order."""
    return battle.BattleUserArmies(hostscore=points, user_armies=[battle.BattleUserArmy(user_id=number, nickname=name, score=score) for number, name, score in helpers])


def opened(*numbers, teams=None, at=NOW, number=MATCH, **how):
    return message.WebcastLinkMicBattle(common=common(at), battle_id=number, action=im.LinkMicBattleBattleAction.OPEN, battle_settings=settings(**how), anchors_info=hosts(*(numbers or (MELIS, MIA))),
                                        team_member=[message.TeamUsersInfo(team_id=team, user_id=list(members)) for team, members in (teams or {}).items()])


def points(armies, at=NOW, why="SCORE_UPDATE", teams=(), number=MATCH, about=None):
    return message.WebcastLinkMicArmies(common=common(at), battle_id=number, armies=armies, trigger_reason=im.LinkMicArmiesTriggerReason[why], team_armies=list(teams), battle_settings=about)


def team(number, members, total, *helpers):
    return live.BattleTeamUserArmies(team_id=number, team_user=[live.BattleTeamUser(user_id=one) for one in members], team_total_score=total, user_armies=army(0, *helpers))


def finished(results, at=NOW + 304, teams=(), number=MATCH, action="FINISH", by=0, status="PUNISH_STARTED", **how):
    """``results``: {host: (result, points)}. The winner's 0 is never sent, so the message has none."""
    return message.WebcastLinkMicBattle(
        common=common(at), battle_id=number, action=im.LinkMicBattleBattleAction[action], battle_settings=settings(status=status, **how), anchors_info=hosts(*results), action_by_user_id=by,
        battle_result={who: battle.BattleResult(user_id=who, result=kinds.BattleResultResult[result], score=score) for who, (result, score) in results.items()},
        team_battle_result=[live.BattleTeamResult(team_id=number, team_user=[live.BattleTeamUser(user_id=one) for one in members], result=result, total_score=total) for number, members, result, total in teams])


def cut(results=None, at=NOW, **more):
    return finished(results or {}, at=at, action="LINK_MIC_BATTLE_BATTLE_ACTION_CUT_SHORT", **more)


def punished(number=MATCH):
    return message.WebcastLinkMicBattlePunishFinish(common=common(), battle_id=number, op_uid=MELIS)


def task(kind, **more):
    return message.WebcastLinkmicBattleTaskMessage(common=common(), battle_id=MATCH, task_message_type=im.BattleTaskMessageType[kind], **more)


def reward(times=2, at=200, length=30):
    return battle.BattleTaskStart(config=live.BattleBonusConfig(reward_config=live.RewardPeriodConfig(reward_multiple=times, reward_start_time=at, duration=length)))


def link(kind):
    return linkcore.WebcastLinkLayerMessage(common=common(), message_type=im.LinkLayerMessageType[kind])


READ = {message.WebcastLinkMicBattle: matches.read_battle, message.WebcastLinkMicArmies: matches.read_points, message.WebcastLinkmicBattleTaskMessage: matches.read_task,
        message.WebcastLinkMicBattleItemCard: matches.read_card, message.WebcastLinkMicBattlePunishFinish: matches.read_end}


def tell(*messages, streamer="melis"):
    """What TikTok says, through its own wire format."""
    with app.app_context():
        for one in messages:
            matches.said_at(one.common.create_time)
            step = READ[type(one)](type(one)().parse(bytes(one)))
            if step:
                matches.heard(step, streamer)


def names(side):
    return [one["name"] for one in side["people"]]


def helpers(side):
    return [one["name"] for one in side["helpers"]]


# ── A match from beginning to end ────────────────────────────────────────────


def test_a_match_from_its_beginning_to_its_end(watch, bar):
    assert bar() is None
    tell(opened(MIA, MELIS))                              # TikTok names the other one first
    ours, theirs = bar()["sides"]
    assert names(ours) == ["Melis"] and names(theirs) == ["Mia"] and ours["people"][0]["avatar_url"] == "https://p16.example/melis.webp"
    assert ours["points"] == theirs["points"] == 0 and bar()["left"] == 300 and bar()["bonus"] is None and not bar()["over"]
    watch.on(60)
    tell(points({MELIS: army(4820, (11, "Lina", 900), (12, "Tom", 2000), (13, "Kai", 100), (14, "Ben", 5)), MIA: army(3950, (21, "Jo", 3000), (22, "Ana", 950))}, at=NOW + 60))
    ours, theirs = bar()["sides"]
    assert (ours["points"], theirs["points"]) == (4820, 3950) and bar()["left"] == 240
    assert helpers(ours) == ["Tom", "Lina", "Kai"] and helpers(theirs) == ["Jo", "Ana"], "the best three, the best first"
    watch.on(244)
    assert bar()["left"] == 0, "its end is there, but TikTok has not said so yet"
    tell(finished({MELIS: ("WIN", 5000), MIA: ("LOSE", 4100)}))
    after = bar()
    assert after["over"] and after["result"] == "won" and after["left"] is None and [side["points"] for side in after["sides"]] == [5000, 4100]
    assert helpers(after["sides"][0]) == ["Tom", "Lina", "Kai"], "a message without them does not take them away"
    watch.on(matches.SHOWN)
    assert bar()
    watch.on(2)
    assert bar() is None


@pytest.mark.parametrize("told, shown", [("WIN", "won"), ("LOSE", "lost"), ("DRAW", "draw")])
def test_how_it_ended(watch, bar, told, shown):
    tell(opened(), finished({MELIS: (told, 10), MIA: ("LOSE" if told == "WIN" else "WIN", 10)}, at=NOW + 1))
    assert bar()["result"] == shown


@pytest.mark.parametrize("ours, theirs", [(("WIN", 10), ("WIN", 20)), (("WIN", 0), ("WIN", 0)), (("WIN", 50), ("WIN", 50)), (("WIN", 10), ("LOSE", 20))])
def test_nobody_wins_whom_nothing_shows_as_the_winner(watch, bar, ours, theirs):
    """A win and a result that is missing look the same in the message."""
    for end in (finished, cut):
        matches.forget()
        tell(opened(), end({MELIS: ours, MIA: theirs}, at=NOW + 1))
        assert bar()["over"] and bar()["result"] == ""


def test_whoever_is_ahead_or_left_over_has_won(watch, bar):
    tell(opened(), cut({MELIS: ("WIN", 20), MIA: ("WIN", 10)}, at=NOW + 8))
    assert bar()["result"] == "won"
    matches.forget()
    tell(opened(), cut({MELIS: ("WIN", 0), MIA: ("LOSE", 0)}, at=NOW + 8))
    assert bar()["result"] == "won", "the other one gave up"


def test_a_match_that_is_broken_off(watch, bar):
    tell(opened(), points({MELIS: army(10), MIA: army(20)}))
    watch.on(30)
    tell(cut(at=NOW + 30), punished())
    assert bar()["over"] and bar()["result"] == "" and [side["points"] for side in bar()["sides"]] == [10, 20], "who won was not said, so nobody did"


def test_an_end_without_points_leaves_them_as_they_were(watch, bar):
    tell(opened(kind="INDIVIDUAL"), points({MELIS: army(10), MIA: army(20)}))
    tell(cut({MELIS: ("LOSE", 0), MIA: ("WIN", 0)}, at=NOW + 1, by=MIA, kind="INDIVIDUAL"))
    assert bar()["over"] and [side["points"] for side in bar()["sides"]] == [10, 20], "and with only two, it is over when one leaves"


def test_a_match_that_goes_on_after_all(watch, bar):
    tell(opened(), points({MELIS: army(10), MIA: army(20)}))
    watch.on(30)
    tell(cut(at=NOW + 30))
    watch.on(10)
    tell(points({MELIS: army(11), MIA: army(20)}, at=NOW + 31), points({}, why="KEEP_ALIVE", at=NOW + 40))
    assert bar()["over"] and bar()["sides"][0]["points"] == 11, "the last points may come after the end"
    watch.on(50)
    assert bar() is None
    tell(points({MELIS: army(30), MIA: army(20)}, at=NOW + 90))
    assert not bar()["over"] and bar()["result"] == "" and names(bar()["sides"][1]) == ["Mia"] and bar()["left"] == 210


def test_the_punishment_that_is_over_ends_a_match_whose_end_was_missed(watch, bar):
    tell(opened(), points({MELIS: army(10), MIA: army(20)}))
    tell(punished(number=5))
    assert bar(), "that was another one"
    tell(punished())
    assert bar() is None
    tell(points({MELIS: army(10), MIA: army(20)}))
    assert bar() is None


def test_two_who_are_only_connected_have_no_match(watch, bar):
    for action in ("INVITE", "REJECT", "CANCEL", "ACCEPT", "LEAVE_LINKMIC"):
        tell(message.WebcastLinkMicBattle(common=common(), battle_id=MATCH, action=im.LinkMicBattleBattleAction[action], battle_settings=settings(status="NOT_STARTED"), anchors_info=hosts(MELIS, MIA)))
    assert bar() is None and matches._match is None


# ── What the messages leave out ──────────────────────────────────────────────


def test_most_messages_only_say_that_it_still_runs(watch, bar):
    tell(opened(), points({MELIS: army(10, (11, "Tom", 10)), MIA: army(20)}))
    before = bar()
    tell(points({}, why="KEEP_ALIVE"))
    assert bar() == before
    tell(points({MIA: army(25)}))
    assert [side["points"] for side in bar()["sides"]] == [10, 25], "one side alone does not touch the other"


@pytest.mark.parametrize("how", [{"start": 0}, {"length": 0}])
def test_without_a_beginning_or_a_length_there_is_no_clock(watch, bar, how):
    tell(opened(**how), task("START", start=reward()), task("TASK_SETTLE", task_settle=battle.BattleTaskSettle()))
    assert bar()["left"] is None and bar()["bonus"] is None and names(bar()["sides"][1]) == ["Mia"]
    watch.on(20)
    tell(points({}, why="KEEP_ALIVE", at=NOW + 20))
    watch.on(20)
    assert bar(), "it was heard of a moment ago"
    watch.on(20)
    assert bar() is None


def test_nobody_says_how_it_ended(watch, bar):
    tell(opened(), points({MELIS: army(10), MIA: army(20)}))
    watch.on(300)
    for _ in range(12):
        watch.on(5)
        tell(points({}, why="KEEP_ALIVE"))               # that goes on while the punishment runs
    assert bar() is None


def test_tiknova_comes_in_the_middle_of_a_match(watch, bar):
    watch.now += 100
    tell(points({MELIS: army(10, (11, "Tom", 10)), MIA: army(20)}, at=NOW + 100))
    assert bar() is None, "which of them is the streamer is not in there"
    matches.met(MELIS, "melis", "Melis", "")             # a gift says it: it goes to the streamer
    found = bar()
    assert names(found["sides"][0]) == ["Melis"] and names(found["sides"][1]) == [""] and [side["points"] for side in found["sides"]] == [10, 20]
    assert found["left"] is None
    tell(points({MELIS: army(11), MIA: army(20)}, at=NOW + 100, about=settings()))
    assert bar()["left"] == 200, "as soon as a message has it, there is a clock"


def test_the_punishment_of_a_match_nobody_saw_is_no_match(watch, bar):
    matches.met(MELIS, "melis", "Melis", "")
    tell(points({MELIS: army(10), MIA: army(20)}, about=settings(status="PUNISH_STARTED")))
    assert bar() is None


def test_a_beginning_from_long_ago_is_no_match(watch, bar):
    watch.now += 900
    matches.said_at((NOW + 900) * 1000)                  # of any message, a chat message for example
    tell(opened(at=NOW), points({MELIS: army(10), MIA: army(20)}, at=NOW + 30))
    assert bar() is None, "TikTok repeated how it began, but not how it ended"


def test_a_message_about_something_else_takes_no_points_away(watch, bar):
    tell(opened(), points({MELIS: army(4820, (11, "Tom", 9)), MIA: army(3950)}, at=NOW + 1))
    tell(points({MELIS: army(0, (12, "Lina", 5)), MIA: army(0)}, why="OPT_OUT_UPDATE", at=NOW + 2))
    assert [side["points"] for side in bar()["sides"]] == [4820, 3950] and helpers(bar()["sides"][0]) == ["Lina"], "Tom does not want to be named any more"
    tell(points({MELIS: army(0), MIA: army(0)}, why="EFFECT_UPDATE", at=NOW + 3))
    assert [side["points"] for side in bar()["sides"]] == [4820, 3950] and helpers(bar()["sides"][0]) == ["Lina"]
    matches.forget()
    watch.now = NOW + 100
    tell(opened(at=NOW), points({MELIS: army(0), MIA: army(0)}, why="EFFECT_UPDATE", at=NOW + 100))
    assert [side["points"] for side in bar()["sides"]] == [None, None], "nobody told them yet"


def test_points_nobody_told_are_not_zero(watch, bar):
    watch.now += 100
    tell(points({}, why="KEEP_ALIVE", at=NOW + 100), opened(at=NOW))
    assert [side["points"] for side in bar()["sides"]] == [None, None] and bar()["left"] == 200


def test_a_match_of_other_people_is_not_shown(watch, bar):
    tell(opened(MIA, JO))
    assert bar() is None


# ── Time ─────────────────────────────────────────────────────────────────────


def test_the_clock_of_this_computer_may_be_wrong(watch, bar):
    watch.now = NOW + 3600 + 2
    tell(opened(at=NOW))                                 # it took two seconds
    assert bar()["left"] == 300
    watch.now += 10
    tell(points({}, why="KEEP_ALIVE", at=NOW + 11.5))    # and this one half a second
    assert bar()["left"] == 288.5
    watch.now += 100
    tell(points({}, why="KEEP_ALIVE", at=NOW + 5))       # a repetition is late, not the clock
    assert bar()["left"] == 188.5


def test_the_clock_of_this_computer_is_put_right_in_the_middle(watch, bar, monkeypatch):
    assert CLOCK is matches.time.monotonic, "a clock that nobody can set"
    tell(opened())
    watch.on(100)
    monkeypatch.setattr(matches.time, "time", lambda: NOW + 9000)
    watch.on(1)
    assert bar()["left"] == 199 and names(bar()["sides"][1]) == ["Mia"]


def test_a_beginning_that_is_told_ahead_of_time(watch, bar, sockets):
    page = sockets("dashboard")
    tell(opened(start=NOW + 4, length=301))              # TikTok's five minutes
    assert bar()["left"] == 305 and bar()["most"] == 300
    watch.on(20)
    assert bar()["left"] == 285 and [name for name, _ in page.events()].count("match") == 1, "the page counts by itself"


def test_more_time(watch, bar):
    card = message.WebcastLinkMicBattleItemCard(common=common(), battle_id=MATCH, msg_type=im.BattleCardMsgType.USE_EXTRA_TIME_CARD,
                                                use_extra_time_card=message.UseExtraTimeCard(card_info=live.ExtraTimeCardInfo(extra_duration_sec=30)))
    tell(opened(), card, card)
    assert bar()["left"] == 330, "a repeated card counts once"
    tell(points({}, why="KEEP_ALIVE", about=settings(extra=30)))
    assert bar()["left"] == 330, "and so does one that the settings name as well"


def test_points_that_count_twice_for_a_while(watch, bar):
    tell(opened(), task("START", start=reward(times=2, at=200, length=30)))
    assert bar()["bonus"] is None, "nobody has earned it yet"
    watch.on(50)
    tell(task("TASK_SETTLE", task_settle=battle.BattleTaskSettle()))
    assert bar()["bonus"] == {"times": 2, "in": 50}
    watch.on(60)
    assert bar()["bonus"] == {"times": 2, "for": 20}
    watch.on(20)
    assert bar()["bonus"] is None
    tell(task("START", start=reward(times=3, at=100, length=60)), task("TASK_SETTLE", task_settle=battle.BattleTaskSettle(result=im.BattleTaskSettleResult.BOTH_SUCCEED, reward_start_time=160)))
    assert bar()["bonus"] == {"times": 3, "in": 10}, "both did it: when it begins is said anew"
    tell(task("REWARD_SETTLE"))
    assert bar()["bonus"] is None


def test_a_task_that_was_not_done(watch, bar):
    tell(opened(), task("START", start=reward()), task("TASK_SETTLE", task_settle=battle.BattleTaskSettle(result=im.BattleTaskSettleResult.FAILED)))
    assert bar()["bonus"] is None
    tell(task("TASK_UPDATE"), task("START", start=reward(times=0)), task("TASK_SETTLE", task_settle=battle.BattleTaskSettle()))
    assert bar()["bonus"] is None, "how many times was not said"


# ── More than two ────────────────────────────────────────────────────────────


def test_teams(watch, bar):
    tell(opened(MELIS, MIA, JO, ANA, teams={7: (MIA, ANA), 8: (JO, MELIS)}))
    ours, theirs = bar()["sides"]
    assert names(ours) == ["Melis", "Jo"] and names(theirs) == ["Mia", "Ana"], "the streamer first"
    tell(points({MELIS: army(10), MIA: army(20)}, teams=[team(7, (MIA, ANA), 500, (21, "Kim", 9)), team(8, (JO, MELIS), 700, (11, "Tom", 1), (12, "Lina", 5))]))
    ours, theirs = bar()["sides"]
    assert (ours["points"], theirs["points"]) == (700, 500) and helpers(ours) == ["Lina", "Tom"] and helpers(theirs) == ["Kim"]
    tell(finished({JO: ("LOSE", 700), MIA: ("WIN", 800)}, teams=[(7, (MIA, ANA), 0, 800), (8, (JO, MELIS), 1, 700)]))
    assert bar()["result"] == "lost" and [side["points"] for side in bar()["sides"]] == [700, 800], "one of a team stands for all of it"


def test_only_the_teams_are_in_the_end(watch, bar):
    tell(opened(MELIS, MIA, JO, ANA, teams={7: (MIA, ANA), 8: (JO, MELIS)}), finished({}, at=NOW + 2, teams=[(7, (MIA, ANA), 1, 5), (8, (JO, MELIS), 0, 9)]))
    assert bar()["result"] == "won"


def test_points_that_are_only_told_for_the_teams(watch, bar):
    tell(opened(MELIS, MIA, JO, teams={7: (MELIS,), 8: (MIA, JO)}))
    assert [side["points"] for side in bar()["sides"]] == [0, 0]
    tell(points({}, teams=[team(7, (MELIS,), 700, (11, "Tom", 5)), team(8, (MIA, JO), 500)], at=NOW + 5))
    assert [side["points"] for side in bar()["sides"]] == [700, 500] and helpers(bar()["sides"][0]) == ["Tom"]
    tell(points({MELIS: army(0)}, teams=[team(7, (MELIS,), 900)], at=NOW + 6))
    assert bar()["sides"][0]["points"] == 900


def test_one_of_four_leaves_and_the_others_play_on(watch, bar):
    four = {number: (number,) for number in (MELIS, MIA, JO, ANA)}
    tell(opened(MELIS, MIA, JO, ANA, teams=four, kind="INDIVIDUAL"), points({MELIS: army(50), MIA: army(20), JO: army(90), ANA: army(70)}))
    watch.on(60)
    tell(cut({ANA: ("LOSE", 70)}, at=NOW + 60, by=ANA, status="STARTED", kind="INDIVIDUAL"), cut(at=NOW + 60, by=MIA, status="STARTED"))
    assert not bar()["over"] and bar()["left"] == 240
    watch.on(30)
    tell(points({MELIS: army(150), JO: army(190)}, at=NOW + 90))
    assert [side["points"] for side in bar()["sides"]][:2] == [150, 190]
    tell(cut({MELIS: ("LOSE", 150)}, at=NOW + 90, by=MELIS, status="STARTED", kind="INDIVIDUAL"))
    assert bar()["over"] and bar()["result"] == "lost", "when the streamer leaves, it is over here"


def test_everybody_against_everybody(watch, bar):
    tell(opened(MELIS, MIA, JO, ANA, teams={number: (number,) for number in (MELIS, MIA, JO, ANA)}))
    tell(points({MELIS: army(50), MIA: army(20), JO: army(90), ANA: army(70)}))
    assert [(names(side), side["points"]) for side in bar()["sides"]] == [(["Melis"], 50), (["Jo"], 90), (["Ana"], 70), (["Mia"], 20)], "ours, then the others by their points"
    tell(finished({MELIS: ("LOSE", 50), MIA: ("LOSE", 20), JO: ("WIN", 90), ANA: ("LOSE", 70)}))
    assert bar()["result"] == "lost"


def test_a_loser_among_many_does_not_make_a_winner(watch, bar):
    tell(opened(MELIS, MIA, JO), finished({MELIS: ("WIN", 90), MIA: ("LOSE", 20), JO: ("WIN", 90)}))
    assert bar()["over"] and bar()["result"] == ""


# ── Repetitions and lost connections ─────────────────────────────────────────


def test_what_tiktok_repeats_changes_nothing(watch, bar):
    first, later = points({MELIS: army(10), MIA: army(20)}, at=NOW + 10), points({MELIS: army(30), MIA: army(40)}, at=NOW + 20)
    tell(opened(), first, later)
    watch.now += 25
    tell(opened(), first)
    assert [side["points"] for side in bar()["sides"]] == [30, 40]
    tell(points({MELIS: army(1), MIA: army(2)}, number=99, at=NOW - 300))
    assert names(bar()["sides"][1]) == ["Mia"], "an old message of the match before does not begin it again"
    end = finished({MELIS: ("WIN", 50), MIA: ("LOSE", 40)}, at=NOW + 30)
    tell(end)
    watch.on(5)
    tell(points({MELIS: army(1), MIA: army(2)}, number=98, at=NOW - 300), opened(), first)
    assert bar()["result"] == "won", "nor does it take the result away"
    watch.on(35)
    assert bar() is None
    tell(opened(), first, end)
    assert bar() is None, "and a match that is over stays over"


def test_an_end_that_was_long_ago_is_not_shown(watch, bar):
    watch.now += 400
    tell(finished({MELIS: ("WIN", 50), MIA: ("LOSE", 40)}, at=NOW + 304), points({}, why="KEEP_ALIVE", at=NOW + 400, number=99))
    assert bar() is None


def test_the_next_match_takes_the_place_of_the_result(watch, bar):
    tell(opened())
    watch.now += 10
    tell(finished({MELIS: ("WIN", 50), MIA: ("LOSE", 40)}, at=NOW + 10))
    watch.now += 5
    tell(opened(MELIS, JO, number=99, at=NOW + 15, start=NOW + 15))
    assert not bar()["over"] and names(bar()["sides"][1]) == ["Jo"] and bar()["left"] == 300


def test_the_next_match_whose_beginning_was_missed(watch, bar):
    tell(opened(), finished({MELIS: ("WIN", 50), MIA: ("LOSE", 40)}, at=NOW + 1))
    watch.on(5)
    tell(points({}, why="KEEP_ALIVE", number=99, at=NOW + 6))
    assert bar()["result"] == "won", "of the next one nothing is known yet, so the result stays"
    tell(points({MELIS: army(1), JO: army(2)}, number=99, at=NOW + 7))
    ours, theirs = bar()["sides"]
    assert not bar()["over"] and names(ours) == ["Melis"] and names(theirs) == [""] and (ours["points"], theirs["points"]) == (1, 2), "who the streamer is was told in the first one"


def test_the_result_does_not_stay_longer_for_a_match_nobody_knows(watch, bar):
    tell(opened(), finished({MELIS: ("WIN", 50), MIA: ("LOSE", 40)}, at=NOW + 1))
    watch.on(5)
    tell(points({}, why="KEEP_ALIVE", number=99, at=NOW + 6))
    watch.on(17)
    assert bar() is None


def test_a_made_up_match_tells_nothing_about_real_people(watch, bar, api):
    api.sim(type="match")
    assert not matches._people


def test_a_lost_connection(watch, bar):
    tell(opened(), points({MELIS: army(10), MIA: army(20)}))
    with app.app_context():
        matches.away()
    assert bar() is None
    watch.on(100)
    tell(points({MELIS: army(15), MIA: army(20)}, at=NOW + 100))
    assert names(bar()["sides"][1]) == ["Mia"] and bar()["left"] == 200, "it goes on where it is, with all that was known"


# ── Viewers who are ignored ──────────────────────────────────────────────────


def test_ignored_viewers_do_not_stand_among_the_helpers(watch, bar, api, sockets):
    matches.met(12, "tom_1", "Tom", "")
    page = sockets("dashboard")
    tell(opened(), points({MELIS: army(100, (11, "Lina", 5), (12, "Tom", 50), (13, "Kai", 3), (14, "Ben", 2)), MIA: army(20, (21, "Troll", 9), (22, "Tom", 4))}))
    page.events()
    api.post("/api/ignored", {"username": "Tom_1", "nickname": "somebody else by now"})
    assert helpers(bar()["sides"][0]) == ["Lina", "Kai", "Ben"], "known by his number, and the next one moves up"
    assert helpers(bar()["sides"][1]) == ["Troll", "Tom"], "another one with that name is not ignored"
    told = [payload for name, payload in page.events() if name == "match"]
    assert helpers(told[-1]["sides"][0]) == ["Lina", "Kai", "Ben"], "and the page knows at once"
    api.post("/api/ignored", {"username": "troll_9", "nickname": "Troll"})
    assert helpers(bar()["sides"][1]) == ["Tom"], "never heard in this stream, so only the name is left to tell"


def test_an_ignored_streamer_on_the_other_side_has_neither_name_nor_picture(watch, bar, api, sockets):
    page = sockets("dashboard")
    tell(opened(), points({MELIS: army(100), MIA: army(20)}))
    mia = bar()["sides"][1]["people"][0]
    assert mia["name"] and mia["avatar_url"]
    page.events()
    api.post("/api/ignored", {"username": "@" + NAMES[MIA][0].upper()})        # typed by hand: the list holds no nickname
    assert bar()["sides"][1]["people"] == [{"name": "", "avatar_url": ""}], "the page calls them Opponent"
    assert bar()["sides"][1]["points"] == 20, "the match itself goes on"
    told = [payload for name, payload in page.events() if name == "match"]
    assert told[-1]["sides"][1]["people"] == [{"name": "", "avatar_url": ""}]
    api.post("/api/ignored", {"username": NAMES[MELIS][0]})
    assert bar()["sides"][0]["people"][0]["name"], "the streamer's own side is always named"


# ── What the Live page gets ──────────────────────────────────────────────────


def test_the_live_page_is_told_and_can_ask(watch, api, sockets):
    page = sockets("dashboard")
    others = sockets("alerts")
    tell(opened())
    assert api.get("/api/stats")["match"]["left"] == 300
    watch.on(30)
    assert [name for name, _ in page.events()].count("match") == 1, "the page counts by itself"
    tell(points({MELIS: army(10), MIA: army(20)}, at=NOW + 30))
    assert [payload["sides"][0]["points"] for name, payload in page.events() if name == "match"] == [10]
    tell(finished({MELIS: ("LOSE", 10), MIA: ("WIN", 20)}, at=NOW + 31))
    watch.on(25)
    assert [payload.get("result") for name, payload in page.events() if name == "match"] == ["lost", None], "and then the bar goes"
    assert api.get("/api/stats")["match"] is None
    assert not [name for name, _ in others.events() if name == "match"], "nothing of it goes to other pages"


def test_the_page_hears_the_latest_last(watch, bar, monkeypatch):
    tell(opened())
    heard = []

    def slow(_event, payload, to):
        if payload["sides"][0]["points"] == 10:
            threading.Event().wait(0.3)                      # the computer is busy
        heard.append(payload["sides"][0]["points"])
    monkeypatch.setattr(matches, "emit", slow)
    first = threading.Thread(target=tell, args=(points({MELIS: army(10), MIA: army(0)}, at=NOW + 1),))
    first.start()
    threading.Event().wait(0.1)
    tell(points({MELIS: army(20), MIA: army(0)}, at=NOW + 2))
    first.join()
    assert heard == [10, 20]


def test_a_match_to_try_out(watch, bar, api, monkeypatch):
    monkeypatch.setattr(matches.random, "random", lambda: 0)
    assert api.sim(type="match")["success"]
    ours, theirs = bar()["sides"]
    assert names(theirs) == ["Luna Live"] and len(helpers(ours)) == 3 and bar()["left"] == 61 and bar()["most"] == 60 and bar()["bonus"] == {"times": 2, "in": 15}
    watch.on(20)
    assert sum(side["points"] for side in bar()["sides"]) > ours["points"] + theirs["points"] and bar()["bonus"] == {"times": 2, "for": 15}
    watch.on(41)
    assert bar()["over"] and bar()["result"] in ("won", "lost", "draw")
    watch.on(21)
    assert bar() is None
    api.sim(type="match")
    assert api.sim(type="match")["success"] and bar()["over"], "asked for again, it is over"
    assert api.sim(type="match")["success"] and not bar()["over"]


def test_no_made_up_match_in_the_middle_of_a_real_one(watch, bar, api):
    api.sim(type="match")
    tell(opened())
    assert names(bar()["sides"][1]) == ["Mia"], "a real one comes first"
    assert api.sim(type="match") == {"success": False, "error": "A real match is running."}


# ── Through the connection ───────────────────────────────────────────────────


@pytest.fixture(params=["service", "page"])      # over the library's own connection, and out of TikTok's page
def stage(request, monkeypatch):
    monkeypatch.setattr(tiktok, "_build_client", BUILD)
    monkeypatch.setattr(tiktok, "AFTER_DROP", (0.05, 0.1, 0.15, 0.2))
    monkeypatch.setattr(integrations, "announce_live", lambda _name: None)
    fake = FakeTikTok(monkeypatch, page=request.param == "page")
    if not any(thread.name == "tiknova-events" for thread in threading.enumerate()):
        threading.Thread(target=tiktok._event_worker, name="tiknova-events", daemon=True).start()
    yield fake
    tiktok.disconnect()
    fake.close()


def sent(one):
    return _packed(type(one).__name__, one)


def connected(fake):
    return until(lambda: tiktok.status()["state"] == "connected" and fake.sockets and not tiktok._events.unfinished_tasks)


def test_a_match_through_the_real_library(stage, bar, watch, api, caplog):
    caplog.set_level("INFO")
    start = opened()
    stage.first = [sent(start)]
    tiktok.connect("melis")
    assert connected(stage) and until(bar)
    stage.says(sent(points({MELIS: army(5, (31, "Troll", 5)), MIA: army(3)}, at=NOW + 1)), sent(task("START", start=reward())), sent(task("TASK_SETTLE", task_settle=battle.BattleTaskSettle())),
               sent(link("LINKER_GROUP_CHANGE")), sent(link("LINKER_GROUP_CHANGE")), sent(link("LINKER_INVITE")))
    assert until(lambda: (bar() or {}).get("bonus")) and helpers(bar()["sides"][0]) == ["Troll"]
    with app.app_context():
        moderation.ignore("troll_9")
    assert helpers(bar()["sides"][0]) == ["Troll"], "nobody knows yet that it is him"
    troll = person("troll_9", "Not Troll any more")
    troll.id = 31
    stage.says(chat(troll, "hello"))
    assert until(lambda: not helpers(bar()["sides"][0])), "an ignored viewer is found by his number, although nothing he does counts"
    before = list(stage.sockets)
    stage.drops()                                            # TikTok repeats the beginning
    assert until(lambda: stage.signed == 2 and stage.sockets and before[0] not in stage.sockets) and connected(stage)
    assert bar()["sides"][0]["points"] == 5
    stage.says(sent(finished({MELIS: ("WIN", 9), MIA: ("LOSE", 3)}, at=NOW + 2)))
    assert until(lambda: bar()["over"]) and bar()["result"] == "won"
    def kinds():
        return [record.getMessage().split("of the kind ")[1] for record in caplog.records if "between streamers" in record.getMessage()]
    until(lambda: "LinkMicBattleEvent FINISH" in kinds())    # the bar can know of the end before the line about it is written
    assert kinds() == [
        "WebcastLinkMicBattle", "LinkMicBattleEvent OPEN", "WebcastLinkMicArmies", "WebcastLinkmicBattleTaskMessage", "WebcastLinkLayerMessage", "LinkLayerEvent LINKER_GROUP_CHANGE",
        "LinkLayerEvent LINKER_INVITE", "LinkMicBattleEvent FINISH"], "each kind once, and nobody's name"
    tiktok.disconnect()
    assert until(lambda: bar() is None), "the stream is over, and so is what was known of the match"


def test_a_gift_tells_which_side_is_ours(stage, bar, watch):
    tiktok.connect("melis")
    assert connected(stage)
    streamer = person("melis", "Melis")
    streamer.id = MELIS
    stage.says(sent(points({MELIS: army(5), MIA: army(3)})), gift(person("tom"), to=streamer))
    assert until(bar) and names(bar()["sides"][0]) == ["Melis"]


def test_after_a_restart_a_repeated_beginning_still_counts(stage, bar, watch):
    start = opened()
    stage.first = [sent(start)]
    tiktok.connect("melis")
    assert connected(stage) and until(bar)
    tiktok.disconnect()
    matches.forget()                                         # TikNova was closed; which messages it had seen is written down
    tiktok.connect("melis")
    assert connected(stage) and until(bar), "it says how things stand, so it is no repetition"


def test_after_a_restart_the_intro_still_says_who_the_streamer_is(stage, bar, watch):
    streamer = person("melis", "Melis")
    streamer.id = MELIS
    stage.first = [sent(message.WebcastLiveIntroMessage(common=common(NOW), user=streamer)), sent(points({MELIS: army(5), MIA: army(3)}))]
    tiktok.connect("melis")
    assert connected(stage) and until(bar)
    tiktok.disconnect()
    matches.forget()
    tiktok.connect("melis")
    assert connected(stage) and until(bar)


def test_another_stream_has_nothing_to_do_with_the_match(stage, bar, watch):
    stage.first = [sent(opened())]
    tiktok.connect("melis")
    assert connected(stage) and until(bar)
    tiktok.disconnect()
    stage.room, stage.first = stage.room + 1, []
    tiktok.connect("melis")
    assert connected(stage) and matches._match is None
