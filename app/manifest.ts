import type { MetadataRoute } from "next";

// 홈 화면 앱(PWA) 정보: 휴대폰에서 '홈 화면에 추가'하면 주소창 없이 앱처럼 열린다.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "모닝 브리핑",
    short_name: "브리핑",
    description: "관심 기업 소식·주가·시황·세계 이슈와 투자 일기",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    lang: "ko",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/512-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
