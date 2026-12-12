'use client';

import { GlobalNav } from '@/components/global-nav';
import { AiPlannerWorkspace } from '@/components/ai/ai-planner-workspace';

export default function AiPlannerPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#fbfaf9] text-[#121212]">
      <GlobalNav active="ai-planner" />
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-8">
        <AiPlannerWorkspace />
      </main>
    </div>
  );
}
