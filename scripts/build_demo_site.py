"""Build the mobile demo page, site/index.html, from the running Rozmarra API.

The page is a research demo with synthetic patients. It lets a reader follow one guided run of
the prototype on a phone: the fictional doctor's patient list, Ramesh's two plans, the warning at
10:50 am in the replay of his synthetic fasting day, Sunita's trade-off and the draft plan in
English and Hindi. Every number and every patient sentence on the page
comes from the API at build time, so the page needs no server and no JavaScript library. The page
has the same colours, fonts and frame picture as the dashboard.

Before running it, restore the prepared demo state and start the API:

    Copy-Item data\\demo\\approvals.finale.sqlite data\\demo\\approvals.sqlite -Force
    cd backend; uv run rozmarra serve

Then run, from the repository root:

    python scripts/build_demo_site.py

The script uses only the Python standard library.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "index.html"
FRAME_PICTURE = ROOT / "frontend" / "src" / "assets" / "glucose-lines.svg"
REPO = "https://github.com/lucifer-135/Rozmarra"

RAMESH, SUNITA = "SY-0002", "SY-0001"
PLAN_B = "plan-b"
# The moment the replay of Ramesh's synthetic fasting day shows its first warning (checked in the finale video).
ALERT_AT = "2026-10-15T10:50:00"
# Twelve hours of readings end at this moment, so the page can show the fall after the warning.
AFTER_AT = "2026-10-15T13:00:00"

# Kamla Devi lives alone, and the team's research plan excludes people
# who live alone, so the public page does not show her.
LIVES_ALONE = {"SY-0004"}

# The denominators follow docs/model_card.md, Sections 6.3, 6.5 and 6.6, so that each result
# names the test set it was measured on.
EVIDENCE = [
    (
        "95 in 100",
        "On real normal days, the model ranked the hour that ended in low blood sugar higher.",
        "Real data: held-out normal days of 89 patients.",
    ),
    (
        "97 in 100",
        "Before the fast, the model ranked the episode with low blood sugar higher.",
        "Simulated: 300 fasting episodes of 100 synthetic test patients.",
    ),
    (
        "88 in 100",
        "The model warned before these low blood sugar events.",
        "Simulated: 102 of 116 low blood sugar events in 100 synthetic test patients.",
    ),
    (
        "25 minutes",
        "This was the median warning before low blood sugar.",
        "Simulated: 116 low blood sugar events in 100 synthetic test patients.",
    ),
]

# The path of the "activity" icon from Lucide (ISC licence), which is the dashboard's logo mark.
LOGO = "M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"


class Api:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")

    def get(self, path: str):
        with urllib.request.urlopen(self.base + path) as response:
            body = response.read().decode("utf-8")
        return json.loads(body) if response.headers.get_content_type() == "application/json" else body

    def post(self, path: str, payload: dict):
        request = urllib.request.Request(
            self.base + path,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request) as response:
            return json.loads(response.read().decode("utf-8"))


def parse(value: str) -> datetime:
    return datetime.fromisoformat(value)


def clock(moment: datetime) -> str:
    """12-hour clock in the project's style: "8 pm", "10:50 am"."""
    hour = moment.hour % 12 or 12
    suffix = "am" if moment.hour < 12 else "pm"
    return f"{hour} {suffix}" if moment.minute == 0 else f"{hour}:{moment.minute:02d} {suffix}"


def esc(text) -> str:
    return html.escape(str(text), quote=True)


def plan_main(document: str) -> str:
    """The body of the printable plan, without its page wrapper and print styles."""
    match = re.search(r"<main>(.*)</main>", document, re.S)
    if match is None:
        raise SystemExit("The plan document has no <main> element.")
    return match.group(1).strip()


