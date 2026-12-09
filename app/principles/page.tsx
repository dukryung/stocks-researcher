import PrinciplesEditor from "@/components/PrinciplesEditor";
import { getPrinciples } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function PrinciplesPage() {
  const principles = await getPrinciples();

  return (
    <section className="bg-bg px-6 pt-24 pb-12">
      <div className="mx-auto flex max-w-[860px] flex-col gap-12">
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="text-[17px] font-semibold text-eyebrow">투자 원칙 편집</p>
          <h1 className="text-[clamp(40px,5.6vw,64px)] leading-[1.05] font-bold tracking-[-0.03em]">나의 규칙을 다듬다.</h1>
          <p className="max-w-[600px] text-[19px] leading-[1.5] text-ink-3">
            추가·삭제·순서 변경·수정을 마친 뒤 아래 <span className="font-semibold text-ink">저장</span>을 누르면 한 번에
            저장됩니다. 본문에 <span className="font-semibold text-ink">상승추세 -&gt; …</span>처럼 화살표를 쓰면 메인에서 국면별
            카드나 단계 목록으로 보입니다.
          </p>
        </div>
        <PrinciplesEditor principles={principles} />
      </div>
    </section>
  );
}
