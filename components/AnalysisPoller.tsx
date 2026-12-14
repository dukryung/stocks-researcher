"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// AI 정리가 진행 중일 때만 3초마다 화면을 새로 받아 결과를 보여준다.
export default function AnalysisPoller() {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}
