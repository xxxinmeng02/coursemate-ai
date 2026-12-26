"""Study planning as a transparent workflow: rules decide, the student confirms.

Scheduling needs arithmetic and predictable reasons, which a language model
does worse than a few rules, so no model is called here.
"""
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from app.i18n import current_language, t

WEAK_BELOW = 0.6
MIN_ATTEMPTS = 2
MAX_DAYS = 120


@dataclass(frozen=True)
class Mastery:
    topic: str
    attempts: int
    accuracy: float

    @property
    def level(self) -> str:
        if self.attempts < MIN_ATTEMPTS:
            return "unknown"
        if self.accuracy < WEAK_BELOW:
            return "weak"
        return "strong" if self.accuracy >= 0.85 else "fair"


def summarize_mastery(attempts: list[tuple[str, float]]) -> list[Mastery]:
    """Accuracy per topic, weakest first. Attempts are (topic, score)."""
    scores: dict[str, list[float]] = defaultdict(list)
    for topic, score in attempts:
        scores[topic].append(score)
    return sorted((Mastery(topic, len(values), sum(values) / len(values))
                   for topic, values in scores.items()), key=lambda m: (m.accuracy, m.topic))


@dataclass
class Item:
    title: str
    kind: str
    minutes: int
    reason: str
    deadline: date
    priority: int
    task_id: int | None = None
    not_before: date | None = None
    lecture: str | None = None


def _day(day: date) -> str:
    return f"{day:%m-%d}" if current_language() == "zh" else f"{day.day} {day:%b}"


def build_items(
    *, today: date, exam_date: date | None, open_tasks: list[dict], lectures: list[str],
    mastery: list[Mastery],
) -> list[Item]:
    horizon = min(exam_date or today + timedelta(days=14), today + timedelta(days=MAX_DAYS))
    last_study_day = max(today, horizon - timedelta(days=1)) if exam_date else horizon
    items = []
    for task in open_tasks:
        due = task["due_date"]
        deadline = min(max(due - timedelta(days=1), today), horizon) if due else last_study_day
        items.append(Item(
            task["title"], task["kind"], task["minutes"],
            t("{date} 截止，留出一天余量", date=_day(due)) if due else t("你自己添加的任务"),
            # Work due after the exam can wait until weak topics are covered.
            deadline, 0 if due and due <= horizon else 2, task["id"]))
    for topic in mastery:
        if topic.level != "weak":
            continue
        why = t("「{topic}」正确率 {accuracy}（{attempts} 次作答）",
                topic=topic.topic, accuracy=f"{topic.accuracy:.0%}", attempts=topic.attempts)
        items.append(Item(t("重学薄弱点：{topic}", topic=topic.topic), "review", 30, why, last_study_day, 1))
        items.append(Item(t("再练一组：{topic}", topic=topic.topic), "practice", 20,
                          t("{why}，隔两天再测一次", why=why), last_study_day, 1,
                          not_before=min(today + timedelta(days=2), last_study_day)))
    for name in lectures:
        items.append(Item(t("复习：{name}", name=name), "review", 40, t("按资料顺序过一遍重点"),
                          last_study_day, 3, lecture=name))
    if exam_date and exam_date > today:
        items.append(Item(t("考前总复习：错题和知识卡片"), "review", 45, t("考试前一天只复习，不学新内容"),
                          last_study_day, 4, not_before=last_study_day))
    return items


def _place(item: Item, used: dict[date, int], today: date, daily: int, split: bool) -> list[tuple[date, int]]:
    parts, remaining = [], item.minutes
    day = max(today, item.not_before or today)
    while remaining > 0 and day <= item.deadline:
        room = daily - used[day]
        if split:
            take = min(room, remaining)
            # Avoid fragments too short to be useful.
            if take >= min(15, remaining):
                parts.append((day, take))
                remaining -= take
        elif room >= remaining:
            return [(day, remaining)]
        day += timedelta(days=1)
    return [] if remaining > 0 else parts


def schedule(items: list[Item], *, today: date, daily_minutes: int) -> tuple[list[dict], list[dict]]:
    """Place each item on the earliest day with room before its deadline.

    Hard deadlines go first, then weak topics, then general review. An item is
    split across days only when no single day can hold it. What does not fit is
    returned with a reason, never hidden.
    """
    used: dict[date, int] = defaultdict(int)
    placed, dropped = [], []
    # Reserve the final review day before other work can fill it.
    for item in sorted(items, key=lambda i: (i.priority != 4, i.priority, i.deadline)):
        parts = (_place(item, used, today, daily_minutes, False)
                 or _place(item, used, today, daily_minutes, True))
        if not parts:
            dropped.append({"title": item.title, "minutes": item.minutes, "task_id": item.task_id,
                            "reason": t("{date} 前没有足够时间", date=_day(item.deadline))})
        for index, (day, minutes) in enumerate(parts, start=1):
            used[day] += minutes
            title = (t("{title}（{part}/{parts}）", title=item.title, part=index, parts=len(parts))
                     if len(parts) > 1 else item.title)
            placed.append({"title": title, "kind": item.kind, "minutes": minutes,
                           "scheduled_date": day, "reason": item.reason, "task_id": item.task_id})
    placed.sort(key=lambda entry: entry["scheduled_date"])
    return placed, dropped
