# Rozmarra: Public Research Plan

This document is the public research plan of the Rozmarra team, version 3.2 of 9 December 2026. No doctor or pharmacist has reviewed this plan or any clinical text in it. Rozmarra is a research prototype, not for the care of any person, and not an approved medical device.

## Version 3.2 (9 December 2026): a revision after a failed exploratory test

On 9 December 2026, G2 failed on the open data, and under version 3.1 that failure would stop the work on the twin. The team has chosen to continue, which changes a rule after seeing a result. No principal investigator or clinician has agreed to the change yet, and readers should weigh every later twin result with that in mind.

The 9 December 2026 results on the open data are now treated as a pilot. They stay published as they are, and they will not be rerun to look for a better result with the same methods.

The twin work continues only through changes fixed before any new test: the state-update filter (item 6 in Section 3), the priors refitted inside each fold (item 3), a recurrent neural network comparator in G2 (item 7) and the kidney option tests (item 4). The next G1 and G2 runs on the open data stay exploratory, and only G6 on unopened fasting-day data can confirm the twin. Under a new stop rule, if G2 fails again after these changes, the twin work stops and the plan is not revised again for that reason.

## 1. The research question and what Rozmarra is now

**The question.** Can a physiology-based digital twin, fitted to a patient's own glucose data, predict the effect of a fasting plan better than the IDF-DAR guideline alone, for adults with Type 2 Diabetes in India?

**What Rozmarra is for the next 18 months.** Rozmarra is a research prototype, not for the care of any person, and not an approved medical device. Its stated intended purpose is research on past records only. It is not placed on the market, and no output informs care. All public materials will state this before G5. It is an open research tool, run by the student team under academic supervision, and it does not run a monitor. It will be used in only two ways:

1. on the open, anonymised datasets the team already holds;
2. inside a partner hospital, where hospital staff run a frozen offline release on de-identified CGM records from past fasts, with no patient contact. The team never sees record-level hospital data.

**Who is accountable.** There will be no new release and no approach to a hospital until a named faculty principal investigator accepts responsibility in writing.

**What decides the future.** Six pre-registered tests (Section 2). G1 to G3 on the open data are exploratory, because the team has already seen and analysed that data. G6 is the confirmatory test of the twin, on fasting-day data the team has not opened. If the twin fails, Rozmarra will state this in public and work on the twin will stop. If every test passes, the next step is a partnership with an organisation that already holds the licences and insurance for clinical software. The students will not become a device manufacturer themselves.

## 2. The six tests

**Registration.** Nothing will be registered on the Open Science Framework until a named faculty principal investigator and a named clinician sign the plan. Each test will then get a one-page analysis plan, timestamped before it runs, that states the data, the event definitions, the primary endpoint, the threshold, the minimum count and what happens on failure. The twin will not be refitted or retuned after a result is seen.

**Exploratory and confirmatory.** The team has already analysed the held-out open-data days (model card Sections 5.3 and 6.6), and the G1 band is being redefined after an earlier open-data result was seen. G1 to G3 on the open data are therefore exploratory: they can stop the twin, but they cannot confirm it. Only G6 can confirm it. Before any G6 data is accessed, the analysis code will be frozen and its hash timestamped on the Open Science Framework.

**Events** follow the international consensus definitions:

- level 1 low blood sugar is 15 minutes or more below 70 mg/dL;
- level 2 low blood sugar is 15 minutes or more below 54 mg/dL;
- level 3 low blood sugar is a severe event that needs another person's help, an emergency visit or an admission.

The first day of each sensor is excluded.

**Statistics.** All 95% intervals are two-sided and come from a bootstrap of 2,000 resamples that resamples people, not recording periods or readings. A test below its minimum count is reported as "not testable", and "not testable" never counts as a pass.

### G1. Is the twin's uncertainty honest? (exploratory on open data)

On held-out days, measure how often the day's lowest real reading falls inside the twin's 10th to 90th percentile band for the daily lowest value.

