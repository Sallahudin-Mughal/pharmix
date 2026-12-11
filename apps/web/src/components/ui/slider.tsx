"use client";

import { useState } from "react";

export interface SliderProps {
  label: string;
  defaultValue?: number;
  min?: number;
  max?: number;
  suffix?: string;
}

export function Slider({
  label,
  defaultValue = 72,
  min = 0,
  max = 100,
  suffix = "%",
}: SliderProps) {
  const [value, setValue] = useState(defaultValue);

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <span className="text-[15px] font-semibold text-charcoal-800">{label}</span>
        <span className="tabular text-small font-medium text-charcoal-600">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(event) => setValue(Number(event.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-pill bg-mist-100 accent-cobalt-500"
      />
    </div>
  );
}
