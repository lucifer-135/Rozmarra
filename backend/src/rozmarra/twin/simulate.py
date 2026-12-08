"""Running the twin: building the inputs and simulating a timeline or a fasting plan.

A fasting plan simulation starts one usual day before the plan, so that the medicine
and insulin levels at the start of the fast are realistic. The usual day uses the
patient's usual medicines and a usual Indian meal routine. Liver glucose production
is calibrated on that usual day, so a change in the plan, such as a lower dose,
changes the result in the way the doctor expects.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta

import numpy as np
from scipy.signal import lfilter

from rozmarra.fasting.meals import FoodCategory
from rozmarra.fasting.plan import FastingPlan
from rozmarra.fasting.templates import UsualDose
from rozmarra.medicines import MedicineClass, get_medicine
from rozmarra.twin.medicines import (
    Dose,
    Meal,
    insulin_appearance,
    meal_appearance,
    medicine_activity,
    minutes_since_last_meal,
)
from rozmarra.twin.model import (
    CENTRES,
    F_ABSORBED,
    FITTED,
    FITTED_NAMES,
    G_FLOOR,
    I_B_RANGE,
    V_G,
    Forcing,
    Parameters,
    calibrate_production,
    kidney_factor,
    steady_start,
)
from rozmarra.twin.solver import integrate

WARMUP_MIN = 1440
# Usual doses on the two days before the timeline still act at its start.
HISTORY_DAYS = 2
BAND_SAMPLES = 100
# Parameter draws outside their ranges are drawn again up to this many times, then clipped.
MAX_REDRAWS = 100
# Starting values for the band with noise (simulate_plan, include_noise=True). The sensor
# error follows the CGM model of the synthetic cohort (synth/wearables.py): a bias with a
# standard deviation of 3% and correlated noise of 6 to 10 mg/dL. The process noise stands
# for the variation from day to day that the twin does not explain. Its size is an untested
# starting value, which the team will estimate from the residuals of the held-out days.
SENSOR_BIAS_SD = 0.03
SENSOR_NOISE_SD_MG_DL = (6.0, 10.0)
SENSOR_CORRELATION_5_MIN = 0.7
PROCESS_NOISE_SD_MG_DL = 10.0
PROCESS_NOISE_TAU_MIN = 60.0
CGM_RANGE_MG_DL = (40.0, 400.0)
# A usual Indian daily routine for the day before the plan. These are starting values.
USUAL_MEALS = (
    (time(8, 30), 50.0, FoodCategory.MIXED),
    (time(13, 30), 70.0, FoodCategory.MIXED),
    (time(17, 0), 20.0, FoodCategory.FAST_ABSORBING),
    (time(20, 30), 70.0, FoodCategory.MIXED),
)
MORNING_TEST = time(7, 0)


def build_forcing(
    meals: Iterable[Meal],
    doses: Iterable[Dose],
    minutes: int,
    body_weight: float,
    cyp_clearance_factor: float = 1.0,
    mets: np.ndarray | None = None,
    k_abs_factor: np.ndarray | float = 1.0,
    meal_factor: np.ndarray | float = 1.0,
    before_start_min: float = 600,
    kidney_factor: float = 1.0,
) -> Forcing:
    """Build the inputs for one timeline. The meal input has one row for each parameter set.

    A kidney factor below 1 (the kidney option of TwinProfile) lengthens sulfonylurea action.
    """
    meals = list(meals)
    doses = list(doses)
    activity = medicine_activity(doses, minutes, cyp_clearance_factor, kidney_factor)
    ra = meal_appearance(
        meals,
        minutes,
        body_weight,
        np.atleast_1d(k_abs_factor),
        np.atleast_1d(meal_factor),
        F_ABSORBED,
        V_G,
    )
    return Forcing(
        ra=ra,
        ri=insulin_appearance(doses, minutes),
        secretagogue=activity.secretagogue,
        metformin=activity.metformin,
        dpp4=activity.dpp4,
        sglt2=activity.sglt2,
        mets=np.ones(minutes) if mets is None else np.asarray(mets, dtype=float),
        since_meal=minutes_since_last_meal(meals, minutes, before_start_min),
    )


def percentile_band(
    samples: np.ndarray, percentiles: Sequence[float] = (10, 50, 90)
) -> dict[int, np.ndarray]:
    """The percentiles of simulated glucose across the sample curves, for each minute."""
    values = np.percentile(samples, percentiles, axis=0)
    return {int(p): values[i] for i, p in enumerate(percentiles)}


def _correlated_noise(rows: int, minutes: int, phi: float, rng: np.random.Generator):
    """Noise with a standard deviation of 1 and the correlation phi between neighbouring minutes."""
    shocks = rng.normal(0.0, np.sqrt(1 - phi**2), (rows, minutes))
    start = rng.normal(0.0, 1.0, (rows, 1))
    return lfilter([1.0], [1.0, -phi], shocks, axis=1, zi=phi * start)[0]


def add_noise(curves: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Turn simulated glucose curves (samples, minutes) into plausible CGM curves.

    Parameter draws alone give a band that is too narrow: real CGM readings also vary with
    effects that the twin does not model and with the error of the sensor. Each curve gets
    its own process noise, sensor bias and sensor noise.
    """
    rows, minutes = curves.shape
    process = _correlated_noise(rows, minutes, np.exp(-1 / PROCESS_NOISE_TAU_MIN), rng)
    glucose = np.maximum(curves + PROCESS_NOISE_SD_MG_DL * process, G_FLOOR)
    bias = rng.normal(0.0, SENSOR_BIAS_SD, (rows, 1))
    sd = rng.uniform(*SENSOR_NOISE_SD_MG_DL, (rows, 1))
    sensor = _correlated_noise(rows, minutes, SENSOR_CORRELATION_5_MIN ** (1 / 5), rng)
    return np.clip(glucose * (1 + bias) + sd * sensor, *CGM_RANGE_MG_DL)


