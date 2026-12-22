# Rozmarra

> **Status: version 3 of the idea.** Rozmarra is now a research prototype that the team tests on past records and synthetic data. It is not for the care of any person, and it gives no output to any patient or clinician for care. The research question and the six planned tests are in [docs/research_plan.md](docs/research_plan.md). The dashboard, the replay of a fasting day and the printed plan stay in the repository only as a demonstration with synthetic patients.
>
> **Real-data results recomputed.** On 8 December 2026, the team found and fixed a leak in which real-data forecasts used meals and doses recorded after the forecast time, and all real-data numbers in Section 9 were recomputed without it.
>
> **First research tests.** On 9 December 2026, the exploratory test G2 on the open data failed: the twin did not add a measurable gain over the glucose readings alone. G1 and G3 were not testable on the open data. A second run after the version 3.2 changes also failed G2, so work on the twin has stopped. The simulator stays as a planning aid with its limits stated. The results are in [docs/research_plan.md](docs/research_plan.md).

Rozmarra is a research prototype of a digital twin for adults with Type 2 Diabetes who keep religious fasts in India. The team tests it on past records and synthetic data, and it is not for the care of any person.

**Full title of the challenge entry:** Rozmarra: A Digital Twin That Predicts Low and High Blood Sugar During Religious Fasting for People with Type 2 Diabetes in India

Rozmarra (रोज़मर्रा) is a Hindi and Urdu word that means "everyday". The name reflects the aim of the project: safe fasting should be a normal, everyday part of diabetes care for people of every faith.

> **Safety notice.** Rozmarra is a research prototype. It is not a certified medical device, and it must not be used for the care of any person or to make decisions about real patients.

## Contents

