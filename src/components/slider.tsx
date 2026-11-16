import React from 'react';

export interface Props {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  color?: string;
  onChange: (value: number) => void;
  onReset?: () => void;
  compact?: boolean;
}

export const Slider: React.FC<Props> = ({
  label,
  valueText,
  min,
  max,
  step = 1,
  value,
  color = '#38d9ff',
  onChange,
  onReset,
  compact = false,
}) => {
  const style = {
    '--attr-min': String(min),
    '--attr-max': String(max),
    '--control-value': String(value),
    '--slider-fill-color': color,
  } as React.CSSProperties;

  return (
    <label className={`rc-slider-field ${compact ? 'is-compact' : ''}`} onDoubleClick={onReset} title={onReset ? 'Double-click to reset' : undefined}>
      <span className="rc-slider-top">
        <span className="rc-slider-name">{label}</span>
        <span className="rc-slider-val" style={{ color }}>
          {valueText}
        </span>
      </span>
      <input
        type="range"
        className="rc-range"
        aria-label={label}
        aria-valuetext={valueText}
        min={min}
        max={max}
        step={step}
        value={value}
        style={style}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
};
