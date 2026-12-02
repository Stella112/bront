// Flat geometric shapes used as BRONT's illustration language (our own artwork).
import type { CSSProperties } from "react";

export const C = {
  orange: "#f16b46", teal: "#3aa68a", mustard: "#e1b04b", pink: "#e3a6d4",
  olive: "#8c8462", blue: "#6aa3c2", brick: "#a65e53", ink: "#180102", sand: "#ece3d5", cream: "#f8f0e3",
};

type P = { size?: number; color?: string; style?: CSSProperties; className?: string };

export const Square = ({ size = 32, color = C.olive, style, className }: P) => (
  <span className={className} style={{ display: "inline-block", width: size, height: size, background: color, borderRadius: size * 0.08, ...style }} />
);
export const Circle = ({ size = 32, color = C.olive, style, className }: P) => (
  <span className={className} style={{ display: "inline-block", width: size, height: size, background: color, borderRadius: "50%", ...style }} />
);
/** an arch: half circle on top of a square */
export const Arch = ({ size = 32, color = C.teal, style, className }: P) => (
  <span className={className} style={{ display: "inline-block", width: size, height: size * 1.15, background: color, borderRadius: `${size}px ${size}px ${size * 0.08}px ${size * 0.08}px`, ...style }} />
);
/** an arch with a hole: the BRONT "gate" mark */
export const Gate = ({ size = 32, color = C.ink, style, className }: P) => (
  <svg className={className} width={size} height={size * 1.1} viewBox="0 0 40 44" style={style} aria-hidden>
    <path d="M0 44V20C0 9 9 0 20 0s20 9 20 20v24H28V20a8 8 0 1 0-16 0v24Z" fill={color} />
  </svg>
);
export const Half = ({ size = 32, color = C.mustard, style, className }: P) => (
  <span className={className} style={{ display: "inline-block", width: size, height: size / 2, background: color, borderRadius: `0 0 ${size}px ${size}px`, ...style }} />
);
export const Plus = ({ size = 32, color = C.pink, style, className }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 40 40" style={style} aria-hidden>
    <path d="M6 0 20 14 34 0l6 6-14 14 14 14-6 6-14-14L6 40l-6-6 14-14L0 6Z" fill={color} />
  </svg>
);

/** BRONT logo: the gate mark + wordmark */
export function Logo() {
  return (
    <>
      <svg width="30" height="30" viewBox="0 0 40 40" aria-hidden>
        <rect width="40" height="40" rx="10" fill={C.orange} />
        <path d="M10 32V19a10 10 0 0 1 20 0v13h-6V19a4 4 0 1 0-8 0v13Z" fill={C.cream} />
      </svg>
      <span>BRONT</span>
    </>
  );
}

/** Two-shape icon pairs, one per audience / feature (like a small sticker) */
export function Pair({ a, b }: { a: React.ReactNode; b: React.ReactNode }) {
  return (
    <span style={{ position: "relative", display: "inline-block", width: 48, height: 44 }}>
      <span style={{ position: "absolute", left: 0, bottom: 0 }}>{a}</span>
      <span style={{ position: "absolute", right: 0, top: 0 }}>{b}</span>
    </span>
  );
}

/** The row of shapes above the footer */
export function ShapeRow() {
  const s = 56;
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-end", gap: 10, flexWrap: "wrap" }} aria-hidden>
      <Arch size={s} color={C.mustard} />
      <Square size={s} color={C.pink} />
      <Circle size={s} color={C.teal} />
      <Gate size={s} color={C.olive} />
      <Half size={s * 1.2} color={C.orange} style={{ alignSelf: "flex-start" }} />
      <Square size={s} color={C.blue} />
      <Arch size={s} color={C.brick} />
      <Plus size={s * 0.8} color={C.pink} />
      <Circle size={s} color={C.mustard} />
      <Square size={s} color={C.teal} />
    </div>
  );
}
