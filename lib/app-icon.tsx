import { ImageResponse } from "next/og";

// 홈 화면 앱 아이콘: 검은 바탕에 오르는 꺾은선 (글꼴 없이 SVG 로 그린다).
// maskable: 안드로이드가 원·둥근 사각형으로 잘라도 그림이 남도록 가운데 80% 안에만 그린다.
export function appIcon(size: number, maskable = false) {
  const pad = maskable ? size * 0.2 : size * 0.14;
  const inner = size - pad * 2;
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: "#000000" }}>
        <svg width={inner} height={inner} viewBox="0 0 100 100">
          <path d="M8 74 L32 52 L50 62 L84 24" fill="none" stroke="#ffffff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="84" cy="24" r="9" fill="#2997ff" />
          <path d="M8 90 L92 90" stroke="#3a3a3c" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