def morning_inputs(forcing: Forcing, minute: int) -> tuple[np.ndarray, ...]:
    """The inputs at a usual morning minute, used to calibrate P0."""
    inputs = list(forcing.column(minute))
    inputs[0] = np.zeros_like(np.atleast_1d(inputs[0]))  # No meal is absorbing.
    inputs[6] = np.ones_like(np.atleast_1d(inputs[6]))  # The patient is at rest.
    return tuple(inputs)


def population_parameters(
    G_b: float,
    I_b: float,
    body_weight: float,
    egfr: float,
    cr_factor: float = 1.0,
    kidney_effects: bool = False,
    **fitted,
) -> Parameters:
    renal_factor = min(egfr / 90.0, 1.0)
    return Parameters(
        G_b=G_b,
        I_b=I_b,
        body_weight=body_weight,
        renal_factor=renal_factor,
        cr_factor=cr_factor,
        clearance_factor=kidney_factor(renal_factor) if kidney_effects else 1.0,
        **fitted,
    )


_BOUNDS = {p.name: (np.log(p.low), np.log(p.high)) for p in FITTED}


@dataclass
class TwinProfile:
    """What the simulator needs to know about one patient's twin.

    The fitted parameters are described on the log scale by a mean and a covariance.
    The first parameter sample is always the mean, which is the most likely twin.

    With kidney_effects=True, a low eGFR also slows insulin clearance and lengthens the
    action of sulfonylureas (twin.model.kidney_factor). The option is off by default,
    because its size is an untested prior.
    """

    G_b: float
    I_b: float
    body_weight: float
    egfr: float
    cr_factor: float
    cyp_factor: float
    names: tuple[str, ...]
    log_mean: np.ndarray
    log_cov: np.ndarray
    source: str = "population"
    kidney_effects: bool = False

    @classmethod
    def population(
        cls, G_b, I_b, body_weight, egfr, cr_factor=1.0, cyp_factor=1.0, kidney_effects=False
    ):
        return cls(
            G_b=float(G_b),
            I_b=float(np.clip(I_b, *I_B_RANGE)),
            body_weight=float(body_weight),
            egfr=float(egfr),
            cr_factor=float(cr_factor),
            cyp_factor=float(cyp_factor),
            names=FITTED_NAMES,
            log_mean=np.log([CENTRES[n] for n in FITTED_NAMES]),
            log_cov=np.diag([p.log_sd**2 for p in FITTED]),
            kidney_effects=bool(kidney_effects),
        )

    @property
    def kidney_factor(self) -> float:
        """The factor for the medicine curves: below 1 only with the kidney option."""
        if not self.kidney_effects:
            return 1.0
        return float(kidney_factor(min(self.egfr / 90.0, 1.0)))

    def with_parameters(self, values: dict[str, float], log_cov=None, source: str = "fitted"):
        """A copy of the profile with other fitted parameters, for example the average patient."""
        mean = np.array([np.log(values.get(n, CENTRES[n])) for n in self.names])
        cov = np.zeros((len(self.names), len(self.names))) if log_cov is None else log_cov
        return TwinProfile(
            self.G_b,
            self.I_b,
            self.body_weight,
            self.egfr,
            self.cr_factor,
            self.cyp_factor,
            self.names,
            mean,
            np.asarray(cov),
            source,
            self.kidney_effects,
        )

    def sample(
        self, count: int, rng: np.random.Generator, resample_out_of_bounds: bool = False
    ) -> dict[str, np.ndarray]:
        """Draw parameter sets on the log scale. The first set is always the mean.

        By default, draws outside the allowed range are clipped to it, which piles draws up
        at the limits and cuts off the tails. With resample_out_of_bounds=True, such draws
        are drawn again instead, and only draws still outside after MAX_REDRAWS rounds are
        clipped.
        """
        draws = rng.multivariate_normal(
            self.log_mean, self.log_cov, size=count, check_valid="ignore", method="eigh"
        )
        draws[0] = self.log_mean
        low = np.array([_BOUNDS[name][0] for name in self.names])
        high = np.array([_BOUNDS[name][1] for name in self.names])
        if resample_out_of_bounds:
            for _ in range(MAX_REDRAWS):
                outside = ((draws < low) | (draws > high)).any(axis=1)
                outside[0] = False
                if not outside.any():
                    break
                draws[outside] = rng.multivariate_normal(
                    self.log_mean,
                    self.log_cov,
                    size=int(outside.sum()),
                    check_valid="ignore",
                    method="eigh",
                )
        draws = np.clip(draws, low, high)
        return {name: np.exp(draws[:, i]) for i, name in enumerate(self.names)}

    def parameters(self, values: dict[str, np.ndarray]) -> Parameters:
        return population_parameters(
            self.G_b,
            self.I_b,
            self.body_weight,
            self.egfr,
            self.cr_factor,
            self.kidney_effects,
            **values,
        )