- **Pass, all of:**
  - coverage is between 72% and 88%, and its 95% interval lies within 70% to 90%;
  - the median band width is at most 50 mg/dL and no wider than the median width of an ARX quantile band;
  - the paired interval-score gain over a person-specific empirical band (the 10th to 90th percentile of the daily lowest value on that person's fitting days) has a lower 95% bound above zero.
- **Also reported:** coverage on days whose lowest reading is below 70 mg/dL, separately.
- **Minimum:** 250 held-out days from 60 people.
- **Method:**
  - folds are split by person;
  - the population priors are refitted inside each fold;
  - the band comes from at least 1,000 draws per day, with Libre sensor error and process noise added before the daily lowest value is taken;
  - parameter draws outside their bounds are resampled, not clipped;
  - nothing is recalibrated on the test folds.
- **Current state:** the band is a per-minute percentile across 100 parameter draws with no noise. It will be redefined before registration.

### G2. Does the twin add anything beyond the glucose readings? (exploratory, normal days, not fasting)

The twin arm is the gradient-boosted model (LightGBM) given the twin's features and the glucose readings. It is compared with a CGM-only gradient-boosted model, the last reading, a linear autoregressive model with exogenous inputs (ARX) and a small recurrent neural network. Every model uses inputs recorded at or before the forecast time only, and every model gets the same tuning budget.

- **Horizon:** 60 minutes.
- **Endpoints:** sensitivity for level 1 events and for level 2 events at 0.5 false alerts per patient per day (co-primary), and the share of forecasts in Parkes zone A. AUPRC is also reported.
- **Pass:** on all three endpoints, the lower bound of the paired bootstrap 95% interval for the gain over the best comparator is above zero. If the level 2 endpoint has fewer than 30 level 2 events, G2 is decided on the level 1 sensitivity and Parkes zone A only, the level 2 result is reported as descriptive, and no claim about level 2 events is made.
- **Minimum and power:** 60 level 1 events and 30 level 2 events. The power calculation will be registered with the plan. The open held-out days contain 28 positive forecast points below 54 mg/dL, so the level 2 endpoint is expected to be not testable on the open data.
- **Context:** the current model gives about 1.3 false alerts per day on ShanghaiT2DM at its reported operating point, so 0.5 false alerts per day is a demanding target. The recomputed open-data numbers (open data, exploratory: full model AUPRC 0.230 against 0.215 for CGM-only, with overlapping intervals) give no early sign that the twin arm will pass.

### G3. Can the twin predict the effect of a dose change? (exploratory)

In ShanghaiT2DM, a pair is two held-out days of the same person with a scheduled change in insulin or sulfonylurea dose, and daily carbohydrate totals within 15 g of each other. The person is the unit of analysis, and the analysis adjusts for the previous day's lowest and mean glucose. The outcome is the change in the day's lowest glucose.

- **Comparators:**
  - a pharmacology-only rule (more dose gives a lower lowest value), with its size taken from a population dose-response slope;
  - a lagged-minimum regression on the previous day's lowest value and the dose change;
  - a dose-only regression.
- **Pass:** the twin's mean absolute error of the change beats each comparator by at least 10 mg/dL, with the lower 95% bound of the paired difference above zero.
- **Strata:** insulin pairs and sulfonylurea pairs are analysed separately, each with this pass rule. Insulin pairs never unlock sulfonylurea comparisons. With ShanghaiT2DM, 40 people per stratum is unlikely to be reached for insulin pairs as well as for sulfonylurea pairs (only 18 sulfonylurea users), so the team expects G3 to be not testable on the open data, and the rule "G3 fails or is not testable" in "What failure means" would then apply.
- **Minimum:** 40 people per stratum. The pair count will be published before registration.
- **Why it matters:** this is the claim behind plan review.

### G4. Does the result hold on a simulator that the team did not write?

The candidate is the Type 2 version of the UVA/Padova simulator. Its licence has not been obtained, and the team knows of no documented sulfonylurea module in it. The plain Hovorka model is a Type 1 model, so it does not qualify.

- **Pass, on at least 100 virtual adults:** the G2 twin arm's level 1 sensitivity at 0.5 false alerts per patient per day has a lower 95% bound of at least 60%, it falls by no more than 10 percentage points from the twin's own simulator, and its gain over the best comparator has a lower 95% bound above zero. Without a sulfonylurea module, the result is reported as insulin-only.
- **Failure:** if no licensed, independent Type 2 simulator is available by month 6, G4 counts as failed and the claim of external validity is withdrawn.

### G5. Is the need real in India?

- **Stage 0, aggregate counts only.** The hospital analyst will count adults with ICD-10 code E11 and any CGM export from 2022 to 2025, the subset whose wear overlaps Navratri, Ramadan or Ekadashi dates, and the subset with both day types. Cells below 10 will be suppressed.
- **Fasting-day flag.** Inside the hospital, the analyst will flag each CGM day as fasting-festival, non-fasting or unknown, using the real dates and the clinic note or diary field. Only the flag and a day index will leave extraction. Calendar dates will never reach the team. Unknown days will be excluded.
- **Minimum.** 100 people with both day types and 1,000 fasting days. If stage 0 falls short, G5 will be reported as infeasible and will stop.
- **Stage 1**, only if the minimum is met: a pseudonymised 15-minute glucose table with the day index, the flag, the drug class and the eGFR band, analysed offline by hospital staff. Only aggregate level 2 rate tables will be exported.
- **Artefacts.** Compression lows between 10 pm and 6 am will be removed by a rule fixed in the analysis plan before stage 1.
- **Pass:** the rate ratio of level 2 events on fasting days against non-fasting days, in the same people, is at least 2.0, with a lower 95% bound above 1.5, and the absolute excess is at least 1 level 2 event per 50 fasting days.
- **Strata:** sulfonylurea or insulin users against users of neither, reported as descriptive, not causal, because doctors may have cut doses for fasting days.
- **Safety outcome:** level 3 events recorded in the files (emergency visits and admissions) will be reported.

### G6. Does the twin predict risk on real fasting days? (confirmatory)

The data will be fasting days the team has not opened. Either the partner hospital will provide a later stage 2 of inpatients whose medication administration records give dose times and whose meals are recorded, under its own ethics approval, or a public Type 2 CGM dataset with labelled fasting days will be released after the code hash is timestamped. The twin will be fitted on each person's non-fasting days only, and it will refuse to fit when meals, doses or eGFR are missing.

- **Endpoint:** the twin's predicted lowest value on each fasting day, used to identify fasting days with a level 2 event, compared with the person's IDF-DAR risk band.
- **Pass:** the lower 95% bound of the AUROC difference (twin minus IDF-DAR) is above zero, and the G1 pass rule holds on these days.
- **Minimum:** 40 people and 20 fasting days with a level 2 event.

### What failure means

- **G1 or G2 fails:** under the version 3.1 rule, work on the twin stops. Any checklist is written by the clinical principal investigator, not released by the team. Under the version 3.2 rule, if G2 fails again after the fixed changes in Section 3 (items 3, 4, 6 and 7), the twin work stops and the plan is not revised again for that reason.
- **G3 fails or is not testable:** the plan simulator is not used to compare doses.
- **G4 fails:** the claim of external validity is withdrawn.
- **G5 fails or is infeasible:** the project is published as a research result and does not continue towards a product.
- **G6 fails or is not testable:** the twin claim is not made, and no partnership is sought.

### First exploratory results on the open data (9 December 2026)

The team ran G1, G2 and the G3 pair count on the open data with the commands `rozmarra research g1`, `rozmarra research g2` and `rozmarra research g3-pairs`. These tests are exploratory, because the team had already analysed this data, and the plan has not yet been registered. The full reports of this pilot are in `reports/research/pilot_2026-12-09/`.

- **G1 is not testable** on the open data: it has 241 held-out days, and the minimum is 250. The numbers still point to a problem: the twin's 10th to 90th percentile band for the daily lowest glucose covered the real value on 47.7% of days (95% interval 39.4% to 55.8%), against a target of 72% to 88%. The band is too narrow, and its interval score is worse than a simple band from each person's own fitting days.
- **G2 fails.** The level 1 sensitivity at 0.5 false alerts per patient per day was 65.0% for the twin arm and 62.5% for the CGM-only model, a gain of 2.5 percentage points (95% interval -13.0 to 14.8). The share of 60-minute forecasts in Parkes zone A was 90.7% for the twin and 93.2% for a per-person ARX model, a difference of -2.5 percentage points (-3.7 to -1.2). The 13 level 2 events are reported only as a description. The small recurrent neural network comparator was not run, because it needs a new software dependency.
- **G3 is not testable** on the open data. ShanghaiT2DM records the doses given, not a scheduled change, and changes in the recorded daily dose gave 5 people for insulin and 1 person for sulfonylureas, against a minimum of 40 people per stratum.

Under the rules above, the G2 failure means that work on the twin stops, and the G3 result means that the plan simulator is not used to compare doses. Because the tests are exploratory, the result can stop the twin but cannot confirm it. The team will decide on the next step with the principal investigator.

### Second exploratory results, with the version 3.2 changes (9 December 2026)

The team built the four changes fixed in version 3.2 and ran G1 and G2 again on the open data. The results stay exploratory. The reports are in `reports/research/`.

- **G2 fails again.** The level 1 sensitivity at 0.5 false alerts per patient per day did not change: 65.0% for the twin arm against 62.5% for the CGM-only model, a gain of 2.5 percentage points (95% interval -13.0 to 14.8). The new GRU comparator reached a level 1 AUPRC of 0.184, against 0.230 for the twin arm. With the state-update filter, the share of 60-minute twin forecasts in Parkes zone A fell to 80.2%, against 90.7% without the filter and 93.2% for the per-person ARX model, a difference of -13.0 percentage points (-16.8 to -9.7).
- **G1 is still not testable** (241 held-out days; the minimum is 250). With the filtered start and the clean fold priors, the band covered the real daily lowest glucose on 39.4% of days (31.9% to 46.5%), further from the target of 72% to 88% than before.

**Decision.** Under the version 3.2 stop rule, the second G2 failure stops the work on the twin, and the plan will not be revised again for this reason. The simulator stays in the dashboard only as a planning aid with its limits stated: its estimates have not been shown to add anything beyond the glucose readings, and its uncertainty bands are too narrow. G5, the study of the need in India, does not depend on the twin and continues.

## 3. Repository fixes before the tests

These fixes affect the numbers already reported, so they come first. The model card will be updated with the new numbers, whatever they are.

1. **Leak confirmed.** Status: done. The leak in `ml/features.py` and `twin/fit.py` was fixed so each forecast uses only events timestamped at or before the forecast time, and all real-data numbers were recomputed on 8 December 2026 (open data, exploratory: including AUROC 0.946, AUPRC 0.230 and Parkes zone A at 30 minutes 97.08%).
2. **Bootstrap by person.** Status: done. In ShanghaiT2DM, each patient ID is one recording period. Resampling and the calibration split are grouped by person, not by recording period.
3. **Priors inside each fold.** Status: done. G1 refits the training-fold patients from the starting centres in each fold, so no test-fold patient affects the priors.
4. **Kidney function.** Status: done as code, not validated. Tests show that, with the kidney option on, a lower eGFR lengthens sulfonylurea action and slows insulin clearance. The option stays off by default, because no test patient has an eGFR below 60.
5. **Sulfonylurea effect.** Status: done. The fitted effect was at the bound in 16 of 18 patients in round 1, and the median is still at the 0.5 bound in round 2. The simulator raises an error when two plans differ only in sulfonylurea dose.
6. **State update.** Status: done. An ensemble Kalman filter (`twin/state_filter.py`) updates the twin's state from the CGM readings. In the second G2 run it made the 60-minute forecasts worse (Parkes zone A 80.2% against 90.7% without it).
7. **Reporting.** Status: done. G2 compares the twin arm with the last reading, the CGM-only model, a per-person ARX model and a small GRU network. Every gain will be reported against the last reading, the CGM-only model and ARX. On the recomputed open data (exploratory), the full model's AUPRC (0.230) is slightly higher than the CGM-only model's (0.215), with widely overlapping intervals.
8. **Event labels.** Status: done. Level 2 is counted as a run of 15 minutes or more below 54 mg/dL, "severe" is kept for level 3, and the model card is updated.
9. **Research-only materials.** Status: done as a release setting. With `ROZMARRA_MODE=research`, the dashboard and the API leave out the monitor, plan approval and the text message. `scripts/build_hospital_bundle.py` builds a G5-only bundle without the API, the dashboard, the demonstration and the plan modules. The README, model card and PRD carry status notes. The published demonstration page has not been rebuilt yet.
10. **Templates.** Status: done as a release setting. Every template carries "No clinician has reviewed this template.", the text message lists no medicines, every output carries a watermark, and the research release leaves out the text message and the approval endpoint.
11. **Hospital code.** Status: done. G5 is a separate offline batch script with read-only inputs and no network access, tested on a synthetic sample file. By default it writes only aggregate results, suppresses cells below 10, blocks every export of hospital data, and fails loudly when required fields are missing.

## 4. Regulation, data and ethics for the research phase

**Device status.** Rozmarra's stated intended purpose will be research on past records only. It will not be placed on the market, and no output will inform care. All public materials will state this before G5. Under the Medical Devices Rules, 2017, as applied to software by notification S.O. 648(E) of 2020, device status follows the intended purpose stated in public materials, so those materials will be corrected first (Section 3). If a later product follows, CDSCO will decide its class under the First Schedule. IMDRF Category IV may be a guide for a live tool, but it will not be binding.

**Who signs.** IIT (ISM), through its Dean (R&D), will sign the data use agreement. Students will sign confidentiality undertakings.

**Privacy law.** The SPDI Rules 2011 (the Information Technology Sensitive Personal Data or Information Rules) will govern health data until the remaining DPDP provisions commence, expected in about May 2027. SPDI will apply until then, and it has no research exemption. The DPDP exemption in section 17(2)(b) will depend on the standards in the Second Schedule. Records will be anonymised (dates shifted, no free text), and counts below 10 will be suppressed.

**Roles.** The hospital will be a Data Fiduciary. IIT (ISM) will set the research purpose and method, so it will likely be a joint Data Fiduciary under section 2(i) of the DPDP Act. Only hospital staff will run the code, and the team will never see record-level data. Roles will be fixed in the agreement.

**The study at the hospital (G5, and G6 if a later stage 2 is approved):**

- an ethics committee registered with DHR will give approval or a waiver of consent under the ICMR National Ethical Guidelines (2017), with a written waiver justification and a named site principal investigator;
- the hospital analyst will de-identify the records with a method equivalent to HIPAA Safe Harbor, plus the fasting-day flag; the analyst's hours will be agreed in writing, and a research grant will pay for backfill;
- hospital staff will run a frozen release in an offline virtual machine with no outbound network; dependencies will arrive as vetted packages with a software bill of materials; the release will first pass the hospital's security testing and ISO 27001 change control; students will get no remote access; a named faculty member will maintain the release;
- only aggregate results will leave the hospital, after the hospital checks them, and no CGM traces from Indian patients will be published;
- breach duties: the team will report to the hospital within 2 hours; logs will be kept for 180 days in India; the hospital will notify the Board (a detailed report within 72 hours), CERT-In (within 6 hours) and the people affected.

**Group harm.** Because a fasting-day flag can reveal religion, the flag will use one category for all festivals, results will not be attributed to any named community, and the ethics committee will review group harm before publication.

**What the hospital gets.** The hospital principal investigator will be a co-author under ICMJE rules. The hospital will own the data and the derived tables. Ownership of the code will be settled with the institute and the organiser before the data use agreement. The analyst's time will be funded.

**Ownership and licences.** There will be no further release until IIT (ISM) and Happiest Health, the challenge organiser, confirm in writing who owns the code and that the release is authorised. The team will claim no patent. Artefacts derived from CGMacros will be released under CC BY-NC-SA 4.0. The synthetic benchmark will be labelled as generated by the Rozmarra twin, so it will not be used to test the twin. A set from ShanghaiT2DM donors alone will be refitted once that licence is confirmed.

**What will be published, after that confirmation:** the code, the synthetic cohort, the analysis plans and every result, including failures.

**AI ethics.** The study will follow the ICMR ethical guidelines for AI in healthcare (2023), with a bias analysis by age, sex and recording site.

## 5. Timeline of the tests

1. **Months 0 to 3:** obtain a named faculty principal investigator's written acceptance and written ownership confirmation; complete the repository fixes (Section 3) and recompute every real-data number; count and publish the G3 pairs; once the principal investigator and a named clinician sign, register G1 to G4 and run G1 to G3 as exploratory tests.
2. **Months 3 to 6:** approach partner hospitals and seek the G4 simulator licence. At month 6, count G4 as failed if no licence exists, and drop G5 if no hospital has agreed in principle.
3. **Months 6 to 15:** hospital approvals are expected to take 9 to 12 months from first approach. G5 stage 0 will run first, then ethics approval, the IT review and the data use agreement, then stage 1 if the minimum is met.
4. **Months 15 to 18:** run G6 if unopened fasting-day data exists, and make the decision set out in Section 2.

## 6. Limitations

- Every test in Section 2 is a plan, and none has run.
- The real-data leak was fixed in `ml/features.py` and `twin/fit.py` and all real-data numbers were recomputed on 8 December 2026 (open data, exploratory: low blood sugar 60 minutes ahead AUROC 0.946, AUPRC 0.230; high blood sugar after a meal AUROC 0.750; 2-hour twin forecast RMSE 32.8 mg/dL, Parkes zone A at 30 minutes 97.08%), and the open-data tests remain exploratory because the team has already analysed that data.
- The current results that stand are model verification on synthetic fasting days (synthetic data: AUROC 0.990 and 0.973) and the recomputed open-data results above (open data, exploratory).
- No doctor or pharmacist has reviewed this plan or any clinical text in it.
- No faculty member or hospital has agreed to take part, and ownership of the code is unconfirmed.
- The public repository and demo carry the licence error and the product claims until Section 3 is done.
