import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CategoryIcon } from './Primitives';

function useContainerWidth(ref: React.RefObject<HTMLDivElement | null>, fallback = 520): number {
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next >= 160) setWidth(next);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return width;
}

function strokeForClass(className: string): string {
  if (className === 's-in') return 'var(--series-in)';
  if (className === 's-prev') return 'var(--series-prev)';
  if (className === 's-main') return 'var(--series-main)';
  return 'var(--primary)';
}

function fillForClass(className: string): string {
  if (className === 's-in') return 'var(--series-in)';
  if (className === 's-prev') return 'var(--series-prev)';
  if (className === 's-main') return 'var(--series-main)';
  return 'var(--primary)';
}

export function LineChart({
  height = 170,
  axis = true,
  label,
  format,
  tickFormat,
  series,
  points,
  xLabels,
}: {
  height?: number;
  axis?: boolean;
  label: string;
  format: (cents: number) => string;
  tickFormat?: (cents: number) => string;
  series: Array<{ name: string; className: string }>;
  points: Array<{ label: string; values: Array<number | null> }>;
  xLabels?: (index: number) => string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const width = useContainerWidth(containerRef, axis ? 540 : 320);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const titleId = useId();

  const metrics = useMemo(() => {
    const allValues: number[] = [];
    for (const pt of points) {
      for (const v of pt.values) {
        if (typeof v === 'number' && Number.isFinite(v)) allValues.push(v);
      }
    }
    if (!points.length || !allValues.length) return null;

    let minVal = Math.min(...allValues);
    let maxVal = Math.max(...allValues);

    if (minVal === maxVal) {
      if (minVal === 0) {
        minVal = 0;
        maxVal = 10000;
      } else {
        const pad = Math.max(Math.abs(minVal) * 0.15, 1000);
        minVal -= pad;
        maxVal += pad;
      }
    } else {
      const span = maxVal - minVal;
      const pad = span * 0.08;
      if (axis && minVal >= 0 && minVal <= maxVal * 0.15) {
        minVal = 0;
        maxVal += pad;
      } else {
        minVal -= pad;
        maxVal += pad;
      }
    }

    const padLeft = axis ? 66 : 8;
    const padRight = axis ? 14 : 8;
    const padTop = axis ? 14 : 10;
    const padBottom = axis ? (xLabels ? 24 : 12) : 10;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = Math.max(32, height - padTop - padBottom);
    const range = maxVal - minVal || 1;

    const xAt = (idx: number) =>
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;
    const yAt = (val: number) => padTop + (1 - (val - minVal) / range) * plotH;

    return { minVal, maxVal, padLeft, padRight, padTop, padBottom, plotW, plotH, xAt, yAt };
  }, [points, width, height, axis, xLabels]);

  if (!metrics) {
    return (
      <div ref={containerRef} className="chart" role="img" aria-label={label}>
        <div
          style={{
            height,
            display: 'grid',
            placeItems: 'center',
            color: 'var(--muted)',
            fontSize: 12.5,
          }}
        >
          Sem dados neste período.
        </div>
      </div>
    );
  }

  const { minVal, maxVal, padLeft, padTop, plotW, plotH, xAt, yAt } = metrics;
  const formatTick = tickFormat ?? format;
  const ySteps = axis ? [0, 1 / 3, 2 / 3, 1].map((t) => minVal + (maxVal - minVal) * t) : [];
  const hasZeroInside = minVal < 0 && maxVal > 0;
  const areaBaseY = axis ? Math.min(padTop + plotH, Math.max(padTop, yAt(0))) : padTop + plotH;

  const builtSeries = series.map((s, sIdx) => {
    const segments: Array<Array<{ idx: number; x: number; y: number; v: number }>> = [];
    let current: Array<{ idx: number; x: number; y: number; v: number }> = [];

    points.forEach((pt, idx) => {
      const v = pt.values[sIdx];
      if (typeof v === 'number' && Number.isFinite(v)) {
        current.push({ idx, x: xAt(idx), y: yAt(v), v });
      } else if (current.length) {
        segments.push(current);
        current = [];
      }
    });
    if (current.length) segments.push(current);

    const lastSegment = segments[segments.length - 1];
    const lastPoint = lastSegment ? lastSegment[lastSegment.length - 1] : null;
    return { ...s, sIdx, segments, lastPoint };
  });

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = event.clientX - rect.left;
    if (points.length === 1) {
      setHoverIdx(0);
      return;
    }
    const ratio = (relX - padLeft) / plotW;
    const clamped = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    setHoverIdx(clamped);
  };

  const hoveredPoint = hoverIdx !== null ? points[hoverIdx] : null;
  const hoverX = hoverIdx !== null ? xAt(hoverIdx) : 0;
  const tooltipOnLeft = hoverX > width * 0.62;

  return (
    <div ref={containerRef} className="chart">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-labelledby={titleId}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <title id={titleId}>{label}</title>

        {axis &&
          ySteps.map((val, i) => {
            const y = yAt(val);
            const isZero = Math.abs(val) < 0.5;
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={y}
                  y2={y}
                  className={isZero ? 'grid zero' : 'grid'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="tick money"
                >
                  {formatTick(val)}
                </text>
              </g>
            );
          })}

        {hasZeroInside && (
          <line
            x1={padLeft}
            x2={padLeft + plotW}
            y1={yAt(0)}
            y2={yAt(0)}
            className="grid zero"
          />
        )}

        {axis &&
          xLabels &&
          points.map((_, idx) => {
            const txt = xLabels(idx);
            if (!txt) return null;
            const x = xAt(idx);
            const anchor = idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle';
            return (
              <text
                key={idx}
                x={x}
                y={padTop + plotH + 17}
                textAnchor={anchor}
                className="tick"
              >
                {txt}
              </text>
            );
          })}

        {builtSeries.map((s) => (
          <g key={`${s.className}-${s.sIdx}`}>
            {s.sIdx === 0 &&
              s.segments.map((seg, segIdx) => {
                if (seg.length < 2) return null;
                const d =
                  `M ${seg[0].x.toFixed(1)} ${areaBaseY.toFixed(1)} ` +
                  seg.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
                  ` L ${seg[seg.length - 1].x.toFixed(1)} ${areaBaseY.toFixed(1)} Z`;
                return (
                  <path
                    key={`area-${segIdx}`}
                    d={d}
                    className={`area ${s.className}`}
                    style={
                      s.className !== 's-main'
                        ? { fill: fillForClass(s.className), opacity: 0.1 }
                        : undefined
                    }
                  />
                );
              })}

            {s.segments.map((seg, segIdx) => {
              if (seg.length === 1) {
                return (
                  <circle
                    key={`pt-${segIdx}`}
                    cx={seg[0].x}
                    cy={seg[0].y}
                    r={3.5}
                    fill={strokeForClass(s.className)}
                  />
                );
              }
              const d = seg
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                .join(' ');
              return (
                <path
                  key={`line-${segIdx}`}
                  d={d}
                  className={`line ${s.className}`}
                  style={{
                    stroke: strokeForClass(s.className),
                    strokeDasharray: s.className === 's-prev' ? '4 4' : undefined,
                  }}
                />
              );
            })}

            {s.sIdx === 0 && s.lastPoint && (
              <circle
                cx={s.lastPoint.x}
                cy={s.lastPoint.y}
                r={3.2}
                fill={strokeForClass(s.className)}
              />
            )}
          </g>
        ))}

        {hoverIdx !== null && hoveredPoint && (
          <g pointerEvents="none">
            <line
              x1={hoverX}
              x2={hoverX}
              y1={padTop}
              y2={padTop + plotH}
              stroke="var(--border-strong)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            {series.map((s, sIdx) => {
              const v = hoveredPoint.values[sIdx];
              if (typeof v !== 'number' || !Number.isFinite(v)) return null;
              return (
                <circle
                  key={`hover-${sIdx}`}
                  cx={hoverX}
                  cy={yAt(v)}
                  r={4.2}
                  fill={strokeForClass(s.className)}
                  stroke="var(--surface)"
                  strokeWidth={1.8}
                />
              );
            })}
          </g>
        )}
      </svg>

      {hoverIdx !== null && hoveredPoint && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 6,
            left: tooltipOnLeft ? undefined : Math.min(hoverX + 10, Math.max(8, width - 175)),
            right: tooltipOnLeft ? Math.max(8, width - hoverX + 10) : undefined,
            padding: '7px 10px',
            borderRadius: 8,
            background: 'var(--surface)',
            color: 'var(--text)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-2)',
            fontSize: 12,
            pointerEvents: 'none',
            zIndex: 5,
            minWidth: 132,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--text)' }}>
            {hoveredPoint.label}
          </div>
          {series.map((s, sIdx) => {
            const v = hoveredPoint.values[sIdx];
            if (typeof v !== 'number' || !Number.isFinite(v)) return null;
            return (
              <div
                key={sIdx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  lineHeight: 1.5,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                  <span
                    className={`key ${s.className}`}
                    style={{ background: strokeForClass(s.className) }}
                  />
                  {s.name}
                </span>
                <strong className="money">{format(v)}</strong>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function BarChart({
  height = 190,
  label,
  format,
  tickFormat,
  series,
  rows,
}: {
  height?: number;
  label: string;
  format: (cents: number) => string;
  tickFormat?: (cents: number) => string;
  series: Array<{ name: string; className: string }>;
  rows: Array<{ label: string; hint?: string; values: number[] }>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const width = useContainerWidth(containerRef, 560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const titleId = useId();

  const metrics = useMemo(() => {
    if (!rows.length || !series.length) return null;
    const allValues: number[] = [];
    for (const r of rows) {
      for (const v of r.values) {
        if (Number.isFinite(v)) allValues.push(v);
      }
    }
    const rawMax = allValues.length ? Math.max(0, ...allValues) : 0;
    const rawMin = allValues.length ? Math.min(0, ...allValues) : 0;
    const maxVal = rawMax === 0 && rawMin === 0 ? 10000 : rawMax > 0 ? rawMax * 1.12 : 0;
    const minVal = rawMin < 0 ? rawMin * 1.12 : 0;

    const padLeft = 66;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(60, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);
    const range = maxVal - minVal || 1;
    const yAt = (v: number) => padTop + (1 - (v - minVal) / range) * plotH;

    return { minVal, maxVal, padLeft, padRight, padTop, padBottom, plotW, plotH, yAt };
  }, [rows, series, width, height]);

  if (!metrics) {
    return (
      <div ref={containerRef} className="chart" role="img" aria-label={label}>
        <div
          style={{
            height,
            display: 'grid',
            placeItems: 'center',
            color: 'var(--muted)',
            fontSize: 12.5,
          }}
        >
          Sem dados neste período.
        </div>
      </div>
    );
  }

  const { minVal, maxVal, padLeft, padTop, plotW, plotH, yAt } = metrics;
  const formatTick = tickFormat ?? format;
  const ySteps = [0, 1 / 3, 2 / 3, 1].map((t) => minVal + (maxVal - minVal) * t);
  const zeroY = yAt(0);
  const groupW = plotW / rows.length;
  const barGap = 4;
  const maxGroupBarsW = Math.min(groupW * 0.68, series.length * 26 + (series.length - 1) * barGap);
  const barW = Math.max(6, (maxGroupBarsW - (series.length - 1) * barGap) / series.length);
  const totalBarsW = series.length * barW + (series.length - 1) * barGap;

  const hoveredRow = hoverIdx !== null ? rows[hoverIdx] : null;
  const hoverCenterX = hoverIdx !== null ? padLeft + (hoverIdx + 0.5) * groupW : 0;
  const tooltipOnLeft = hoverCenterX > width * 0.62;

  return (
    <div ref={containerRef} className="chart">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-labelledby={titleId}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <title id={titleId}>{label}</title>

        {ySteps.map((val, i) => {
          const y = yAt(val);
          const isZero = Math.abs(val) < 0.5;
          return (
            <g key={i}>
              <line
                x1={padLeft}
                x2={padLeft + plotW}
                y1={y}
                y2={y}
                className={isZero ? 'grid zero' : 'grid'}
              />
              <text x={padLeft - 8} y={y + 3.5} textAnchor="end" className="tick money">
                {formatTick(val)}
              </text>
            </g>
          );
        })}

        <line
          x1={padLeft}
          x2={padLeft + plotW}
          y1={zeroY}
          y2={zeroY}
          className="grid zero"
        />

        {rows.map((row, rIdx) => {
          const slotX = padLeft + rIdx * groupW;
          const startX = slotX + (groupW - totalBarsW) / 2;
          const isHovered = hoverIdx === rIdx;

          return (
            <g
              key={`${row.label}-${rIdx}`}
              onMouseEnter={() => setHoverIdx(rIdx)}
              style={{ cursor: 'default' }}
            >
              <rect
                x={slotX + 2}
                y={padTop}
                width={Math.max(4, groupW - 4)}
                height={plotH}
                rx={6}
                fill={isHovered ? 'var(--primary-tint)' : 'transparent'}
              />

              {series.map((s, sIdx) => {
                const rawVal = row.values[sIdx] ?? 0;
                const val = Number.isFinite(rawVal) ? rawVal : 0;
                const yVal = yAt(val);
                const barY = Math.min(yVal, zeroY);
                const barH = Math.max(val === 0 ? 0 : 2, Math.abs(zeroY - yVal));
                const x = startX + sIdx * (barW + barGap);
                return (
                  <rect
                    key={sIdx}
                    x={x}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={3}
                    className={`bar ${s.className}`}
                    style={{ fill: fillForClass(s.className) }}
                  />
                );
              })}

              <text
                x={slotX + groupW / 2}
                y={padTop + plotH + 17}
                textAnchor="middle"
                className="tick"
              >
                {row.label}
              </text>
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && hoveredRow && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 6,
            left: tooltipOnLeft ? undefined : Math.min(hoverCenterX + 12, Math.max(8, width - 185)),
            right: tooltipOnLeft ? Math.max(8, width - hoverCenterX + 12) : undefined,
            padding: '7px 10px',
            borderRadius: 8,
            background: 'var(--surface)',
            color: 'var(--text)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-2)',
            fontSize: 12,
            pointerEvents: 'none',
            zIndex: 5,
            minWidth: 145,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: hoveredRow.hint ? 2 : 4 }}>
            {hoveredRow.label}
          </div>
          {hoveredRow.hint && (
            <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
              {hoveredRow.hint}
            </div>
          )}
          {series.map((s, sIdx) => {
            const v = hoveredRow.values[sIdx] ?? 0;
            return (
              <div
                key={sIdx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  lineHeight: 1.5,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                  <span
                    className={`key ${s.className}`}
                    style={{ background: fillForClass(s.className) }}
                  />
                  {s.name}
                </span>
                <strong className="money">{format(v)}</strong>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Legend({ items }: { items: Array<{ name: string; className: string }> }) {
  if (!items.length) return null;
  return (
    <ul className="legend">
      {items.map((item) => (
        <li key={`${item.className}-${item.name}`}>
          <span
            className={`key ${item.className}`}
            style={{ background: fillForClass(item.className) }}
            aria-hidden="true"
          />
          <span>{item.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function RankList({
  items,
}: {
  items: Array<{
    key: string;
    label: string;
    category?: string;
    value: number;
    display: string;
    note?: string;
    onClick?: () => void;
  }>;
}) {
  if (!items.length) {
    return <p className="muted">Sem dados para exibir neste período.</p>;
  }

  const max = Math.max(...items.map((item) => Math.abs(item.value)), 0);

  return (
    <ul className="rank">
      {items.map((item) => {
        const pct = max > 0 ? Math.min(100, Math.max(item.value > 0 ? 3 : 0, (Math.abs(item.value) / max) * 100)) : 0;
        const inner = (
          <>
            <span className="rank-line">
              <span className="rank-label">
                {item.category && <CategoryIcon slug={item.category} compact />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
              </span>
              <strong className="money">{item.display}</strong>
            </span>
            <span className="rank-bar" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </span>
            {item.note && (
              <small style={{ display: 'block', marginTop: 3 }}>{item.note}</small>
            )}
          </>
        );

        return (
          <li key={item.key}>
            {item.onClick ? (
              <button type="button" onClick={item.onClick}>
                {inner}
              </button>
            ) : (
              <div>{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