@dataclass
class PlanSimulation:
    """The result of simulating a fasting plan. Every array has one value for each minute."""

    start: datetime  # The time of the first value, which is the start of the plan window
    point: np.ndarray  # The most likely twin
    p10: np.ndarray
    p50: np.ndarray
    p90: np.ndarray
    average: np.ndarray | None  # The average patient with the same plan
    samples: int
    curves: np.ndarray | None = None  # Every sample curve, with the shape (samples, minutes)

    def time_at(self, minute: int) -> datetime:
        return self.start + timedelta(minutes=int(minute))

    @property
    def minutes(self) -> int:
        return len(self.point) - 1


def _days(first: datetime, last: datetime):
    day = first.date()
    while day <= last.date():
        yield day
        day += timedelta(days=1)


def plan_timeline(plan: FastingPlan, usual_doses: Iterable[UsualDose]):
    """Return the start, the length, the meals, the doses and the METs of a plan timeline."""
    t0 = (plan.window_start - timedelta(minutes=WARMUP_MIN)).replace(second=0, microsecond=0)
    minutes = int((plan.window_end - t0) / timedelta(minutes=1)) + 1

    def minute(moment: datetime) -> float:
        return (moment - t0) / timedelta(minutes=1)

    meals = [
        Meal(minute(datetime.combine(day, clock)), carbs, category)
        for day in _days(t0 - timedelta(days=1), plan.window_start)
        for clock, carbs, category in USUAL_MEALS
        if datetime.combine(day, clock) < plan.window_start
    ]
    meals += [Meal(minute(m.time), m.carbs_g, m.food_category) for m in plan.meals]

    doses = [
        Dose(minute(datetime.combine(day, usual.time)), usual.name, usual.dose)
        for day in _days(t0 - timedelta(days=HISTORY_DAYS), plan.window_start)
        for usual in usual_doses
        if datetime.combine(day, usual.time) < plan.window_start
    ]
    doses += [Dose(minute(d.time), d.name, d.dose) for d in plan.medicines]

    mets = np.ones(minutes)
    for activity in plan.activities:
        start, end = max(0, int(minute(activity.start))), min(minutes, int(minute(activity.end)))
        mets[start:end] = activity.mets

    morning = datetime.combine(t0.date(), MORNING_TEST)
    if morning < t0:
        morning += timedelta(days=1)
    return t0, minutes, meals, doses, mets, int(minute(morning))


