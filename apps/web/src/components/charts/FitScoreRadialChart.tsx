import { useMemo } from "react";
import { useReducedMotion } from "motion/react";
import {
  Label,
  PolarAngleAxis,
  PolarRadiusAxis,
  RadialBar,
  RadialBarChart,
} from "recharts";

interface FitScoreRadialChartProps {
  score: number;
  size?: number;
  innerRadius?: number;
  outerRadius?: number;
  fontSize?: number;
  animate?: boolean;
}

export function FitScoreRadialChart({
  score,
  size = 68,
  innerRadius = 24,
  outerRadius = 31,
  fontSize = 14,
  animate = false,
}: FitScoreRadialChartProps) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = Boolean(animate) && !prefersReducedMotion;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const data = useMemo(
    () => [{ name: "fit", value: clamped, fill: "#34D399" }],
    [clamped],
  );

  return (
    <div
      className="shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Skor kecocokan ${clamped}%`}
    >
      <RadialBarChart
        width={size}
        height={size}
        cx="50%"
        cy="50%"
        data={data}
        startAngle={90}
        endAngle={-270}
        innerRadius={innerRadius}
        outerRadius={outerRadius}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
      >
        <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
        <RadialBar
          dataKey="value"
          cornerRadius={10}
          background={{ fill: "rgba(255, 255, 255, 0.14)" }}
          isAnimationActive={shouldAnimate}
          animationBegin={0}
          animationDuration={450}
          animationEasing="ease-out"
        />
        <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
          <Label
            content={({ viewBox }) => {
              if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                const cx = viewBox.cx ?? size / 2;
                const cy = viewBox.cy ?? size / 2;
                return (
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FFFFFF"
                    fontSize={fontSize}
                    className="font-sans font-bold tabular-nums"
                  >
                    {clamped}%
                  </text>
                );
              }
              return null;
            }}
          />
        </PolarRadiusAxis>
      </RadialBarChart>
    </div>
  );
}
