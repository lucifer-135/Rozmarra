import ReactEChartsCore from 'echarts-for-react/esm/core'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { formatAxisTime, formatShortDate, formatTime, toDate } from '@/lib/format'
import { useMediaQuery } from '@/lib/hooks'
import { glucoseAxisTop, glucoseTicks, Y_MIN } from './scale'
import { useElementWidth } from './legend'
import { AXIS_TEXT, COLOURS, echarts, FONT } from './theme'

// The main glucose chart (docs/techstack.md, Section 11.2): the target range from 70 to
// 180 mg/dL, labelled lines at 70 and 54 mg/dL, the glucose lines with an optional band,
// the fasting window, and a strip below the chart with the meals, medicines and activities.
// The labels of the lines at 70 and 54 mg/dL sit in the right margin, outside the plot, so
// that they never cover a glucose line or an axis label.

export interface GlucoseLine {
  id: string
  name: string
  times: string[]
  values: (number | null)[]
  colour: string
  style: 'solid' | 'dashed' | 'dotted'
  band?: { name: string; lower: (number | null)[]; upper: (number | null)[] }
  // The lowest point to label. When it is not given, the chart labels the lowest value it draws.
  lowest?: { value: number; time: string }
  labelLowest?: boolean
}

export interface ChartEvent {
  kind: 'meal' | 'medicine' | 'activity'
  start: string
  end?: string
  label: string
  short?: string
}

export interface ChartWindow {
  start: string
  end: string
  label: string
}

/** A vertical line at one moment, for example "Now" in the live fasting monitor. */
export interface ChartMoment {
  time: string
  label: string
}

interface Props {
  lines: GlucoseLine[]
  events?: ChartEvent[]
  windows?: ChartWindow[]
  moments?: ChartMoment[]
  start?: string
  end?: string
  yMax?: number
  height?: number
  multiDay?: boolean
  summary: string
}

const STRIP_ROW = 30
// The right margin holds the labels of the lines at 70 and 54 mg/dL.
const RIGHT_MARGIN = 96

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )
}

const ms = (value: string) => toDate(value).getTime()
const TARGET_KEY = 'rgba(12, 163, 12, 0.25)'

function pairs(times: string[], values: (number | null)[]) {
  return times.map((t, i) => [ms(t), values[i] ?? null])
}

function nearestIndex(times: number[], target: number): number {
  let best = 0
  for (let i = 1; i < times.length; i++) {
    if (Math.abs(times[i] - target) < Math.abs(times[best] - target)) best = i
  }
  return best
}