def simulate_plan(
    plan: FastingPlan,
    profile: TwinProfile,
    usual_doses: Iterable[UsualDose],
    samples: int = BAND_SAMPLES,
    average: TwinProfile | None = None,
    seed: int = 2026,
    keep_curves: bool = False,
    include_noise: bool = False,
) -> PlanSimulation:
    """Simulate a fasting plan with an uncertainty band and, if given, the average patient.

    By default, the band shows only the uncertainty of the twin's parameters. With
    include_noise=True, parameter draws outside their ranges are drawn again instead of
    clipped, and every sample curve also gets process noise and CGM sensor error before
    the band is taken, so that the band describes CGM readings. The most likely twin and
    the average patient stay without noise.
    """
    t0, minutes, meals, doses, mets, morning = plan_timeline(plan, list(usual_doses))
    values = profile.sample(
        samples, np.random.default_rng(seed), resample_out_of_bounds=include_noise
    )
    if average is not None:
        extra = average.sample(1, np.random.default_rng(seed))
        values = {k: np.concatenate([values[k], extra[k]]) for k in values}
    p = profile.parameters(values)
    forcing = build_forcing(
        meals,
        doses,
        minutes,
        profile.body_weight,
        profile.cyp_factor,
        mets,
        p.k_abs_factor,
        p.meal_factor,
        kidney_factor=profile.kidney_factor,
    )
    p = calibrate_production(p, morning_inputs(forcing, morning))
    G = integrate(*steady_start(p, forcing.column(0)), p, forcing).G
    window = G[:, WARMUP_MIN:]
    curves = window[:samples]
    if include_noise:
        curves = add_noise(curves, np.random.default_rng([seed, 1]))
    band = percentile_band(curves)
    return PlanSimulation(
        start=t0 + timedelta(minutes=WARMUP_MIN),
        point=window[0],
        p10=band[10],
        p50=band[50],
        p90=band[90],
        average=window[samples] if average is not None else None,
        samples=samples,
        curves=curves if keep_curves else None,
    )


SULFONYLUREA_DOSE_MESSAGE = "The twin cannot yet estimate the effect of a sulfonylurea dose change."
# Fields that name or approve a plan but do not change what the twin simulates.
PLAN_LABEL_FIELDS = {
    "plan_name",
    "status",
    "approved_by",
    "approved_on",
    "approved_contact",
    "notes",
}


class SulfonylureaDoseComparison(ValueError):
    """Two plans differ only in a sulfonylurea dose, which the twin cannot yet compare."""

    def __init__(self):
        super().__init__(SULFONYLUREA_DOSE_MESSAGE)


def _is_sulfonylurea(name: str) -> bool:
    try:
        return get_medicine(name).medicine_class is MedicineClass.SULFONYLUREA
    except KeyError:
        return False


def _sulfonylurea_doses(plan: FastingPlan) -> dict[str, dict[datetime, float]]:
    """The positive sulfonylurea doses of a plan, by medicine and time."""
    doses: dict[str, dict[datetime, float]] = {}
    for dose in plan.medicines:
        if _is_sulfonylurea(dose.name) and dose.dose > 0:
            by_time = doses.setdefault(dose.name, {})
            by_time[dose.time] = by_time.get(dose.time, 0.0) + dose.dose
    return doses


def differs_only_in_sulfonylurea_dose(first: FastingPlan, second: FastingPlan) -> bool:
    """Whether the only change between two plans is the size of sulfonylurea doses.

    Leaving out a dose or adding one counts as a dose change. Moving a dose to another
    time does not, because the change is then in the timing of the medicine.
    """

    def without_sulfonylureas(plan: FastingPlan) -> dict:
        content = plan.model_dump(mode="json", exclude=PLAN_LABEL_FIELDS)
        content["medicines"] = [m for m in content["medicines"] if not _is_sulfonylurea(m["name"])]
        return content

    if without_sulfonylureas(first) != without_sulfonylureas(second):
        return False
    a, b = _sulfonylurea_doses(first), _sulfonylurea_doses(second)
    if a == b:
        return False
    for name in set(a) | set(b):
        times_a, times_b = set(a.get(name, {})), set(b.get(name, {}))
        if not (times_a <= times_b or times_b <= times_a):
            return False
    return True


def check_comparison(first: FastingPlan, second: FastingPlan) -> None:
    """Refuse a comparison that the twin cannot make yet.

    Most fitted twins have the sulfonylurea effect (gamma_su) at or near the lower limit
    of its range, so the data do not tell how strongly a dose acts. A comparison of two
    doses would show a difference that the twin cannot support.
    """
    if differs_only_in_sulfonylurea_dose(first, second):
        raise SulfonylureaDoseComparison()


def compare_plans(
    first: FastingPlan,
    second: FastingPlan,
    profile: TwinProfile,
    usual_doses: Iterable[UsualDose],
    **options,
) -> tuple[PlanSimulation, PlanSimulation]:
    """Simulate two plans for comparison, after checking that the twin can compare them."""
    check_comparison(first, second)
    usual_doses = list(usual_doses)
    return (
        simulate_plan(first, profile, usual_doses, **options),
        simulate_plan(second, profile, usual_doses, **options),
    )
