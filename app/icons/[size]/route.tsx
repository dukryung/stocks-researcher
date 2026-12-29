import { appIcon } from "@/lib/app-icon";

// 홈 화면 앱(manifest) 아이콘: /icons/192, /icons/512, /icons/512-maskable
const SIZES: Record<string, { size: number; maskable: boolean }> = {
  "192": { size: 192, maskable: false },
  "512": { size: 512, maskable: false },
  "512-maskable": { size: 512, maskable: true },
};

export async function GET(_req: Request, ctx: RouteContext<"/icons/[size]">) {
  const spec = SIZES[(await ctx.params).size];
  if (!spec) return new Response("Not found", { status: 404 });
  return appIcon(spec.size, spec.maskable);
}