class Chart:
    """A small SVG line chart with a time axis and a glucose axis in mg/dL."""

    def __init__(self, start: datetime, end: datetime, low: float, high: float, width=340, height=270):
        self.start, self.end, self.low, self.high = start, end, low, high
        self.width, self.height = width, height
        self.left, self.right, self.top, self.bottom = 34, 6, 12, 32
        self.parts: list[str] = []

    def x(self, moment: datetime) -> float:
        span = (self.end - self.start).total_seconds()
        share = (moment - self.start).total_seconds() / span
        return self.left + share * (self.width - self.left - self.right)

    def y(self, value: float) -> float:
        share = (value - self.low) / (self.high - self.low)
        return self.height - self.bottom - share * (self.height - self.top - self.bottom)

    def inside(self, moment: datetime) -> bool:
        return self.start <= moment <= self.end

    def points(self, times, values) -> list[tuple[float, float]]:
        return [
            (self.x(parse(t)), self.y(v))
            for t, v in zip(times, values)
            if v is not None and self.inside(parse(t))
        ]

    def grid(self, ticks: list[datetime], levels: list[int]) -> None:
        for level in levels:
            y = self.y(level)
            self.parts.append(f'<line x1="{self.left}" x2="{self.width - self.right}" y1="{y:.1f}" y2="{y:.1f}" class="grid"/>')
            self.parts.append(f'<text x="{self.left - 6}" y="{y + 4:.1f}" class="axis" text-anchor="end">{level}</text>')
        for tick in ticks:
            x = self.x(tick)
            # The first and last labels hug the plot edges so they are not cut off on a narrow screen.
            anchor = "start" if tick == self.start else "end" if tick == self.end else "middle"
            x = self.left if anchor == "start" else self.width - self.right if anchor == "end" else x
            self.parts.append(f'<text x="{x:.1f}" y="{self.height - 10}" class="axis" text-anchor="{anchor}">{clock(tick)}</text>')

    def target_range(self) -> None:
        """The green range from 70 to 180 mg/dL, as on the dashboard charts."""
        top, bottom = self.y(180), self.y(70)
        self.parts.append(f'<rect x="{self.left}" y="{top:.1f}" width="{self.width - self.left - self.right}" height="{bottom - top:.1f}" class="target"/>')

    def low_line(self, label_at_left: bool = False) -> None:
        y = self.y(70)
        self.parts.append(f'<line x1="{self.left}" x2="{self.width - self.right}" y1="{y:.1f}" y2="{y:.1f}" class="low"/>')
        if label_at_left:
            self.parts.append(f'<text x="{self.left + 4}" y="{y + 17:.1f}" class="low-label">70 mg/dL: low</text>')
        else:
            self.parts.append(f'<text x="{self.width - self.right}" y="{y + 17:.1f}" class="low-label" text-anchor="end">70 mg/dL: low</text>')

    def band(self, times, lower, upper, css_class: str) -> None:
        top = self.points(times, upper)
        bottom = self.points(times, lower)
        if not top:
            return
        outline = top + list(reversed(bottom))
        path = " ".join(f"{x:.1f},{y:.1f}" for x, y in outline)
        self.parts.append(f'<polygon points="{path}" class="{css_class}"/>')

    def line(self, times, values, css_class: str) -> None:
        pts = self.points(times, values)
        path = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
        self.parts.append(f'<polyline points="{path}" class="{css_class}"/>')

    def raw(self, svg: str) -> None:
        self.parts.append(svg)

    def svg(self, label: str) -> str:
        body = "\n".join(self.parts)
        return (
            f'<svg class="chart" viewBox="0 0 {self.width} {self.height}" role="img" aria-label="{esc(label)}">'
            f"{body}</svg>"
        )


def dot(x: float, y: float, css_class: str, r: float = 5) -> str:
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" class="{css_class}"/>'


def label(x: float, y: float, text: str, css_class: str, anchor: str = "middle") -> str:
    return f'<text x="{x:.1f}" y="{y:.1f}" class="{css_class}" text-anchor="{anchor}">{esc(text)}</text>'


def plans_chart(compare: dict) -> str:
    plan_a, plan_b = compare["plan_a"], compare["plan_b"]
    fast = plan_a["markers"]["fast"]
    start, end = parse(fast["start"]), parse(fast["end"])
    chart = Chart(start, end, 50, 250)
    ticks = [start, start + timedelta(hours=8), start + timedelta(hours=16), end]
    chart.target_range()
    chart.grid(ticks, [70, 180, 250])
    chart.low_line()
    curve_a, curve_b = plan_a["curve"], plan_b["curve"]
    chart.band(curve_a["times"], curve_a["p10"], curve_a["p90"], "band-a")
    chart.band(curve_b["times"], curve_b["p10"], curve_b["p90"], "band-b")
    chart.line(curve_a["times"], curve_a["p50"], "line-a")
    chart.line(curve_b["times"], curve_b["p50"], "line-b")
    for plan, css, offset in ((plan_a, "dot-a", 18), (plan_b, "dot-b", -10)):
        summary = plan["summary"]
        moment = parse(summary["lowest_glucose_time"])
        x, y = chart.x(moment), chart.y(summary["lowest_glucose_mg_dl"])
        chart.raw(dot(x, y, css, 4.5))
        chart.raw(label(x, y + offset, f'{summary["lowest_glucose_mg_dl"]:.0f}', css.replace("dot", "val")))
    return chart.svg("Ramesh's glucose during the fast under Plan A and Plan B, simulated by the twin.")