export function GlucoseChart({
  lines,
  events = [],
  windows = [],
  moments = [],
  start,
  end,
  yMax,
  height = 320,
  multiDay = false,
  summary,
}: Props) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const [frame, width] = useElementWidth<HTMLDivElement>()
  const isNarrowViewport = useMediaQuery('(max-width: 639px)', false)
  const isNarrow = isNarrowViewport || (width > 0 && width < 640)

  const option = useMemo(() => {
    const allTimes = lines.flatMap((l) => l.times.map(ms))
    const xMin = start ? ms(start) : Math.min(...allTimes)
    const xMax = end ? ms(end) : Math.max(...allTimes)
    const highest = Math.max(
      0,
      ...lines.flatMap((l) => [...l.values, ...(l.band?.upper ?? [])]).map((v) => v ?? 0),
    )
    const top = yMax ?? glucoseAxisTop(highest)

    const kinds = (['meal', 'medicine', 'activity'] as const).filter((k) =>
      events.some((e) => e.kind === k),
    )
    const stripRows = kinds.map((k) => t(`chart.strip.${k}`))
    const stripHeight = stripRows.length * STRIP_ROW
    const hasStrip = stripRows.length > 0
    const mainBottom = hasStrip ? stripHeight + 72 : 40
    // The legend is rendered in HTML above the canvas so it wraps cleanly at every viewport
    // width without colliding with the "mg/dL" axis label.
    const mainTop = 36
    const gridLeft = isNarrow ? 52 : 64
    const gridRight = isNarrow ? 76 : RIGHT_MARGIN
    // The axis labels 54 and 70 mg/dL only when they are far enough apart not to touch. On a
    // short chart, the line at 54 mg/dL keeps its "Very low" label in the right margin.
    const plotHeight = height + (hasStrip ? stripHeight + 40 : 0) - mainTop - mainBottom
    const gapAt54 = (plotHeight * (70 - 54)) / (top - Y_MIN)
    const ticks = glucoseTicks(top).filter((value) => value !== 54 || gapAt54 >= 18)

    const xAxisBase = {
      type: 'time' as const,
      min: xMin,
      max: xMax,
      axisLine: { lineStyle: { color: COLOURS.axis } },
      splitLine: { show: true, lineStyle: { color: COLOURS.grid, width: 1 } },
      axisLabel: {
        ...AXIS_TEXT,
        hideOverlap: true,
        formatter: (value: number) =>
          multiDay ? formatShortDate(value, language) : formatAxisTime(value, language),
      },
      ...(multiDay ? { minInterval: 86_400_000, maxInterval: 86_400_000 } : {}),
    }

    // Pre-compute lowest points so close labels (e.g. Plan A vs Plan B) are placed on opposite
    // sides (higher value above, lower value below) and never overlap on desktop or phones.
    const lowestCandidates = lines.map((line) => {
      if (!line.labelLowest) return null
      const values = line.values.map((v) => v ?? Infinity)
      const index = values.indexOf(Math.min(...values))
      const lowest =
        line.lowest ??
        (index >= 0 && Number.isFinite(values[index])
          ? { value: values[index], time: line.times[index] }
          : null)
      if (!lowest) return null
      return { id: line.id, value: lowest.value, time: lowest.time, timeMs: ms(lowest.time) }
    })

    // Each line may have a band, drawn as a stacked area from the lower to the upper value.
    const series: Record<string, unknown>[] = []
    const xSpan = Math.max(1, xMax - xMin)
    lines.forEach((line, lineIdx) => {
      if (line.band) {
        const lower = line.band.lower
        const spread = line.band.upper.map((u, i) =>
          u == null || lower[i] == null ? null : u - (lower[i] as number),
        )
        series.push({
          id: `${line.id}-band-lower`,
          type: 'line',
          data: pairs(line.times, lower),
          stack: `${line.id}-band`,
          symbol: 'none',
          lineStyle: { opacity: 0 },
          silent: true,
          z: 1,
        })
        series.push({
          id: `${line.id}-band`,
          name: line.band.name,
          type: 'line',
          data: pairs(line.times, spread),
          stack: `${line.id}-band`,
          symbol: 'none',
          lineStyle: { opacity: 0 },
          areaStyle: { color: line.colour, opacity: 0.14 },
          itemStyle: { color: line.colour, opacity: 0.35 },
          silent: true,
          z: 1,
        })
      }
      const lowest = lowestCandidates[lineIdx]

      let markPoint: Record<string, unknown> | undefined
      if (lowest) {
        const lowestMs = lowest.timeMs
        const xRatio = (lowestMs - xMin) / xSpan
        let position: 'top' | 'bottom' = lowest.value < Y_MIN + 40 ? 'top' : 'bottom'
        let distance = 8
        const other = lowestCandidates.find(
          (c, idx) =>
            c != null &&
            idx !== lineIdx &&
            Math.abs(c.timeMs - lowestMs) < Math.max(xSpan * 0.3, 2 * 3_600_000) &&
            Math.abs(c.value - lowest.value) < 60,
        )
        if (other) {
          const otherIdx = lowestCandidates.indexOf(other)
          const isHigher =
            lowest.value > other.value || (lowest.value === other.value && lineIdx < otherIdx)
          if (Math.min(lowest.value, other.value) < Y_MIN + 35) {
            position = 'top'
            distance = isHigher ? (isNarrow ? 48 : 34) : 8
          } else {
            position = isHigher ? 'top' : 'bottom'
          }
        }
        const align = xRatio < 0.2 ? 'left' : xRatio > 0.8 ? 'right' : 'center'
        markPoint = {
          symbol: 'circle',
          symbolSize: 10,
          itemStyle: { color: line.colour, borderColor: COLOURS.surface, borderWidth: 2 },
          label: {
            ...AXIS_TEXT,
            show: true,
            color: COLOURS.ink,
            position,
            distance,
            align,
            backgroundColor: 'rgba(255, 255, 255, 0.9)',
            borderRadius: 4,
            padding: [2, 4],
            ...(isNarrow ? { width: 150, overflow: 'break', lineHeight: 20 } : {}),
            formatter: () =>
              t(isNarrow ? 'chart.lowestLabelCompact' : 'chart.lowestLabel', {
                value: Math.round(lowest.value),
                time: formatTime(lowest.time, language),
              }),
          },
          data: [{ coord: [lowestMs, lowest.value] }],
        }
      }

      series.push({
        id: line.id,
        name: line.name,
        type: 'line',
        data: pairs(line.times, line.values),
        symbol: 'none',
        showSymbol: false,
        connectNulls: false,
        lineStyle: {
          color: line.colour,
          width: line.style === 'dotted' ? 2.5 : 2,
          type: line.style,
          cap: 'round',
          join: 'round',
        },
        itemStyle: { color: line.colour },
        z: line.style === 'dotted' ? 2 : 3,
        markPoint,
      })
    })

    // A helper series carries the target range, the low glucose lines and the fasting window,
    // so that they stay visible when a reader hides a line in the legend.
    series.push({
      id: 'reference',
      type: 'line',
      data: [
        [xMin, null],
        [xMax, null],
      ],
      silent: true,
      symbol: 'none',
      markArea: {
        silent: true,
        data: [
          [
            { yAxis: 70, itemStyle: { color: COLOURS.targetRange }, label: { show: false } },
            { yAxis: 180 },
          ],
          ...windows.map((w, idx) => [
            {
              xAxis: ms(w.start),
              itemStyle: { color: COLOURS.fastWindow },
              label: {
                ...AXIS_TEXT,
                show: !isNarrow && idx === 0,
                color: COLOURS.fastWindowText,
                fontWeight: 500,
                position: 'insideTop',
                formatter: w.label,
              },
            },
            { xAxis: ms(w.end) },
          ]),
        ],
      },
      markLine: {
        silent: true,
        symbol: 'none',
        data: [
          // Thin grid lines at the upper labels of the axis.
          ...ticks
            .filter((value) => value > 70)
            .map((value) => ({
              yAxis: value,
              lineStyle: { color: COLOURS.grid, type: 'solid', width: 1 },
              label: { show: false },
            })),
          // The two labels move apart, one above its line and one below, because the lines
          // are only 16 mg/dL apart.
          {
            yAxis: 70,
            lineStyle: { color: COLOURS.low, type: 'dashed', width: 1.5 },
            label: {
              ...AXIS_TEXT,
              color: COLOURS.low,
              position: 'end',
              offset: [0, -7],
              formatter: t('chart.lowLine'),
            },
          },
          {
            yAxis: 54,
            lineStyle: { color: COLOURS.veryLow, type: 'dashed', width: 1.5 },
            label: {
              ...AXIS_TEXT,
              color: COLOURS.veryLow,
              position: 'end',
              offset: [0, 7],
              formatter: t('chart.veryLowLine'),
            },
          },
          ...moments.map((m) => {
            const mRatio = (ms(m.time) - xMin) / xSpan
            return {
              xAxis: ms(m.time),
              lineStyle: { color: COLOURS.ink, type: 'solid', width: 1.5 },
              label: {
                ...AXIS_TEXT,
                color: COLOURS.ink,
                // The label stands upright above the plot, where no line passes.
                  position: 'end',
                  rotate: 0,
                distance: 4,
                align: mRatio < 0.15 ? 'left' : mRatio > 0.85 ? 'right' : 'center',
                backgroundColor: 'rgba(255, 255, 255, 0.88)',
                padding: [2, 4],
                formatter: m.label,
              },
            }
          }),
        ],
      },
    })

    // The strip of meals, medicines and activities below the chart.
    const row = (kind: ChartEvent['kind']) => t(`chart.strip.${kind}`)
    for (const kind of kinds) {
      const items = events.filter((e) => e.kind === kind)
      if (kind === 'activity') {
        items.forEach((e, i) =>
          series.push({
            id: `activity-${i}`,
            type: 'line',
            xAxisIndex: 1,
            yAxisIndex: 1,
            data: [
              [ms(e.start), row(kind)],
              [ms(e.end ?? e.start), row(kind)],
            ],
            symbol: 'none',
            lineStyle: { color: COLOURS.activity, width: 10, cap: 'round' },
            silent: true,
          }),
        )
        continue
      }
      // Events at the same time share one marker, with one label.
      const grouped = new Map<number, ChartEvent[]>()
      for (const e of items) grouped.set(ms(e.start), [...(grouped.get(ms(e.start)) ?? []), e])
      series.push({
        id: `strip-${kind}`,
        type: 'scatter',
        xAxisIndex: 1,
        yAxisIndex: 1,
        symbol: kind === 'meal' ? 'circle' : 'diamond',
        symbolSize: 14,
        itemStyle: {
          color: kind === 'meal' ? COLOURS.meal : COLOURS.medicine,
          borderColor: COLOURS.surface,
          borderWidth: 2,
        },
        label: {
          show: kind === 'meal' && !isNarrow,
          position: 'right',
          ...AXIS_TEXT,
          color: COLOURS.ink,
          formatter: (p: { dataIndex: number }) => {
            const group = [...grouped.values()][p.dataIndex]
            const first = group[0].short ?? group[0].label
            return group.length === 1 ? first : t('chart.andMore', { first, count: group.length - 1 })
          },
        },
        labelLayout: { hideOverlap: true },
        data: [...grouped.keys()].map((time) => ({
          value: [time, row(kind)],
          label: { position: time > xMin + 0.75 * (xMax - xMin) ? 'left' : 'right' },
        })),
        silent: true,
      })
    }

    const lineTimes = lines.map((l) => l.times.map(ms))
    const spansMultipleDays = multiDay || xMax - xMin > 86_400_000
    const tooltipFormatter = (params: unknown) => {
      const list = Array.isArray(params) ? params : [params]
      const pointer = (list[0] as { axisValue?: number })?.axisValue
      if (pointer == null) return ''
      const timeHeader = spansMultipleDays
        ? `${formatShortDate(pointer, language)}, ${formatTime(pointer, language)}`
        : formatTime(pointer, language)
      const rows = [`<strong>${escapeHtml(timeHeader)}</strong>`]
      lines.forEach((line, k) => {
        if (!line.times.length) return
        const i = nearestIndex(lineTimes[k], pointer)
        if (Math.abs(lineTimes[k][i] - pointer) > 16 * 60_000) return
        const value = line.values[i]
        if (value == null) return
        const band =
          line.band && line.band.lower[i] != null && line.band.upper[i] != null
            ? ` <span style="color:${COLOURS.inkSecondary}">(${Math.round(
                line.band.lower[i] as number,
              )} to ${Math.round(line.band.upper[i] as number)})</span>`
            : ''
        const key = `<span style="display:inline-block;width:14px;height:0;border-top:2px ${line.style} ${line.colour};margin-right:6px;vertical-align:middle"></span>`
        rows.push(
          `${key}<strong>${Math.round(value)} mg/dL</strong>${band} ${escapeHtml(line.name)}`,
        )
      })
      for (const e of events) {
        const from = ms(e.start)
        const to = ms(e.end ?? e.start)
        if (pointer >= from - 8 * 60_000 && pointer <= to + 8 * 60_000) {
          rows.push(`${escapeHtml(row(e.kind))}: ${escapeHtml(e.label)}`)
        }
      }
      return rows.join('<br/>')
    }


    return {
      animation: false,
      textStyle: { fontFamily: FONT },
      grid: [
        { left: gridLeft, right: gridRight, top: mainTop, bottom: mainBottom },
        ...(hasStrip ? [{ left: gridLeft, right: gridRight, height: stripHeight, bottom: 36 }] : []),
      ],
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: COLOURS.muted } },
        textStyle: { fontFamily: FONT, fontSize: 16, color: COLOURS.ink },
        formatter: tooltipFormatter,
      },
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      xAxis: [
        { ...xAxisBase, axisLabel: { ...xAxisBase.axisLabel, show: !hasStrip } },
        ...(hasStrip ? [{ ...xAxisBase, gridIndex: 1, splitLine: { show: false } }] : []),
      ],
      yAxis: [
        {
          type: 'value',
          min: Y_MIN,
          max: top,
          name: 'mg/dL',
          nameGap: 14,
          nameTextStyle: { ...AXIS_TEXT, align: 'right', padding: [0, 6, 0, 0] },
          axisLabel: { ...AXIS_TEXT, customValues: ticks },
          axisTick: { show: true, customValues: ticks },
          splitLine: { show: false },
        },
        ...(hasStrip
          ? [
              {
                type: 'category',
                gridIndex: 1,
                data: stripRows,
                inverse: true,
                axisLabel: { ...AXIS_TEXT, color: COLOURS.ink },
                axisTick: { show: false },
                axisLine: { show: false },
                splitLine: { show: true, lineStyle: { color: COLOURS.grid } },
              },
            ]
          : []),
      ],
      series,
    }
  }, [lines, events, windows, moments, start, end, yMax, height, multiDay, language, t, isNarrow])

  const stripRows = new Set(events.map((e) => e.kind)).size
  const totalHeight = height + (stripRows ? stripRows * STRIP_ROW + 40 : 0)

  return (
    <figure className="m-0">
      <figcaption className="sr-only">{summary}</figcaption>
      <div aria-hidden="true" ref={frame}>
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base text-foreground">
          {lines.map((line) => (
            <span key={line.id} className="contents">
              {line.band && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-3.5 w-6 rounded-xs"
                    style={{ backgroundColor: line.colour, opacity: 0.28 }}
                  />
                  <span>{line.band.name}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-0 w-6"
                  style={{ borderTop: `2.5px ${line.style} ${line.colour}` }}
                />
                <span>{line.name}</span>
              </span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-6 rounded-xs" style={{ backgroundColor: TARGET_KEY }} />
            <span>{t('chart.targetRangeLegend')}</span>
          </span>
          {isNarrow && windows[0] && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3.5 w-6 rounded-xs"
                style={{ backgroundColor: COLOURS.fastWindow }}
              />
              <span>{windows[0].label}</span>
            </span>
          )}
        </div>
        <ReactEChartsCore
          echarts={echarts}
          option={option}
          notMerge
          lazyUpdate
          style={{ height: totalHeight, width: '100%' }}
        />
      </div>
    </figure>
  )
}