- [1. Team](#1-team)
- [2. Demonstration Video](#2-demonstration-video)
- [3. Problem statement and healthcare use case](#3-problem-statement-and-healthcare-use-case)
- [4. What Rozmarra does](#4-what-rozmarra-does)
- [5. Architecture](#5-architecture)
- [6. Technical stack and AI/ML model](#6-technical-stack-and-aiml-model)
- [7. Data sources and licences](#7-data-sources-and-licences)
- [8. How to run Rozmarra](#8-how-to-run-rozmarra)
   - [8.1 Requirements](#81-requirements)
   - [8.2 Setup and demo](#82-setup-and-demo)
   - [8.3 Command-line tool](#83-command-line-tool)
- [9. Results](#9-results)
- [10. Safety, ethics and limitations](#10-safety-ethics-and-limitations)
- [11. Licence](#11-licence)
- [12. Presentation](#12-presentation)
- [13. References and acknowledgements](#13-references-and-acknowledgements)

## 1. Team

| Item | Details |
|---|---|
| Team name | NOT_SOMEONE_IMPORTANT |
| College | Indian Institute of Technology (Indian School of Mines) Dhanbad |

| Member | Role | Main responsibilities |
|---|---|---|
| Shivansh Gautam | Team leader; lead for the digital twin and the prediction models | Shivansh leads the project and the overall design. Shivansh builds the physiology twin, trains and evaluates the prediction models, and presents the demonstration video. |
| Aman Soni | Lead for the data and the application | Aman builds the data loaders for the open datasets, the synthetic health records and fasting days, the API and the doctor dashboard. |
| Divy Sharma | Lead for documentation, testing and the presentation | Divy prepares the fasting templates, the architecture diagram, the presentation, the model card and the data card. Divy also tests the demo on a fresh copy of the repository. |

## 2. Demonstration Video

[Watch the Demonstration Video](https://youtu.be/Al53Bok-EOY)

*For the best viewing experience, please watch in 1080p (Full HD).*

## 3. Problem statement and healthcare use case

**Chronic condition.** Rozmarra focuses on Type 2 Diabetes, and on one specific situation: religious fasting.

- The ICMR-INDIAB study estimated that 101 million people in India have diabetes and that 136 million people have prediabetes (The Lancet Diabetes & Endocrinology, 2023).
- A 2020 study of 300 adults with Type 2 Diabetes in North India found that 49% had fasted in the previous year. Only 1.35% had discussed their diet with a doctor or dietitian before fasting, and only about 4% had checked their glucose during their last fast.
- The EPIDIAR study of 12,243 people with diabetes in 13 countries found that severe low blood sugar needing hospital care was 7.5 times more common during Ramadan for people with Type 2 Diabetes than in other months.

Medicines such as sulfonylureas and insulin can cause low blood sugar when a person does not eat for many hours. Some fasts also do not allow water. The meal that breaks the fast is often large and rich in sugar, and it can cause high blood sugar in the hours that follow.

Doctors can use the IDF-DAR 2021 risk score to place a person into low, moderate or high fasting risk. The score is calculated once, so it cannot show when the risk is highest during the day, how a change in medicine may change the risk, or what is happening during the fast.

**Use case of the challenge prototype.** The prototype built for the challenge aimed to help a doctor in three ways. Version 3 of the idea drops these uses for any real person. The prototype now shows them only as a demonstration with synthetic patients:

1. **Before the fast,** the doctor tests a fasting plan on the synthetic patient's virtual twin and compares options, such as a lower medicine dose.
2. **During a replayed fast,** the prototype aimed to predict low blood sugar at least 60 minutes before it happens, and high blood sugar after the fast is broken at least 2 hours before it happens. These targets were measured on past records and synthetic fasting days only.
3. **After the doctor approves the plan,** the prototype prints a draft fasting plan for the synthetic patient in English or Hindi.

Rozmarra supports Navratri, Karva Chauth, Ekadashi, Nirjala Ekadashi, Ramadan, Jain upvas, Jain ekasana, Chhath Puja and custom fasts. Rozmarra never judges the decision to fast, and it never changes medicines by itself.

## 4. What Rozmarra does

The prototype dashboard is a demonstration with synthetic patients. A doctor can also add a made-up test patient on their own computer, and Rozmarra stores that patient only in the folder `data/local/`, which git ignores. It has a home page and six screens. The home page explains what Rozmarra does, lists the patients with the highest predicted chance of low blood sugar, shows the order in which a doctor uses the screens, lists the fasts that Rozmarra knows and states what Rozmarra does not do.

1. **Patients who plan to fast.** The list shows each patient's fast and date, the IDF-DAR risk, the predicted chance of low blood sugar during the fast and the plan status (Not started, Draft or Approved). The patients added on this computer and the synthetic patients are shown in two groups, each sorted by the predicted chance. The doctor can search the list, filter it by plan status and sort it in another order, and can find a patient from any screen with Ctrl+K. When the IDF-DAR risk is high but the predicted chance is low, the list asks the doctor to review the patient. The "Add a patient" form starts empty, marks the required fields, shows how many required items remain in each section, and asks the doctor not to enter a real name, address, phone number or hospital number.
2. **Virtual patient.** The screen shows the health record summary, the usual medicines, the CYP2C9 marker, the IDF-DAR score with the points for each item, the last 14 days of glucose, heart rate, steps and sleep, and the quality of the twin's fit.
3. **Test a fasting plan.** The doctor edits two plans (the fasting template, times, meals, water, medicines and activity) and tests both on the virtual patient. One chart shows both plans with their uncertainty bands, and each plan can also show its own chart with the curve of an average patient with the same plan. The screen shows the chance of low blood sugar during the fast, the predicted lowest glucose and its time, the expected minutes below 70 mg/dL and the chance of high blood sugar after the fast. The screen shows the dehydration caution when it applies. The doctor approves one plan with their name, and the approval shows the text "Approved by Dr [name] on [date]". In the demonstration, the approval accepts any typed name, so it does not show that a real doctor has approved anything.
4. **Replay of a synthetic fasting day.** The challenge prototype called this screen the live fasting monitor. Version 3 of the idea drops the monitor, and no live data reaches the screen. A time slider replays a recorded synthetic fasting day. At each moment, the screen shows the glucose readings so far, the forecast for the next 2 hours, the estimated chance of low glucose within the next 60 minutes, an alert timeline with the main reasons for each alert, and the heart rate, heart rate variability and steps. The replay uses only the data recorded up to that moment.
5. **Patient fasting plan.** After the doctor approves a plan in the demonstration, the prototype produces a printable draft plan for the synthetic patient in English or Hindi. No clinician has reviewed the plan templates. The plan opens in English, and the doctor can switch it to Hindi. The plan is written with the patient's own word for the fast, such as व्रत, उपवास or रोज़ा. The plan lists the times to check blood sugar, the rule for breaking the fast, the medicine changes that the doctor approved, advice on water and on the meal that breaks the fast, and the doctor's contact details. The screen also shows a short version for SMS or WhatsApp as a concept, without any medicine name or dose. Rozmarra does not send any messages.
6. **How Rozmarra makes predictions.** The screen explains the model card in plain language: the data, the tests, a comparison with simpler methods, and the limits. The full results and targets are in the model card.

The dashboard can switch between English and Hindi.

**What the build still contains.** The build still contains the replay screen, the patient plan printer and the "Approved by Dr [name]" workflow, although version 3 of the idea drops their use for any real person. They stay in the repository only as a demonstration with synthetic patients. The research release, started with `ROZMARRA_MODE=research`, hides the replay screen, the plan approval and the text message. The script `scripts/build_hospital_bundle.py` builds an offline bundle for the planned G5 analysis in `dist/hospital/`, which git ignores.

### Screenshots

The screenshots show the synthetic demo patients. They do not represent real people.

**Home page.** The home page states what Rozmarra does in one sentence and shows an illustration of one fasting day. Further down, it lists the patients who may need attention first, shows the order in which a doctor uses the screens and lists the fasts that Rozmarra knows. Longer explanations on every screen stay folded under "Learn more".

![The home page shows the title "Test a fasting plan on a virtual patient before the fast begins", one sentence about Rozmarra, two buttons and an illustration of one fasting day with the fasting window in indigo and an alert before the low range.](docs/images/screen0_home.png)

**Screen 1. Patients who plan to fast.** The list sorts the four demo patients by the predicted chance of low blood sugar during the fast.

![Screen 1 shows the list of the four synthetic patients, sorted by the chance of low blood sugar shown next to each name, with their fast, IDF-DAR risk, plan status and cautions.](docs/images/screen1_patients.png)

**Screen 2. Virtual patient.** The screen shows what the twin knows about Sunita Sharma, Age 54, before Karva Chauth.

![Screen 2 shows the health record summary, the usual medicines and the CYP2C9 marker for Sunita Sharma. The last 14 days of glucose, heart rate, steps and sleep follow below.](docs/images/screen2_virtual_patient.png)

**Screen 3. Test a fasting plan.** The doctor compares Plan A, Sunita's usual medicines, with Plan B, which moves dapagliflozin to 8:30 pm (after the fast, with water) and morning metformin to 4:30 am (with sargi), keeping the glimepiride dose unchanged because the twin refuses comparisons that differ only in a sulfonylurea dose.

![Screen 3 shows the plan form and the results of the simulation: a summary in words and a table that compares Plan A and Plan B. The predicted lowest glucose is 112 mg/dL with Plan A and 120 mg/dL with Plan B. The chart of both plans and the dehydration caution follow below.](docs/images/screen3_simulator.png)

**Screen 4. Replay of a synthetic fasting day.** The replay of Ramesh Patel's synthetic Navratri fast shows the alert at 10:50 am, with the forecast for the next 2 hours and the three main reasons.

![Screen 4 shows the time slider at 10:50 am and the alert with an estimated chance of 9% (Moderate) and its three reasons. The glucose readings with the forecast and the alert timeline follow below.](docs/images/screen4_monitor.png)

**Screen 5. Patient fasting plan.** The approved Plan B for Sunita is shown in Hindi, with her own word for the fast, व्रत.

![Screen 5 shows the approval by Dr Ananya Rao and the printable patient fasting plan in Hindi, which starts with the rule for breaking the fast and the times of the fast.](docs/images/screen5_patient_plan_hindi.png)

**Screen 6. How Rozmarra makes predictions.** The screen explains the three layers, the data sources, how the team tested Rozmarra, a comparison with simpler methods and the limits.

![Screen 6 shows how Rozmarra makes its estimates in three layers and the table of data sources. The tests, the comparison with simpler methods and the limits follow below.](docs/images/screen6_model_card.png)

## 5. Architecture

```mermaid
flowchart LR
  subgraph Sources["Data sources"]
    S1["ShanghaiT2DM<br/>(real, open)"]
    S2["CGMacros<br/>(real, open)"]
    S4["Synthetic health records<br/>(FHIR R4)"]
    S5["Fasting templates<br/>(Navratri, Karva Chauth,<br/>Ekadashi, Ramadan, Jain)"]
  end
  subgraph Core["rozmarra Python package"]
    A["Data loading and<br/>harmonisation"]
    B["Physiology twin<br/>(glucose, insulin,<br/>meals, medicines)"]
    C["Synthetic fasting<br/>day generator"]
    D["Feature builder"]
    E["Prediction models<br/>(LightGBM)"]
    F["IDF-DAR score<br/>and safety rules"]
    G["Explanations<br/>(SHAP)"]
    H["Patient plan templates<br/>(English and Hindi)"]
  end
  subgraph Apps["Applications"]
    API["FastAPI service"]
    UI["Doctor dashboard<br/>(React)"]
    P["Printed patient plan"]
  end
  S1 --> A
  S2 --> A
  S4 --> A
  A --> B
  B --> C
  S5 --> C
  A --> D
  B --> D
  C --> D
  D --> E
  E --> G
  S4 --> F
  B --> API
  E --> API
  F --> API
  G --> API
  H --> API
  API --> UI
  UI --> P
```

The architecture diagram is available as a PDF: [`docs/architecture/architecture.pdf`](docs/architecture/architecture.pdf).

## 6. Technical stack and AI/ML model

| Layer | Tools |
|---|---|
| Data, models and API | Python 3.12, pandas, NumPy, SciPy, PyArrow, LightGBM, scikit-learn, SHAP, FastAPI and Typer |
| Health records | FHIR R4 JSON |
| Patient plans | Jinja2 templates in English and Hindi |
| Dashboard | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Apache ECharts, TanStack Query and i18next |
| Tests and checks | pytest, Ruff, Vitest and GitHub Actions |

Rozmarra uses three layers that work together:

1. **Physiology twin.** A personalised glucose and insulin model extends the Bergman minimal model with a two-compartment meal model and the effects of medicines that are common in India. These medicines include sulfonylureas, metformin, DPP-4 inhibitors, SGLT2 inhibitors, basal insulin and premixed insulin. The twin uses the CYP2C9 genotype to adjust how quickly the body clears sulfonylureas. The twin answers "what if" questions about a fasting plan.
2. **Prediction model.** LightGBM classifiers combine the twin's forecasts with CGM, wearable, health record and fasting information to estimate the chance of each adverse event. SHAP values turn the largest contributions into plain-language reasons.
3. **Clinical score and safety rules.** The IDF-DAR 2021 risk score and simple rules, such as a dehydration caution for long fasts without water, anchor Rozmarra in clinical practice.

The full design is in [`docs/techstack.md`](docs/techstack.md), and the requirements are in [`docs/prd.md`](docs/prd.md).

## 7. Data sources and licences

Rozmarra uses only open anonymised data and synthetic data. The repository does not contain any raw dataset. The download command fetches each dataset from its original source and checks every file against the publisher's checksum.

| Dataset | How Rozmarra uses it | Licence |
|---|---|---|
| ShanghaiT2DM (Scientific Data, 2023) | Fitting the twin's responses to meals and medicines, and testing predictions on real patients | The article uses CC BY 4.0. |
| CGMacros, version 1.0.0 (PhysioNet, 2025) | Fitting responses to meals and activity, and testing the fusion of CGM and smartwatch data | CC BY-NC-SA 4.0 |
| Synthetic health records | The static data stream for all virtual patients. The generator creates them from fixed distributions. | Apache License 2.0, released with the code |
| Synthetic cohort (virtual patients and synthetic fasting days), demo twins and demo fasting days, and the trained models | The fasting days for all virtual patients, the twins of the demo patients and the prediction models. These artefacts use twins fitted to CGMacros, so they derive from it. | CC BY-NC-SA 4.0 (non-commercial use only, with share-alike terms) |

Every synthetic record, chart and table in Rozmarra is labelled as synthetic.

## 8. How to run Rozmarra

### 8.1 Requirements

- Python 3.12, managed by [uv](https://docs.astral.sh/uv/)
- Node.js 22 or newer
- Git

On Windows, you can install the tools with these commands:

```powershell
winget install astral-sh.uv
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

uv installs Python 3.12 for the project automatically.

### 8.2 Setup and demo

First, please download the repository and open its folder:

```bash
git clone https://github.com/lucifer-135/Rozmarra.git
cd Rozmarra
```

You can also use **Code**, then **Download ZIP**, on the GitHub page and unzip the file.

On Windows, please run these commands in PowerShell from the repository folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
powershell -ExecutionPolicy Bypass -File scripts\run_demo.ps1
```

On macOS and Linux, please run these commands from the repository folder:

```bash
bash scripts/setup.sh
bash scripts/run_demo.sh
```

The dashboard then opens at http://localhost:5173, and the API documentation is at http://127.0.0.1:8000/docs.

### 8.3 Command-line tool

```powershell
cd backend
uv run rozmarra --help
uv run rozmarra data download    # Downloads the open datasets into data/raw (about 1 GB)
uv run rozmarra data prepare     # Converts them into the standard Parquet tables
uv run rozmarra ehr generate     # Creates synthetic health records as FHIR R4 Bundles
uv run rozmarra demo build       # Saves the synthetic demo patients and their draft plans
uv run rozmarra demo reset       # Removes the saved plans and approvals before a new demo
uv run rozmarra serve            # Starts the API at http://127.0.0.1:8000
uv run rozmarra check-language   # Checks the English text against the writing standard
uv run pytest                    # Runs the backend tests
```

To work on the dashboard, start the API as above, and then run these commands in a second window:

```powershell
cd frontend
npm install
npm run dev                      # Opens the dashboard at http://localhost:5173
npm run test                     # Runs the dashboard tests
```

## 9. Results

The team tested Rozmarra in two parts. No open dataset contains CGM data from Indian festival fasts, so the fasting results come from simulated fasting days. The full results, with all intervals and limits, are in [`docs/model_card.md`](docs/model_card.md), Sections 5 and 6.

> **Recomputed on 8 December 2026.** All real-data results in this table were recomputed after fixing a leak in which real-data forecasts used meals and doses recorded after the forecast time. Full details are in [`docs/model_card.md`](docs/model_card.md), Sections 5 and 6.

| Test | Result |
|---|---|
| Twin fit on 89 real patients | The median error in 12-hour windows on held-out days was 32.5 mg/dL. The median 2-hour forecast error was 32.8 mg/dL, against 38.8 mg/dL for the last glucose value. |
| Twin forecasts on the Parkes error grid for Type 2 Diabetes | 99.97% of 6,301 forecasts 30 minutes ahead fell in zones A and B. The target was 95% or more. The last glucose value also met this target, but more of the twin's forecasts fell in zone A (97.08% against 95.52%). |
| Low blood sugar 60 minutes ahead, real normal days (held-out days) | AUROC 0.946 (95% interval 0.926 to 0.965), AUPRC 0.230 (0.148 to 0.316). The target was 0.80 or higher. |
| Low blood sugar 60 minutes ahead, synthetic fasting days (100 test virtual patients) | AUROC 0.990 (0.984 to 0.994). 88% of events were detected in time, with 1.9 false alerts per patient per fasting day. The median warning was 25 minutes, which is shorter than the target of 30 minutes. |
| High blood sugar after the fast, synthetic fasting days | AUROC 0.958 (0.931 to 0.979) |
| High blood sugar after a real meal that follows a night without food (244 meals, model not retrained) | AUROC 0.750 (0.624 to 0.842). The glucose value 2 hours before the meal alone reached 0.865. |
| Whole-fast forecast of low blood sugar, before the fast | AUROC 0.973 (0.945 to 0.992), against 0.815 for the twin alone and 0.750 for the IDF-DAR score alone |

These results have important limits:

- The real data comes from normal days in China and the United States, not from fasting days in India.
- On synthetic data, the twin alone reached a higher AUPRC than the full model. The twin also generated the synthetic data, so this strength is partly circular.
- On real data, the full model has a slightly higher AUPRC than the model with CGM data only (0.230 against 0.215), but the intervals overlap widely, so the data does not show that the twin adds anything beyond the glucose readings.
- No alert rule met all three alert targets at once. A rule with fewer false alerts gave a shorter warning, and a rule with a longer warning gave more false alerts.

## 10. Safety, ethics and limitations

- Rozmarra is a research prototype that the team tests on past records and synthetic data. It is not for the care of any person. In the demonstration, the doctor makes and approves every decision for the synthetic patients.
- Every patient plan shows the rule for breaking the fast in a box near the top: the patient should break the fast if blood sugar is below 70 mg/dL or above 300 mg/dL, or if they feel unwell.
- The doctor must approve a plan before Rozmarra can print it. The times to check blood sugar follow fixed rules, which the model card describes.
- Patient plan text comes only from fixed templates. Rozmarra does not use AI to write medical advice. No clinician has reviewed the templates, and they are drafts for synthetic patients only.
- No doctor or pharmacist has reviewed the clinical content of this prototype. The thresholds, plan templates and medicine assumptions are based on the cited guidelines and studies.
- The real data comes from China and the United States, not from India. The simulated fasting data reflects the team's modelling assumptions.
- The IDF-DAR score was designed for Ramadan. Rozmarra applies it to other fasts as an approximation.
- Version 3 of the idea plans no product for the next 12 months. Any later clinical use would need a partner that holds a device licence, clinical studies with Indian patients and approval as a medical device, for example from the Central Drugs Standard Control Organisation (CDSCO).

## 11. Licence

The Rozmarra code is released under the [Apache License 2.0](LICENSE).

The open datasets keep their own licences. CGMacros uses the CC BY-NC-SA 4.0 licence. The synthetic cohort (the virtual patients and their synthetic fasting days), the demo twins and the demo fasting days, and the trained models derive from CGMacros, so they are released under CC BY-NC-SA 4.0, not under the Apache License 2.0. Anyone may use them for non-commercial purposes only, and must share any work built on them under the same terms.

## 12. Presentation

The presentation for the grand finale at the Reimagining and Reforming Healthcare in India Summit 2026 tells the story of one fasting day in 10 slides and 8 minutes. It covers the problem, a video of 2 minutes 14 seconds, the results, how Rozmarra fits care in India, the expected impact, the limits and what the team needs next. The video explains the digital twin and then walks through the real prototype with synthetic patients: the patient list, a plan tested before the fast, an alert with its reasons during the fast, a trade-off between two plans, and the printed plan in Hindi.

- PowerPoint, with the video on slide 5: [`docs/presentation/presentation.pptx`](docs/presentation/presentation.pptx)
- PDF, with a still frame instead of the video: [`docs/presentation/presentation.pdf`](docs/presentation/presentation.pdf)
- A guided demo run for phones, with the same synthetic patients: [lucifer-135.github.io/Rozmarra](https://lucifer-135.github.io/Rozmarra/). The QR code on the last slide opens it. The page is a static file, [`site/index.html`](site/index.html), built from the running API by [`scripts/build_demo_site.py`](scripts/build_demo_site.py), so every number on it comes from the prototype.

## 13. References and acknowledgements

1. Anjana RM, et al. Metabolic non-communicable disease health report of India: the ICMR-INDIAB national cross-sectional study (ICMR-INDIAB-17). The Lancet Diabetes & Endocrinology, 2023.
2. Gupta L, et al. Dietary practices during common religious fasts in people with type 2 diabetes mellitus among different religions in North India: a questionnaire-based study. US Endocrinology, 2020;16(1):36–40.
3. Salti I, et al. A population-based study of diabetes and its characteristics during the fasting month of Ramadan in 13 countries: results of the EPIDIAR study. Diabetes Care, 2004.
4. Hassanein M, et al. Diabetes and Ramadan: Practical Guidelines 2021. International Diabetes Federation and DAR International Alliance.
5. Zhao Q, et al. Chinese diabetes datasets for data-driven machine learning (ShanghaiT1DM and ShanghaiT2DM). Scientific Data, 2023;10:35. https://doi.org/10.6084/m9.figshare.c.6310860
6. CGMacros: a scientific dataset for personalized nutrition and diet monitoring. PhysioNet, version 1.0.0, 2025. https://physionet.org/content/cgmacros/
7. Goldberger A, et al. PhysioBank, PhysioToolkit, and PhysioNet: components of a new research resource for complex physiologic signals. Circulation, 2000.
8. Bergman RN, et al. Quantitative estimation of insulin sensitivity. American Journal of Physiology, 1979.
9. Dalla Man C, Rizza RA, Cobelli C. Meal simulation model of the glucose-insulin system. IEEE Transactions on Biomedical Engineering, 2007.
10. Roquemen-Echeverri V, Mosquera-Lopez C. T2DSim AI: Hybrid Neural Digital-Twin Framework for Type 2 Diabetes. https://github.com/mosqueralopez/T2DSim_AI
11. Giammarino F, et al. A machine learning model for week-ahead hypoglycemia prediction from continuous glucose monitoring data. Journal of Diabetes Science and Technology, 2024. https://github.com/flaviagiammarino/stanford-hypoglycemia-forecasting
12. Ainsworth BE, et al. 2011 Compendium of Physical Activities: a second update of codes and MET values. Medicine & Science in Sports & Exercise, 2011;43(8):1575–1581.

The full list of references is in [`docs/prd.md`](docs/prd.md), Section 24.