def monitor_chart(at_alert: dict, after: dict) -> str:
    alert_time = parse(at_alert["time"])
    start = alert_time.replace(hour=8, minute=0)
    end = alert_time.replace(hour=13, minute=0)
    chart = Chart(start, end, 50, 200)
    chart.target_range()
    chart.grid([start + timedelta(hours=h) for h in (0, 2, 4)], [70, 100, 150, 200])
    chart.low_line(label_at_left=True)
    forecast = at_alert["forecast"]
    chart.band(forecast["times"], forecast["p10"], forecast["p90"], "band-f")
    chart.line(forecast["times"], forecast["p50"], "line-f")
    glucose = at_alert["glucose"]
    chart.line(glucose["times"], glucose["values"], "line-g")
    x = chart.x(alert_time)
    chart.raw(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{chart.top}" y2="{chart.height - chart.bottom}" class="alert-line"/>')
    chart.raw(label(x - 4, chart.top + 12, f"Warning, {clock(alert_time)}", "alert-label", "end"))

    later = [
        (t, v)
        for t, v in zip(after["glucose"]["times"], after["glucose"]["values"])
        if v is not None and parse(t) > alert_time
    ]
    first_low = next((t, v) for t, v in later if v < 70)
    shown = "".join(dot(chart.x(parse(t)), chart.y(v), "dot-after", 2.6) for t, v in later if chart.inside(parse(t)))
    lx, ly = chart.x(parse(first_low[0])), chart.y(first_low[1])
    shown += dot(lx, ly, "dot-low", 5)
    # The callout sits in the empty space above the forecast, clear of the axis labels and the 70 mg/dL line.
    callout = ("First low reading:", f"{first_low[1]:.1f} mg/dL", f"at {clock(parse(first_low[0]))}")
    for row, text in enumerate(callout):
        shown += label(chart.width - chart.right, chart.y(150) + 18 * row, text, "low-callout", "end")
    chart.raw(f'<g id="after" class="after">{shown}</g>')
    return chart.svg("Ramesh's glucose readings until 10:50 am with the forecast, and the readings that followed.")


def medicine_changes(compare: dict) -> list[str]:
    """Sentences for each medicine whose dose or time differs between Plan A and Plan B."""
    before = compare["plan_a"]["markers"]["medicines"]
    after = compare["plan_b"]["markers"]["medicines"]
    if len(before) != len(after):
        raise SystemExit("Plan A and Plan B list a different number of medicines.")
    changes = []
    for old, new in zip(before, after):
        if old["name"] != new["name"]:
            raise SystemExit("Plan A and Plan B list the medicines in a different order.")
        if old["dose"] == new["dose"] and old["time"] == new["time"]:
            continue
        unit = new["unit"]
        changes.append(
            f'{esc(new["display_name"])}: {old["dose"]:g} {esc(unit)} at {clock(parse(old["time"]))} '
            f'becomes <strong>{new["dose"]:g} {esc(unit)} at {clock(parse(new["time"]))}</strong>'
        )
    return changes


def percent(chance: dict) -> str:
    # A chance such as 0.5% rounds to "0%", which reads as "no risk"; say "under 1%" instead.
    if chance["percent"] == 0 and chance["value"] > 0:
        return "under 1%"
    return f'{chance["percent"]}%'


def chance_cell(chance: dict) -> str:
    width = max(chance["value"] * 100, 1)
    return f'<td><b>{percent(chance)}</b><span class="bar" aria-hidden="true"><i style="width:{width:.0f}%"></i></span></td>'


def comparison_table(rows: list[tuple[str, str, str]]) -> str:
    """A table with one row for each result and one column for each plan. The cells are ready HTML."""
    body = "".join(f'<tr><th scope="row">{esc(name)}</th>{plan_a}{plan_b}</tr>' for name, plan_a, plan_b in rows)
    return (
        '<table class="compare"><thead><tr><td></td><th scope="col">Plan A</th><th scope="col">Plan B</th></tr></thead>'
        f"<tbody>{body}</tbody></table>"
    )


def lowest_cell(summary: dict) -> str:
    return f'<td><b>{summary["lowest_glucose_mg_dl"]:.0f}</b><span>mg/dL at {esc(summary["lowest_glucose_time_text"])}</span></td>'


def initials(name: str) -> str:
    return "".join(word[0] for word in name.split()[:2])


def build(api: Api) -> str:
    # A doctor can add local patients to the same API. They must never reach the public page.
    patients = [p for p in api.get("/patients") if p["source"] == "synthetic"]
    names = {p["patient_id"]: p for p in patients}
    ramesh, sunita = names[RAMESH], names[SUNITA]

    def compare(patient_id: str) -> dict:
        plan_a = api.get(f"/patients/{patient_id}/plans/default")
        saved = api.get(f"/patients/{patient_id}/plans")["plans"]
        if PLAN_B not in saved:
            raise SystemExit(f"{patient_id} has no saved Plan B. Restore approvals.finale.sqlite first.")
        return api.post(f"/patients/{patient_id}/compare", {"plan_a": plan_a, "plan_b": saved[PLAN_B]})

    r_compare, s_compare = compare(RAMESH), compare(SUNITA)
    at_alert = api.get(f"/patients/{RAMESH}/replay?at={ALERT_AT}")
    after = api.get(f"/patients/{RAMESH}/replay?at={AFTER_AT}")
    if not at_alert["alert"]:
        raise SystemExit(f"The monitor shows no warning at {ALERT_AT}.")
    s_plan = api.get(f"/patients/{SUNITA}/plans")["plans"][PLAN_B]
    if s_plan["status"] != "approved":
        raise SystemExit("Sunita's Plan B is not approved. Restore approvals.finale.sqlite first.")
    plan_en = plan_main(api.get(f"/patients/{SUNITA}/plans/{PLAN_B}/document?lang=en"))
    plan_hi = plan_main(api.get(f"/patients/{SUNITA}/plans/{PLAN_B}/document?lang=hi"))

    ra, rb = r_compare["plan_a"]["summary"], r_compare["plan_b"]["summary"]
    sa, sb = s_compare["plan_a"]["summary"], s_compare["plan_b"]["summary"]
    r_changes = medicine_changes(r_compare)
    s_changes = medicine_changes(s_compare)
    caution = s_compare["plan_a"]["dehydration_caution"]

    later = [
        (t, v)
        for t, v in zip(after["glucose"]["times"], after["glucose"]["values"])
        if v is not None and parse(t) > parse(at_alert["time"])
    ]
    first_low_time = parse(next(t for t, v in later if v < 70))
    alert_time = parse(at_alert["time"])
    lead_minutes = int((first_low_time - alert_time).total_seconds() // 60)

    rows = []
    listed = [p for p in patients if p["patient_id"] not in LIVES_ALONE]
    for p in listed:
        status = {"approved": "Approved", "draft": "Draft", "not_started": "Not started"}.get(p["plan_status"], p["plan_status"])
        rows.append(
            f'<li class="person"><span class="avatar" aria-hidden="true">{esc(initials(p["name"]))}</span>'
            f'<div><span class="name">{esc(p["name"])}, Age {p["age"]}</span>'
            f'<span class="muted small">{esc(p["fast"])}, {esc(p["fast_date_text"])}</span></div>'
            f'<div class="chance"><b>{percent(p["chance_of_low_during_fast"])}</b><span class="muted small">chance of low</span></div>'
            f'<span class="status">Plan status: {status}</span></li>'
        )

    reasons = "".join(
        f'<li><span data-lang-block="en">{esc(r["en"])}</span><span data-lang-block="hi" lang="hi" hidden>{esc(r["hi"])}</span></li>'
        for r in at_alert["reasons"]
    )
    evidence = "".join(
        f'<li><b>{esc(v)}</b><span>{esc(t)}</span><span class="muted small">{esc(d)}</span></li>'
        for v, t, d in EVIDENCE
    )
    caution_html = ""
    if caution:
        caution_html = (
            f'<div class="caution"><strong>{esc(caution["title"])}.</strong> {esc(caution["message"])} '
            f'<span class="muted">{" ".join(esc(r) for r in caution["reasons"])}</span></div>'
        )

    approved_on = parse(s_plan["approved_on"])
    approved_text = f"Approved by Dr {s_plan['approved_by']} on {approved_on.day} {approved_on:%B %Y}"

    return PAGE.format(
        css=CSS,
        script=SCRIPT,
        logo=LOGO,
        repo=REPO,
        patient_rows="".join(rows),
        ramesh_name=esc(ramesh["name"]),
        ramesh_age=ramesh["age"],
        ramesh_fast=esc(ramesh["fast"]),
        ramesh_date=esc(ramesh["fast_date_text"]),
        r_change="".join(f"<li>{c}</li>" for c in r_changes),
        plans_chart=plans_chart(r_compare),
        r_table=comparison_table(
            [
                ("Predicted lowest glucose", lowest_cell(ra), lowest_cell(rb)),
                ("Chance of low blood sugar", chance_cell(ra["chance_of_low_during_fast"]), chance_cell(rb["chance_of_low_during_fast"])),
            ]
        ),
        alert_time=clock(alert_time),
        alert_chance=percent(at_alert["chance_of_low_next_60_min"]),
        alert_word=esc(at_alert["chance_of_low_next_60_min"]["word"].lower()),
        reasons=reasons,
        monitor_chart=monitor_chart(at_alert, after),
        low_time=clock(first_low_time),
        lead=lead_minutes,
        sunita_name=esc(sunita["name"]),
        sunita_fast=esc(sunita["fast"]),
        s_change="".join(f"<li>{c}</li>" for c in s_changes),
        s_table=comparison_table(
            [
                ("Chance of low blood sugar during the fast", chance_cell(sa["chance_of_low_during_fast"]), chance_cell(sb["chance_of_low_during_fast"])),
                ("Chance of high blood sugar after the fast", chance_cell(sa["chance_of_high_after_fast"]), chance_cell(sb["chance_of_high_after_fast"])),
            ]
        ),
        caution=caution_html,
        approved=esc(approved_text),
        plan_en=plan_en,
        plan_hi=plan_hi,
        evidence=evidence,
    )


CSS = """
@font-face { font-family: "Noto Sans"; font-weight: 400; font-display: swap; src: url("fonts/noto-sans-latin-400-normal.woff2") format("woff2"); }
@font-face { font-family: "Noto Sans"; font-weight: 600; font-display: swap; src: url("fonts/noto-sans-latin-600-normal.woff2") format("woff2"); }
@font-face { font-family: "Noto Sans Devanagari"; font-weight: 400; font-display: swap; src: url("fonts/noto-sans-devanagari-devanagari-400-normal.woff2") format("woff2"); unicode-range: U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+25CC, U+A830-A839, U+A8E0-A8FF; }
@font-face { font-family: "Noto Sans Devanagari"; font-weight: 600; font-display: swap; src: url("fonts/noto-sans-devanagari-devanagari-600-normal.woff2") format("woff2"); unicode-range: U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+25CC, U+A830-A839, U+A8E0-A8FF; }
/* These colours are the same as in frontend/src/index.css and frontend/src/charts/theme.ts. */
:root {
  --frame: #0e3d43; --frame-end: #2b2a72; --on-frame: #d9ecec; --on-frame-accent: #7fd1d6;
  --panel: #f2f6f6; --card: #ffffff; --ink: #10272b; --muted: #4f6165; --line: #d5dfe0;
  --teal: #00646d; --teal-soft: #e2f0f1; --fast: #3730a3; --fast-soft: #eeedfb;
  --plan-a: #246bc2; --plan-b: #c84b18; --low: #a14a00; --alert: #b42318;
  color-scheme: light;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
body { margin: 0; isolation: isolate; background: var(--frame); color: var(--ink); font: 400 17px/1.55 "Noto Sans", "Noto Sans Devanagari", "Nirmala UI", system-ui, sans-serif; }
/* The picture is a layer that stays still behind the page, because a fixed background scrolls unevenly on phones. */
body::before { content: ""; position: fixed; inset: 0; z-index: -1; background: url("glucose-lines.svg") center / cover, linear-gradient(135deg, var(--frame) 0%, #13505a 40%, var(--frame-end) 100%); }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 20px; }
strong, h1, h2, h3, th { font-weight: 600; }
p { margin: 0 0 14px; max-width: 65ch; }
a { color: var(--teal); }
.muted { color: var(--muted); }
.small { font-size: 16px; }
:focus-visible { outline: 3px solid #1a8792; outline-offset: 3px; border-radius: 6px; }
.skip { position: absolute; left: 12px; top: -80px; z-index: 5; background: #fff; padding: 12px 18px; border-radius: 10px; }
.skip:focus { top: 12px; }

.hero { color: var(--on-frame); padding: 20px 0 32px; }
.brand { display: flex; align-items: center; gap: 8px; margin: 0; color: #fff; font-size: 20px; font-weight: 600; }
.brand svg { width: 26px; height: 26px; flex: none; }
.hero h1 { margin: 40px 0 16px; max-width: 14ch; color: #fff; font-size: 40px; line-height: 1.12; letter-spacing: -.02em; text-wrap: balance; }
.notice { display: flex; gap: 10px; margin: 24px 0 0; padding: 14px 16px; border: 1px solid rgba(217, 236, 236, .35); border-radius: 12px; background: rgba(14, 61, 67, .6); color: #fff; font-weight: 600; }
.notice svg { width: 22px; height: 22px; flex: none; margin-top: 2px; color: var(--on-frame-accent); }
.start { display: inline-flex; align-items: center; min-height: 48px; margin-top: 8px; padding: 0 22px; border-radius: 10px; background: #fff; color: var(--frame); font-weight: 600; text-decoration: none; transition: background-color .15s ease; }
.start:hover { background: var(--on-frame); }
.hero :focus-visible, nav :focus-visible, footer :focus-visible { outline-color: var(--on-frame-accent); }

nav { position: sticky; top: 0; z-index: 2; background: rgba(14, 61, 67, .96); border-block: 1px solid rgba(255, 255, 255, .1); }
nav ol { display: flex; gap: 4px; max-width: 1080px; margin: 0 auto; padding: 8px 16px; overflow-x: auto; list-style: none; scrollbar-width: none; }
nav a { display: flex; align-items: center; min-height: 44px; padding: 0 14px; border-radius: 9px; color: var(--on-frame); font-size: 16px; white-space: nowrap; text-decoration: none; transition: background-color .15s ease; }
nav a:hover { background: rgba(255, 255, 255, .1); }
nav a[aria-current] { background: #fff; color: var(--frame); font-weight: 600; }

main { max-width: 1080px; margin: 12px 8px 20px; padding: 0 16px; border-radius: 20px; background: var(--panel); box-shadow: 0 20px 60px rgba(0, 0, 0, .25); }
section { padding: 40px 0; scroll-margin-top: 62px; }
section + section { border-top: 1px solid var(--line); }
.step { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; color: var(--teal); font-weight: 600; }
.step b { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--teal); color: #fff; font-weight: 600; }
h2 { margin: 0 0 14px; font-size: 28px; line-height: 1.2; letter-spacing: -.012em; text-wrap: balance; }
section > div { min-width: 0; }
.card { padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.stack { display: grid; gap: 14px; margin-top: 20px; }
.stack > * { margin: 0; min-width: 0; }

.people { display: grid; margin: 20px 0 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.person { display: grid; grid-template-columns: 44px 1fr auto; gap: 2px 12px; align-items: center; padding: 16px; }
.person + .person { border-top: 1px solid var(--line); }
.avatar { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--teal-soft); color: var(--teal); font-size: 16px; font-weight: 600; }
.person .name { display: block; font-size: 18px; font-weight: 600; }
.person .chance { text-align: right; }
.person .chance b { display: block; font-size: 24px; line-height: 1.2; font-weight: 600; }
.status { grid-column: 2 / -1; color: var(--muted); font-size: 16px; }

.legend { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 0 0 8px; padding: 0; list-style: none; font-size: 16px; }
.legend li { display: flex; align-items: center; gap: 8px; }
.legend li::before { content: ""; width: 18px; height: 3px; border-radius: 2px; background: var(--key); }
.legend .key-a { --key: var(--plan-a); } .legend .key-b { --key: var(--plan-b); }
.legend .key-forecast::before { background: repeating-linear-gradient(90deg, var(--plan-a) 0 5px, transparent 5px 8px); }
.legend .key-after::before { width: 9px; height: 9px; border-radius: 50%; background: var(--plan-a); }
.legend .key-target::before { height: 14px; background: #e4f4e4; border: 1px solid #b5d8b5; }
.chart { display: block; width: 100%; height: auto; font-family: inherit; }
.chart .target { fill: rgba(12, 163, 12, .08); }
.chart .grid { stroke: #e1e8e8; }
.chart text { font-size: 15px; }
.chart .axis { fill: #52514e; }
.chart .low { stroke: var(--low); stroke-width: 1.5; stroke-dasharray: 5 4; }
.chart .low-label { fill: var(--low); font-weight: 600; }
.chart .band-a, .chart .band-f { fill: var(--plan-a); opacity: .14; } .chart .band-b { fill: var(--plan-b); opacity: .13; }
.chart polyline { fill: none; stroke-width: 2.4; stroke-linejoin: round; }
.chart .line-a, .chart .line-g, .chart .line-f { stroke: var(--plan-a); } .chart .line-b { stroke: var(--plan-b); }
.chart .line-f { stroke-dasharray: 5 4; }
.chart .dot-a, .chart .dot-b, .chart .dot-low { stroke: #fff; stroke-width: 2; }
.chart .dot-a, .chart .dot-after { fill: var(--plan-a); } .chart .dot-b { fill: var(--plan-b); } .chart .dot-low { fill: var(--low); }
.chart .val-a { fill: var(--plan-a); font-weight: 600; } .chart .val-b { fill: var(--plan-b); font-weight: 600; }
.chart .alert-line { stroke: var(--alert); stroke-width: 2; }
.chart .alert-label { fill: var(--alert); font-weight: 600; }
.chart .low-callout { fill: var(--low); font-weight: 600; }
.chart .after { opacity: 0; transition: opacity .3s ease; } .chart .after.shown { opacity: 1; }

.compare { width: 100%; border-collapse: collapse; }
.compare th, .compare td { padding: 12px 8px; text-align: left; vertical-align: top; }
.compare thead th { padding-top: 0; }
.compare thead th:nth-child(2) { color: var(--plan-a); } .compare thead th:nth-child(3) { color: var(--plan-b); }
.compare tbody tr { border-top: 1px solid var(--line); }
.compare tbody th { width: 38%; padding-left: 0; color: var(--muted); font-size: 16px; font-weight: 400; }
.compare td b { display: block; font-size: 22px; line-height: 1.25; font-weight: 600; }
.compare td span { color: var(--muted); font-size: 16px; }
.bar { display: block; height: 6px; margin-top: 6px; border-radius: 3px; background: #e4ebeb; overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 3px; background: var(--plan-a); }
td:nth-child(3) .bar i { background: var(--plan-b); }
.changes { margin: 0 0 14px; padding: 0; list-style: none; }
.changes li { margin-top: 8px; padding: 12px 16px; border-radius: 10px; background: var(--teal-soft); }

.alert { padding: 18px; border: 2px solid var(--alert); border-radius: 14px; background: #fff5f4; }
.alert .title { margin: 0 0 12px; color: var(--alert); font-size: 18px; font-weight: 600; }
.alert .title b { display: block; font-size: 32px; line-height: 1.15; }
.alert ol { margin: 14px 0 0; padding-left: 22px; } .alert li { margin: 6px 0; }
.switch { display: inline-flex; gap: 4px; padding: 4px; border-radius: 12px; background: #dfe8e8; }
button { min-height: 44px; padding: 0 18px; border: 0; border-radius: 9px; background: transparent; color: var(--ink); font-family: inherit; font-size: 16px; font-weight: 600; line-height: 1.2; cursor: pointer; transition: background-color .15s ease, transform .15s ease; }
.switch button[aria-pressed="true"] { background: #fff; box-shadow: 0 1px 3px rgba(16, 39, 43, .2); }
.switch button[aria-pressed="false"]:hover { background: rgba(255, 255, 255, .5); }
.main-button { width: 100%; min-height: 50px; background: var(--teal); color: #fff; } .main-button:hover { background: #005059; }
button:active { transform: scale(.98); }
.reveal { display: none !important; } .reveal.shown { display: block !important; } li.reveal.shown { display: flex !important; }
.outcome { padding: 14px 16px; border-radius: 12px; background: #fdf1e3; color: #6b3200; }
.caution { padding: 14px 16px; border: 1px solid #f0cf7a; border-radius: 12px; background: #fffaeb; }

.tray { padding: 16px 8px; border-radius: 16px; background: #d9dfe0; }
.plan { max-width: 794px; margin: 0 auto; padding: 22px 18px; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .14), 0 10px 30px rgba(0, 0, 0, .08); }
.plan h1 { margin: 0 0 4px; font-size: 23px; line-height: 1.3; }
.plan h2 { margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 1px solid var(--line); font-size: 18px; letter-spacing: 0; }
.plan section { padding: 0; } .plan .patient { font-weight: 600; }
.plan .rule { margin: 14px 0; padding: 12px 14px; border: 2px solid var(--alert); border-radius: 8px; background: #fff5f4; font-weight: 600; }
.plan .rule-title { display: block; color: var(--alert); }
.plan .fast { margin: 16px 0; padding: 12px 14px 2px; border: 0; border-left: 5px solid var(--fast); background: var(--fast-soft); }
.plan .fast h2 { margin-top: 0; border-color: #c7c4ef; color: var(--fast); }
.plan .approval { padding: 10px 12px; border: 1px solid #0b6b3a; border-radius: 8px; font-weight: 600; }
.plan .note { color: var(--muted); font-size: 16px; } .plan ul { padding-left: 22px; } .plan .time { font-weight: 600; white-space: nowrap; }

.facts { margin: 0; padding: 0; list-style: none; }
.facts li { padding: 14px 0; } .facts li + li { border-top: 1px solid var(--line); }
.evidence { display: grid; gap: 0 32px; margin: 20px 0; padding: 0; list-style: none; }
.evidence li { padding: 18px 0; border-top: 1px solid var(--line); }
.evidence b { display: block; color: var(--teal); font-size: 28px; line-height: 1.2; }
.evidence span { display: block; margin-top: 4px; }
footer { padding: 16px 0 40px; color: var(--on-frame); } footer a { color: var(--on-frame-accent); }

@media (max-width: 479px) { .avatar { display: none; } .person { grid-template-columns: 1fr auto; } .person .name { font-size: 17px; } .status { grid-column: 1 / -1; } }
@media (min-width: 640px) { .chart text { font-size: 9px; } .evidence { grid-template-columns: 1fr 1fr; } .tray { padding: 28px; } .plan { padding: 44px 48px; } .main-button { width: auto; justify-self: start; } }
@media (min-width: 900px) {
  .hero { padding: 24px 0 56px; } .hero h1 { margin-top: 64px; font-size: 60px; }
  .hero .columns { display: grid; grid-template-columns: 1.15fr 1fr; gap: 56px; align-items: end; }
  main { margin: 20px auto; padding: 0 48px; border-radius: 24px; } section { padding: 64px 0; } h2 { font-size: 36px; }
  .split { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 48px; align-items: start; }
  .split > .stack, .split > .people { margin-top: 0; }
  .card { padding: 24px; } .chart text { font-size: 11px; }
}
@media (min-width: 1100px) { main { width: 1080px; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } html { scroll-behavior: auto; } }
"""

SCRIPT = """
document.querySelectorAll("[data-reveal]").forEach(function (button) {
  button.addEventListener("click", function () {
    var shown = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(shown));
    button.textContent = shown ? button.dataset.hideText : button.dataset.showText;
    document.querySelectorAll(button.dataset.reveal).forEach(function (el) { el.classList.toggle("shown", shown); });
  });
});
document.querySelectorAll("[data-lang-group]").forEach(function (group) {
  group.querySelectorAll("button[data-lang]").forEach(function (button) {
    button.addEventListener("click", function () {
      var lang = button.dataset.lang;
      group.querySelectorAll("button[data-lang]").forEach(function (b) { b.setAttribute("aria-pressed", String(b === button)); });
      document.querySelectorAll(group.dataset.langGroup).forEach(function (scope) {
        scope.querySelectorAll("[data-lang-block]").forEach(function (el) {
          el.hidden = el.dataset.langBlock !== lang;
        });
      });
    });
  });
});
var stepLinks = document.querySelectorAll("nav a");
function markCurrentStep() {
  var current = null;
  stepLinks.forEach(function (link) {
    if (document.querySelector(link.hash).getBoundingClientRect().top < window.innerHeight * 0.4) current = link;
  });
  if (!current) stepLinks[0].closest("ol").scrollLeft = 0;
  stepLinks.forEach(function (link) {
    if (link === current && !link.hasAttribute("aria-current")) {
      link.setAttribute("aria-current", "step");
      var list = link.closest("ol");
      list.scrollLeft = link.offsetLeft - list.offsetLeft - (list.clientWidth - link.offsetWidth) / 2;
    } else if (link !== current) {
      link.removeAttribute("aria-current");
    }
  });
}
window.addEventListener("scroll", markCurrentStep, { passive: true });
markCurrentStep();
"""

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rozmarra: a guided demo run</title>
<meta name="description" content="A research demo of the Rozmarra prototype with synthetic patients. Rozmarra is a digital twin for adults with Type 2 Diabetes who keep religious fasts, tested on past records and synthetic data. It is not for the care of any person.">
<meta name="theme-color" content="#0e3d43">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230e3d43'/%3E%3Cpath transform='translate(4 4)' d='{logo}' fill='none' stroke='%237fd1d6' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<link rel="preload" href="fonts/noto-sans-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>{css}</style>
</head>
<body>
<a class="skip" href="#list">Skip to step 1</a>
<header class="hero"><div class="wrap">
<p class="brand"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#7fd1d6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="{logo}"/></svg>Rozmarra</p>
<div class="columns">
<div>
<h1>Follow one guided run of the prototype</h1>
<a class="start" href="#list">Start with the doctor's list</a>
</div>
<div>
<p class="notice" role="note"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg><span>Research demo with synthetic patients. Not for the care of any person.</span></p>
<p style="margin-top:20px">Rozmarra is a research prototype of a digital twin for adults with Type 2 Diabetes who keep a religious fast. The team tests it on past records and synthetic data. This page walks through one run of the prototype, in five steps. Every patient on this page is synthetic.</p>
<p style="margin:0">Built for the Digital Twin Challenge 2026. The organiser has not endorsed this work.</p>
</div>
</div>
</div></header>

<nav aria-label="Steps"><ol>
<li><a href="#list">1. The list</a></li>
<li><a href="#plans">2. Before the fast</a></li>
<li><a href="#monitor">3. A replayed fast</a></li>
<li><a href="#tradeoff">4. A trade-off</a></li>
<li><a href="#plan">5. The draft plan</a></li>
<li><a href="#evidence">The evidence</a></li>
</ol></nav>

<main>
<section id="list" class="split">
<div>
<p class="step"><b>1</b>The doctor's list</p>
<h2>Dr Ananya sees who needs her first.</h2>
<p>Dr Ananya is a fictional doctor. The prototype sorts her synthetic patients by the estimated chance of low blood sugar during the fast, so Ramesh is at the top.</p>
</div>
<ul class="people">{patient_rows}</ul>
</section>

<section id="plans" class="split">
<div>
<p class="step"><b>2</b>Before the fast</p>
<h2>The doctor tests a plan on Ramesh's twin.</h2>
<p>{ramesh_name}, Age {ramesh_age}, keeps the {ramesh_fast} fast on {ramesh_date}. Plan A keeps his usual medicines. In Plan B, Dr Ananya changes one dose:</p>
<ul class="changes">{r_change}</ul>
<p><strong>Rozmarra does not choose the dose.</strong> It shows what each plan may do, and the doctor decides.</p>
</div>
<div class="stack">
<div class="card">
<ul class="legend"><li class="key-a">Plan A: usual dose</li><li class="key-b">Plan B: changed dose</li><li class="key-target">Target range, 70 to 180 mg/dL</li></ul>
{plans_chart}
<p class="muted small" style="margin:10px 0 0">The lines show the twin's middle estimate in mg/dL. The shaded bands show the range from the 10th to the 90th percentile.</p>
</div>
<div class="card">{r_table}</div>
</div>
</section>

<section id="monitor" class="split">
<div>
<p class="step"><b>3</b>A replayed fast</p>
<h2>At {alert_time}, the replay shows a warning.</h2>
<p>The replay steps through Ramesh's recorded synthetic fasting day. At each five-minute step, the model uses only the readings recorded up to that moment.</p>
<div class="alert" id="reasons">
<p class="title"><b>{alert_chance}</b> chance of low blood sugar in the next 60 minutes ({alert_word}).</p>
<div class="switch" role="group" aria-label="Language of the reasons" data-lang-group="#reasons"><button type="button" data-lang="en" aria-pressed="true">English</button><button type="button" data-lang="hi" lang="hi" aria-pressed="false">हिन्दी</button></div>
<ol>{reasons}</ol>
</div>
</div>
<div class="stack">
<div class="card">
<ul class="legend"><li class="key-a">Readings until {alert_time}</li><li class="key-forecast">Forecast</li><li class="key-after reveal" id="after-key">Readings after the warning</li></ul>
{monitor_chart}
</div>
<button type="button" class="main-button" data-reveal="#after, #outcome, #after-key" aria-expanded="false" data-show-text="Show what happened next" data-hide-text="Hide what happened next">Show what happened next</button>
<div role="status"><p class="outcome reveal" id="outcome" style="margin:0">In the recorded synthetic day, his glucose fell below 70 mg/dL at <strong>{low_time}</strong>, {lead} minutes after the warning.</p></div>
</div>
</section>

<section id="tradeoff" class="split">
<div>
<p class="step"><b>4</b>Adjusting non-sulfonylurea medicines</p>
<h2>Sunita fasts without food or water.</h2>
<p>{sunita_name} keeps {sunita_fast}. Dr Ananya tests Plan B, which moves dapagliflozin to after the fast (with water) and morning metformin to sargi (with food), leaving glimepiride unchanged:</p>
<ul class="changes">{s_change}</ul>
</div>
<div class="stack">
<div class="card">{s_table}</div>
<p><strong>Rozmarra compares both risks without changing the sulfonylurea dose,</strong> because the twin refuses comparisons that differ only in a sulfonylurea dose. Both numbers are estimates for a synthetic patient.</p>
{caution}
</div>
</section>

<section id="plan">
<p class="step"><b>5</b>The draft plan</p>
<h2>After approval, the prototype prints a draft plan.</h2>
<p>The plan comes from fixed, written templates in English and Hindi. No clinician has reviewed these templates, and they are drafts for synthetic patients only. The rule to break the fast comes first. {approved}.</p>
<div class="switch" role="group" aria-label="Language of the plan" data-lang-group="#plans-doc"><button type="button" data-lang="en" aria-pressed="true">English</button><button type="button" data-lang="hi" lang="hi" aria-pressed="false">हिन्दी</button></div>
<div id="plans-doc" class="tray" style="margin-top:14px">
<div class="plan" data-lang-block="en" lang="en">{plan_en}</div>
<div class="plan" data-lang-block="hi" lang="hi" hidden>{plan_hi}</div>
</div>
</section>

<section id="safe" class="split">
<h2>What the prototype does not do.</h2>
<ul class="facts">
<li>Every sentence a patient reads comes from fixed, written templates. Rozmarra does not use AI to write medical advice.</li>
<li>Rozmarra never changes a medicine on its own.</li>
<li>Rozmarra never judges the decision to fast.</li>
</ul>
</section>

<section id="evidence">
<h2>How well did the model predict low blood sugar in the tests so far?</h2>
<ul class="evidence">{evidence}</ul>
<p class="muted">“95 in 100” means that, when the model compared an hour that ended in low blood sugar with one that did not, it gave the risky hour the higher chance 95 times in 100. Random guessing would get 50. It is not accuracy. Technical measures: AUROC 0.946 on real data and 0.973 on synthetic fasting episodes.</p>
<p class="muted">Rozmarra is a research prototype tested on past records and synthetic data. It is not a medical device, it is not for the care of any person, and no clinician has reviewed its medical content.</p>
</section>
</main>

<footer><div class="wrap">
<p><strong>Team NOT_SOMEONE_IMPORTANT</strong>, IIT (ISM) Dhanbad: Shivansh Gautam, Aman Soni and Divy Sharma.</p>
<p>The code, the model card and the data card are on GitHub: <a href="{repo}">github.com/lucifer-135/Rozmarra</a>.</p>
<p>Rozmarra (<span lang="hi">रोज़मर्रा</span>) means “everyday”.</p>
</div></footer>
<script>{script}</script>
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", default="http://127.0.0.1:8000/api", help="The base URL of the running Rozmarra API.")
    args = parser.parse_args()
    page = build(Api(args.api))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(page, encoding="utf-8", newline="\n")
    shutil.copyfile(FRAME_PICTURE, OUT.parent / FRAME_PICTURE.name)
    print(f"Wrote {OUT.relative_to(ROOT)} ({len(page.encode('utf-8')) // 1024} KB)")


if __name__ == "__main__":
    main()
