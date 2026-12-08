"""The times at which the patient plan asks the patient to check their blood sugar.

The times follow fixed rules, so that every plan is predictable and the doctor can check it:

1. During the fast, the first check is 2 hours after the fast starts, and then one check
   follows every 3 hours.
2. One check is 1 hour before the fast ends, before the meal that breaks the fast.
3. One check is 30 minutes before the time at which the twin predicts the lowest blood sugar,
   when that time falls inside the fast.
4. One check is 2 hours after the meal that breaks the fast.
5. One pre-dawn check is at the pre-dawn meal, when the plan has a meal before the fast
   starts between 2:00 am and 6:00 am.
6. One check is at 3:00 am on the night after the meal that breaks the fast, when a
   sulfonylurea or insulin is taken at that meal.

Checks from rules 1 to 3 are only planned between 6:00 am and 10:00 pm, so that the plan does
not wake the patient at night. Each time is rounded to the nearest half hour. When two checks
are less than 75 minutes apart, only one stays, in this order of priority: rule 4, rule 5,
rule 6, rule 2, rule 3 and then rule 1. The IDF-DAR 2021
guidelines recommend several checks during each day of Ramadan. These rules apply the same
idea to every fast. A clinical expert should review them.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta

from rozmarra.fasting.plan import FastingPlan
from rozmarra.medicines import MedicineClass, get_medicine

FIRST_CHECK = timedelta(hours=2)
EVERY = timedelta(hours=3)
BEFORE_END = timedelta(hours=1)
BEFORE_LOWEST = timedelta(minutes=30)
AFTER_BREAKING_MEAL = timedelta(hours=2)
AT_BREAKING_MEAL = timedelta(minutes=60)
MIN_GAP = timedelta(minutes=75)
AWAKE_FROM = time(6, 0)
AWAKE_UNTIL = time(22, 0)
PRE_DAWN_FROM = time(2, 0)
PRE_DAWN_WINDOW = timedelta(hours=3)
NIGHT_CHECK_TIME = time(3, 0)
NIGHT_CHECK_MAX_DELAY = timedelta(hours=12)


def _round_half_hour(moment: datetime) -> datetime:
    start = moment.replace(minute=0, second=0, microsecond=0)
    minutes = round((moment - start) / timedelta(minutes=30)) * 30
    return start + timedelta(minutes=minutes)


def _awake(moment: datetime) -> bool:
    return AWAKE_FROM <= moment.time() <= AWAKE_UNTIL


def _is_sulfonylurea_or_insulin(name: str) -> bool:
    try:
        medicine = get_medicine(name)
    except KeyError:
        return False
    return medicine.medicine_class is MedicineClass.SULFONYLUREA or medicine.is_insulin


def _pre_dawn_check(plan: FastingPlan) -> datetime | None:
    pre_dawn_meals = [
        meal
        for meal in plan.meals
        if not meal.breaks_fast
        and timedelta(0) <= plan.fast_start - meal.time <= PRE_DAWN_WINDOW
        and PRE_DAWN_FROM <= meal.time.time() < AWAKE_FROM
    ]
    if not pre_dawn_meals:
        return None
    return _round_half_hour(max(meal.time for meal in pre_dawn_meals))


def _night_check(plan: FastingPlan) -> datetime | None:
    breaking = plan.breaking_meal
    if breaking is None:
        return None
    taken_at_breaking = any(
        dose.dose > 0
        and _is_sulfonylurea_or_insulin(dose.name)
        and abs(dose.time - breaking.time) <= AT_BREAKING_MEAL
        for dose in plan.medicines
    )
    if not taken_at_breaking:
        return None
    day_offset = 0 if breaking.time.time() < NIGHT_CHECK_TIME else 1
    night = datetime.combine(breaking.time.date() + timedelta(days=day_offset), NIGHT_CHECK_TIME)
    return night if night - breaking.time <= NIGHT_CHECK_MAX_DELAY else None


def check_times(plan: FastingPlan, lowest_time: datetime | None = None) -> list[datetime]:
    """The check times for a plan, in order. The lowest time comes from the twin's simulation."""
    # The candidates are listed in order of priority. A candidate is kept only when it is at
    # least 75 minutes from every check that is already kept.
    candidates: list[datetime] = []
    breaking = plan.breaking_meal
    if breaking is not None:
        candidates.append(_round_half_hour(breaking.time + AFTER_BREAKING_MEAL))
    pre_dawn = _pre_dawn_check(plan)
    if pre_dawn is not None:
        candidates.append(pre_dawn)
    night = _night_check(plan)
    if night is not None:
        candidates.append(night)
    before_end = _round_half_hour(plan.fast_end - BEFORE_END)
    if before_end > plan.fast_start and _awake(before_end):
        candidates.append(before_end)
    if lowest_time is not None and plan.fast_start <= lowest_time <= plan.fast_end:
        before_lowest = _round_half_hour(lowest_time - BEFORE_LOWEST)
        if _awake(before_lowest):
            candidates.append(before_lowest)
    moment = plan.fast_start + FIRST_CHECK
    while moment <= plan.fast_end - BEFORE_END:
        candidate = _round_half_hour(moment)
        if _awake(candidate):
            candidates.append(candidate)
        moment += EVERY

    kept: list[datetime] = []
    for candidate in candidates:
        if all(abs(candidate - other) >= MIN_GAP for other in kept):
            kept.append(candidate)
    return sorted(kept)
