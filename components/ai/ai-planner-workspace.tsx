'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  BookOpen,
  History,
  Trees,
  FolderCheck,
  Globe2,
  Plus,
  Upload,
  RefreshCw,
  FileDown,
  Printer,
  BookmarkPlus,
  Trash2,
  Pencil,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Clock,
  MapPin,
  ShieldAlert,
  PackageCheck,
  FileText,
  Link2,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  downloadOfficialWordDoc,
  printOfficialDoc,
  renderOfficialDocHtml,
  type OfficialStudyPlan,
} from '@/lib/official-doc-export';
import type {
  KnowledgeEntry,
  KnowledgeScope,
  PlannerDemandInput,
} from '@/lib/ai-planner';
import { parseSchemeFile } from '@/lib/scheme-parser';

type MainTab = 'planner' | 'knowledge' | 'history';

type SavedPlanRecord = {
  id: string;
  title: string;
  demand: PlannerDemandInput | null;
  plan: OfficialStudyPlan | null;
  generationMode: string;
  createdBy: string;
  createdAt: string;
};

const SCOPE_META: Record<
  KnowledgeScope,
  {
    label: string;
    shortLabel: string;
    badge: string;
    desc: string;
    colorClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  park_resource: {
    label: '园区实景与设施（内部落地约束）',
    shortLabel: '园区实景设施',
    badge: '物理落地硬约束',
    desc: '录入园区现有田块、工坊、餐厅、营地、设备与承载人数，AI 仅在园区实际具备的条件下设计活动。',
    colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: Trees,
  },
  internal_case: {
    label: '内部案例与经验（内部可学习库）',
    shortLabel: '内部案例经验',
    badge: '优先复用沉淀',
    desc: '沉淀本园执行过的线路、踩坑复盘与带队经验，AI 会优先学习并复用这些成熟动线。',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: FolderCheck,
  },
  external_reference: {
    label: '外部借鉴知识库（严格隔离区）',
    shortLabel: '外部借鉴库',
    badge: '仅作创意启发',
    desc: '导入他人优秀案例与外部方法论，与内部严格隔离；AI 借鉴其形式但强制改造为我园可落地的方案。',
    colorClass: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: Globe2,
  },
};

export function AiPlannerWorkspace({ compactHeader = false }: { compactHeader?: boolean }) {
  const [mainTab, setMainTab] = useState<MainTab>('planner');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 知识库状态
  const [activeScope, setActiveScope] = useState<KnowledgeScope>('park_resource');
  const [knowledgeItems, setKnowledgeItems] = useState<KnowledgeEntry[]>([]);
  const [counts, setCounts] = useState({
    park_resource: 0,
    internal_case: 0,
    external_reference: 0,
    total: 0,
  });
  const [canEdit, setCanEdit] = useState(false);
  const [knowledgeLoading, setKnowledgeLoading] = useState(true);
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [syncingSchemes, setSyncingSchemes] = useState(false);

  // 知识库编辑弹窗
  const [editingEntry, setEditingEntry] = useState<Partial<KnowledgeEntry> | null>(null);
  const [isNewEntry, setIsNewEntry] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);

  // 小红书一键导入弹窗
  const [showXhsModal, setShowXhsModal] = useState(false);
  const [xhsInput, setXhsInput] = useState('');
  const [xhsParsing, setXhsParsing] = useState(false);
  const [xhsNotice, setXhsNotice] = useState<{ type: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [xhsDraft, setXhsDraft] = useState<{
    title: string;
    tags: string;
    content: string;
    sourceName: string;
    sourceUrl?: string;
  } | null>(null);

  // AI 突发需求表单
  const [demand, setDemand] = useState<PlannerDemandInput>({
    prompt: '临时接待一批 45 名小学四年级学生，想在秋季开展半天 3.5 小时的水稻丰收观察与非遗米食手作研学',
    audience: '小学四年级学生',
    peopleCount: 45,
    durationHours: 3.5,
    startTime: '09:00',
    seasonOrDate: '秋季 10 月',
    specialConstraints: '需准备雨天室内备选方案，确保割稻器具安全',
    useExternalReference: true,
  });
  const [generating, setGenerating] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<OfficialStudyPlan | null>(null);
  const [previewMode, setPreviewMode] = useState<'structured' | 'official'>('structured');
  const [aiReady, setAiReady] = useState(false);

  // 历史档案
  const [historyPlans, setHistoryPlans] = useState<SavedPlanRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadKnowledge = useCallback(async () => {
    setKnowledgeLoading(true);
    try {
      const qs = new URLSearchParams();
      if (knowledgeQuery.trim()) qs.set('q', knowledgeQuery.trim());
      const res = await fetch(`/api/ai-knowledge?${qs.toString()}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        items?: KnowledgeEntry[];
        counts?: typeof counts;
        canEdit?: boolean;
        error?: string;
      };
      if (res.ok) {
        setKnowledgeItems(data.items || []);
        if (data.counts) setCounts(data.counts);
        setCanEdit(Boolean(data.canEdit));
      }
    } finally {
      setKnowledgeLoading(false);
    }
  }, [knowledgeQuery]);

  const loadPlannerHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/ai-planner', { cache: 'no-store' });
      const data = (await res.json()) as {
        aiReady?: boolean;
        canEdit?: boolean;
        plans?: SavedPlanRecord[];
      };
      if (res.ok) {
        setAiReady(Boolean(data.aiReady));
        setCanEdit(Boolean(data.canEdit));
        setHistoryPlans(data.plans || []);
      }
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKnowledge();
    void loadPlannerHistory();
  }, [loadKnowledge, loadPlannerHistory]);

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(demand),
      });
      const data = (await res.json()) as {
        plan?: OfficialStudyPlan;
        saved?: boolean;
        error?: string;
      };
      if (!res.ok || !data.plan) {
        setFeedback({ type: 'error', text: data.error || '生成方案失败，请重试' });
        return;
      }
      setCurrentPlan(data.plan);
      setFeedback({
        type: 'success',
        text: data.saved
          ? '已根据园区实景与知识库生成可落地方案，并已自动归档至历史记录！'
          : '已生成可落地方案（登录后可自动保存至历史档案）。',
      });
      if (data.saved) void loadPlannerHistory();
    } catch {
      setFeedback({ type: 'error', text: '网络请求失败，请稍后重试' });
    } finally {
      setGenerating(false);
    }
  };

  const handleSavePlanToKnowledge = async () => {
    if (!currentPlan) return;
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_to_knowledge', plan: currentPlan }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '沉淀失败' });
        return;
      }
      setFeedback({
        type: 'success',
        text: '已将该方案成功沉淀至「内部案例与经验库」，后续策划将自动学习复用！',
      });
      void loadKnowledge();
    } catch {
      setFeedback({ type: 'error', text: '请求失败' });
    }
  };

  const handleSyncInternalSchemes = async () => {
    setSyncingSchemes(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_internal_schemes' }),
      });
      const data = (await res.json()) as {
        importedCount?: number;
        totalScanned?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '同步失败' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `已扫描现有研学方案库 ${data.totalScanned ?? 0} 份文档，新沉淀 ${data.importedCount ?? 0} 条到内部案例库！`,
      });
      void loadKnowledge();
    } catch {
      setFeedback({ type: 'error', text: '同步请求失败' });
    } finally {
      setSyncingSchemes(false);
    }
  };

  const handleUploadFileToKnowledge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      let title = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
      let rawText = '';
      if (file.name.toLowerCase().endsWith('.md')) {
        rawText = await file.text();
      } else {
        const parsed = await parseSchemeFile(file);
        title = parsed.title;
        rawText = parsed.rawText;
      }
      setIsNewEntry(true);
      setEditingEntry({
        scope: activeScope,
        title,
        category:
          activeScope === 'park_resource'
            ? '园区实景场地'
            : activeScope === 'external_reference'
            ? '外部导入案例'
            : '内部历史方案',
        tags: '',
        capacity: '',
        durationHint: '',
        seasonHint: '',
        content: rawText.slice(0, 18000),
        sourceName: `导入文件：${file.name}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '文件解析失败，请使用 .docx / .txt / .md',
      });
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setSavingEntry(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: isNewEntry ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingEntry),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      setEditingEntry(null);
      setFeedback({ type: 'success', text: isNewEntry ? '已添加到知识库' : '知识条目已更新' });
      void loadKnowledge();
    } catch {
      setFeedback({ type: 'error', text: '保存请求失败' });
    } finally {
      setSavingEntry(false);
    }
  };

  const handleToggleEntryActive = async (entry: KnowledgeEntry) => {
    const res = await fetch('/api/ai-knowledge', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: entry.id, isActive: !entry.isActive }),
    });
    if (res.ok) void loadKnowledge();
  };

  const openXhsModal = () => {
    setXhsInput('');
    setXhsNotice(null);
    setXhsDraft(null);
    setShowXhsModal(true);
  };

  const handleParseXhs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!xhsInput.trim()) return;
    setXhsParsing(true);
    setXhsNotice(null);
    try {
      const res = await fetch('/api/ai-knowledge/import-xhs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: xhsInput }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        fetched?: boolean;
        notice?: string;
        draft?: {
          title: string;
          tags: string;
          content: string;
          sourceName: string;
          sourceUrl?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setXhsNotice({ type: 'error', text: data.error || '解析失败，请检查链接格式' });
        return;
      }
      setXhsDraft(data.draft);
      setXhsNotice({
        type: data.fetched ? 'info' : 'warn',
        text: data.notice || '解析完成，确认内容后存入外部学习库。',
      });
    } catch {
      setXhsNotice({ type: 'error', text: '网络请求失败，请稍后重试' });
    } finally {
      setXhsParsing(false);
    }
  };

  const handleSaveXhsDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!xhsDraft) return;
    setSavingEntry(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/ai-knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'external_reference',
          category: '小红书研学灵感',
          title: xhsDraft.title,
          tags: xhsDraft.tags,
          content: xhsDraft.content,
          sourceName: xhsDraft.sourceName,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setXhsNotice({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      setShowXhsModal(false);
      setActiveScope('external_reference');
      setFeedback({ type: 'success', text: `已将小红书笔记「${xhsDraft.title}」存入外部学习库！` });
      void loadKnowledge();
    } catch {
      setXhsNotice({ type: 'error', text: '保存请求失败，请重试' });
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = async (entry: KnowledgeEntry) => {
    if (!window.confirm(`确定删除知识条目「${entry.title}」？`)) return;
    const res = await fetch(`/api/ai-knowledge?id=${encodeURIComponent(entry.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `已删除「${entry.title}」` });
      void loadKnowledge();
    }
  };

  const handleDeleteHistoryPlan = async (id: string, title: string) => {
    if (!window.confirm(`确定删除历史方案「${title}」？`)) return;
    const res = await fetch(`/api/ai-planner?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      void loadPlannerHistory();
    }
  };

  const scopedItems = knowledgeItems.filter((item) => item.scope === activeScope);
  const scopeInfo = SCOPE_META[activeScope];

  return (
    <div className="space-y-6">
      {/* 顶部标题与标签切换 */}
      {!compactHeader && (
        <div className="bg-white rounded-2xl border border-[#e5d5c3] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>内外知识分离 · 园区实景落地 · 公文规范导出</span>
            </div>
            <h1 className="text-2xl font-extrabold text-[#121212]">
              AI 研学知识库与智能线路策划台
            </h1>
            <p className="text-xs sm:text-sm text-[#474645] mt-1">
              积累园区硬件资源、内部实战案例与外部借鉴灵感，随时响应突发需求生成可落地线路，并一键导出国标 A4 公文 Word。
            </p>
          </div>
          <div className="text-xs bg-[#fbfaf9] border border-[#e5d5c3] rounded-xl px-4 py-3 space-y-1 flex-shrink-0">
            <div className="font-bold text-[#121212]">
              知识储备：园区设施 {counts.park_resource} · 内部案例 {counts.internal_case} · 外部参考 {counts.external_reference}
            </div>
            <div className="text-[#7e7e7d]">
              AI 引擎：{aiReady ? '已连接大模型 + 知识检索增强' : '智能知识检索合成引擎（支持随时接入大模型）'}
            </div>
          </div>
        </div>
      )}

      {/* 导航页签 */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-stone-200">
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'planner' as MainTab, label: '突发需求 · AI 线路策划', icon: Sparkles },
            { key: 'knowledge' as MainTab, label: `内外分离知识库 (${counts.total})`, icon: BookOpen },
            { key: 'history' as MainTab, label: `历史方案档案 (${historyPlans.length})`, icon: History },
          ].map((t) => {
            const Icon = t.icon;
            const active = mainTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setMainTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#183325] text-white'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {!canEdit && (
          <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full font-semibold">
            当前为只读预览；如需修改知识库或存档，请先用管理员 Google 账号登录
          </span>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ==================== TAB 1: AI 线路策划 ==================== */}
      {mainTab === 'planner' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 左侧：突发需求输入 */}
          <form
            onSubmit={handleGeneratePlan}
            className="lg:col-span-4 bg-white rounded-2xl border border-stone-200 p-5 space-y-4 sticky top-20"
          >
            <div className="pb-3 border-b border-stone-100">
              <h2 className="text-sm font-extrabold text-stone-900">输入突发研学需求</h2>
              <p className="text-[11px] text-stone-500 mt-0.5">
                系统将自动检索园区实景设施与历史案例，输出严格落地的方案与时间轴。
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-stone-700 mb-1">突发需求 / 主题说明 *</label>
                <textarea
                  rows={4}
                  required
                  value={demand.prompt}
                  onChange={(e) => setDemand({ ...demand, prompt: e.target.value })}
                  placeholder="例如：明天下午临时来60名三年级学生，只有2.5小时，想体验水稻文化加一份伴手礼手作，预算紧凑..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 focus:outline-none focus:border-[#183325]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">受众群体</label>
                  <input
                    type="text"
                    value={demand.audience}
                    onChange={(e) => setDemand({ ...demand, audience: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">参与人数（人）</label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={demand.peopleCount}
                    onChange={(e) =>
                      setDemand({ ...demand, peopleCount: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-stone-700">活动总时长（小时）</label>
                  <div className="flex gap-1">
                    {[2, 3.5, 6, 12].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setDemand({ ...demand, durationHours: h })}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          demand.durationHours === h
                            ? 'bg-[#183325] text-white border-[#183325]'
                            : 'bg-stone-50 text-stone-600 border-stone-200'
                        }`}
                      >
                        {h}h
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    max={72}
                    value={demand.durationHours}
                    onChange={(e) =>
                      setDemand({
                        ...demand,
                        durationHours: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                  <input
                    type="text"
                    value={demand.startTime}
                    onChange={(e) => setDemand({ ...demand, startTime: e.target.value })}
                    placeholder="开始时间 如 09:00"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">季节 / 排期日期</label>
                <input
                  type="text"
                  value={demand.seasonOrDate}
                  onChange={(e) => setDemand({ ...demand, seasonOrDate: e.target.value })}
                  placeholder="例如：秋季 10月 / 周六上午"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">特殊限制或落地要求</label>
                <input
                  type="text"
                  value={demand.specialConstraints}
                  onChange={(e) => setDemand({ ...demand, specialConstraints: e.target.value })}
                  placeholder="如：下雨转室内、需加团队拓展、控制刀具"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <label className="flex items-start gap-2 p-3 rounded-xl bg-sky-50/60 border border-sky-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={demand.useExternalReference}
                  onChange={(e) =>
                    setDemand({ ...demand, useExternalReference: e.target.checked })
                  }
                  className="mt-0.5 accent-[#183325]"
                />
                <span className="text-[11px] text-sky-950 leading-relaxed">
                  <strong>融合外部借鉴库创意</strong>（将外部方法论自动改造成本园现有场地可落地环节）
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={generating}
              className="w-full py-2.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Sparkles className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
              <span>{generating ? '正在结合知识库生成落地方案…' : '立即生成可落地线路方案'}</span>
            </button>
          </form>

          {/* 右侧：方案展示与公文导出 */}
          <div className="lg:col-span-8 space-y-4">
            {!currentPlan ? (
              <div className="bg-white rounded-2xl border border-dashed border-stone-300 p-12 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-stone-900">等待接收突发研学需求</h3>
                <p className="text-xs text-stone-500 max-w-md mx-auto leading-relaxed">
                  在左侧填写客户人数、时长与主题要求并点击生成，系统将基于「园区实景与设施」「内部经验」与「外部借鉴」输出可直接落地的方案，并支持一键导出国标 A4 公文 Word。
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* 顶部操作与视图切换栏 */}
                <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-xl border border-stone-200 p-1 bg-stone-50 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('structured')}
                      className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                        previewMode === 'structured'
                          ? 'bg-white text-stone-900 shadow-2xs'
                          : 'text-stone-500'
                      }`}
                    >
                      落地线路总览
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('official')}
                      className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                        previewMode === 'official'
                          ? 'bg-white text-[#183325] shadow-2xs'
                          : 'text-stone-500'
                      }`}
                    >
                      国标公文 A4 排版预览
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSavePlanToKnowledge()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      沉淀到内部案例库
                    </button>
                    <button
                      type="button"
                      onClick={() => printOfficialDoc(currentPlan)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      A4 公文打印 / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadOfficialWordDoc(currentPlan)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      导出公文 Word (.doc)
                    </button>
                  </div>
                </div>

                {previewMode === 'official' ? (
                  <div className="bg-stone-200/70 rounded-2xl p-4 sm:p-6 overflow-x-auto">
                    <div className="text-[11px] text-stone-600 mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        公文规范：A4 (210×297mm) · 页边距 上3.7cm/下3.5cm/左2.8cm/右2.6cm · 二号小标宋体标题 · 三号仿宋GB2312正文（28磅行距/首行缩进2字符）· 数字字母 Times New Roman
                      </span>
                    </div>
                    <div
                      className="bg-white shadow-xl mx-auto border border-stone-300"
                      style={{
                        width: '210mm',
                        minHeight: '297mm',
                        padding: '3.7cm 2.6cm 3.5cm 2.8cm',
                      }}
                      dangerouslySetInnerHTML={{
                        __html: renderOfficialDocHtml(currentPlan, false),
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* 标题与园区落地核查 */}
                    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-bold mb-1.5">
                            {currentPlan.generationMode === 'openai' ? 'AI 大模型深度策划' : '知识库检索智能合成'}
                          </span>
                          <h3 className="text-lg font-extrabold text-stone-900">
                            {currentPlan.docTitle}
                          </h3>
                          <p className="text-xs text-stone-500 mt-1">{currentPlan.subtitle}</p>
                        </div>
                      </div>

                      {/* 园区落地核验 */}
                      {currentPlan.landingChecks.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                          <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                            <span>园区实景落地核验</span>
                          </div>
                          {currentPlan.landingChecks.map((chk, i) => (
                            <div key={i} className="text-xs text-emerald-900 pl-5">
                              • {chk}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 知识来源分离标注 */}
                      {currentPlan.knowledgeSources.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-stone-700">知识依据与内外隔离改造说明</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {currentPlan.knowledgeSources.map((src, i) => {
                              const m = SCOPE_META[src.scope] || SCOPE_META.internal_case;
                              return (
                                <div
                                  key={`${src.id}-${i}`}
                                  className={`p-3 rounded-xl border text-xs space-y-1 ${m.colorClass}`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <strong className="truncate">{src.title}</strong>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/80 font-bold flex-shrink-0">
                                      {m.shortLabel}
                                    </span>
                                  </div>
                                  <div className="text-[11px] opacity-90">{src.adaptationNote}</div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* 实施时间轴 */}
                    <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                        <Clock className="w-4 h-4 text-[#183325]" />
                        <span>可落地活动时间轴（{currentPlan.meta.totalDuration}）</span>
                      </div>
                      <div className="divide-y divide-stone-100">
                        {currentPlan.schedule.map((step, idx) => (
                          <div key={idx} className="py-3 flex flex-col sm:flex-row gap-3 text-xs">
                            <div className="sm:w-32 flex-shrink-0">
                              <div className="font-mono font-extrabold text-[#183325]">
                                {step.timeRange}
                              </div>
                              <div className="text-[11px] text-stone-400">{step.duration}</div>
                            </div>
                            <div className="flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <strong className="text-sm text-stone-900">{step.activityName}</strong>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[11px] font-semibold">
                                  <MapPin className="w-3 h-3 text-emerald-700" />
                                  {step.location}
                                </span>
                              </div>
                              <p className="text-stone-600 leading-relaxed">{step.goalAndContent}</p>
                              <p className="text-[11px] text-stone-400">保障：{step.supportNotes}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* 物资清单与安全预案 */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                          <PackageCheck className="w-4 h-4 text-amber-600" />
                          <span>现场物资清单</span>
                        </div>
                        <div className="space-y-2 text-xs">
                          {currentPlan.materials.map((m, i) => (
                            <div
                              key={i}
                              className="p-2.5 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-stone-900">{m.name}</div>
                                <div className="text-[11px] text-stone-400">{m.note}</div>
                              </div>
                              <span className="font-mono font-bold text-[#183325] whitespace-nowrap">
                                {m.qty}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>

                      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                          <ShieldAlert className="w-4 h-4 text-red-600" />
                          <span>安全防控与应急预案</span>
                        </div>
                        <ul className="space-y-2 text-xs text-stone-700">
                          {currentPlan.safetyPlan.map((s, i) => (
                            <li
                              key={i}
                              className="p-2.5 rounded-xl bg-red-50/40 border border-red-100 leading-relaxed"
                            >
                              {i + 1}. {s}
                            </li>
                          ))}
                        </ul>
                      </section>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: 内外分离知识库 ==================== */}
      {mainTab === 'knowledge' && (
        <div className="space-y-4">
          {/* 分区选择（极简三卡） */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(['park_resource', 'internal_case', 'external_reference'] as KnowledgeScope[]).map(
              (sc) => {
                const m = SCOPE_META[sc];
                const Icon = m.icon;
                const active = activeScope === sc;
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setActiveScope(sc)}
                    className={`text-left px-4 py-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-white border-[#183325] ring-1 ring-[#183325] shadow-sm'
                        : 'bg-white border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-[#183325] flex-shrink-0" />
                        <span className="text-sm font-extrabold text-stone-900 truncate">
                          {m.shortLabel}
                        </span>
                      </div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${m.colorClass}`}
                      >
                        {m.badge}
                      </span>
                    </div>
                    <strong className="text-2xl font-black text-stone-900 tabular-nums flex-shrink-0">
                      {counts[sc]}
                    </strong>
                  </button>
                );
              }
            )}
          </div>

          {/* 统一按钮工作栏：分区说明 + 搜索 + 全部录入/导入动作 */}
          <div className="bg-white rounded-2xl border border-stone-200 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* 搜索框 */}
              <div className="flex items-center gap-2 flex-1">
                <input
                  type="text"
                  value={knowledgeQuery}
                  onChange={(e) => setKnowledgeQuery(e.target.value)}
                  placeholder={`在「${scopeInfo.shortLabel}」中搜索…`}
                  className="w-full max-w-xs px-3 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs focus:outline-none focus:border-[#183325]"
                />
                <button
                  type="button"
                  onClick={() => void loadKnowledge()}
                  className="p-1.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-600"
                  title="刷新"
                >
                  <RefreshCw className={`w-4 h-4 ${knowledgeLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* 统一操作按钮工作栏 */}
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 bg-stone-50 p-1.5 rounded-xl border border-stone-200/80">
                  <button
                    type="button"
                    onClick={openXhsModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ff2442] hover:bg-[#e01e3a] text-white text-xs font-bold transition-colors"
                    title="粘贴小红书链接一键导入到外部学习库"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>小红书导入</span>
                  </button>

                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>导入文档</span>
                    <input
                      type="file"
                      accept=".docx,.txt,.md"
                      onChange={(e) => void handleUploadFileToKnowledge(e)}
                      className="hidden"
                    />
                  </label>

                  {activeScope === 'internal_case' && (
                    <button
                      type="button"
                      disabled={syncingSchemes}
                      onClick={() => void handleSyncInternalSchemes()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingSchemes ? 'animate-spin' : ''}`} />
                      <span>同步方案库</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsNewEntry(true);
                      setEditingEntry({
                        scope: activeScope,
                        title: '',
                        category:
                          activeScope === 'park_resource'
                            ? '园区实景场地'
                            : activeScope === 'external_reference'
                            ? '外部借鉴案例'
                            : '内部经验案例',
                        tags: '',
                        capacity: '',
                        durationHint: '',
                        seasonHint: '',
                        content: '',
                        sourceName:
                          activeScope === 'external_reference' ? '外部行业资料' : '本园内部记录',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>手工录入</span>
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-stone-500 pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
              <span>{scopeInfo.desc}</span>
            </div>
          </div>

          {/* 知识列表 */}
          <div className="space-y-3">
            {knowledgeLoading ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-stone-100 animate-pulse" />
                ))}
              </div>
            ) : scopedItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-stone-300 py-14 text-center text-xs text-stone-400">
                当前「{scopeInfo.shortLabel}」暂无条目，可使用上方工作栏「小红书导入 / 导入文档 / 手工录入」添加。
              </div>
            ) : (
              scopedItems.map((entry) => {
                const xhsUrlMatch = `${entry.sourceName} ${entry.content}`.match(
                  /https?:\/\/[^\s"'<>]*(?:xiaohongshu\.com|xhslink\.com)[^\s"'<>]*/i
                );
                const isXhs =
                  entry.sourceName.includes('小红书') ||
                  entry.category.includes('小红书') ||
                  Boolean(xhsUrlMatch);

                return (
                <div
                  key={entry.id}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-2.5 ${
                    entry.isActive ? 'border-stone-200' : 'border-stone-200/70 opacity-60 bg-stone-50'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-extrabold text-stone-900">
                          {entry.title}
                        </strong>
                        {isXhs && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-[#ff2442]/10 text-[#ff2442] border border-[#ff2442]/20">
                            📕 小红书
                          </span>
                        )}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${scopeInfo.colorClass}`}
                        >
                          {entry.category}
                        </span>
                        {!entry.isActive && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 font-bold">
                            已停用
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-400">
                        {entry.capacity && <span>承载：{entry.capacity}</span>}
                        {entry.durationHint && <span>时长：{entry.durationHint}</span>}
                        {entry.seasonHint && <span>季节：{entry.seasonHint}</span>}
                        {xhsUrlMatch ? (
                          <a
                            href={xhsUrlMatch[0]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#ff2442] hover:underline font-semibold"
                          >
                            查看原笔记 <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          entry.sourceName && <span>来源：{entry.sourceName}</span>
                        )}
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleEntryActive(entry)}
                          className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
                          title={entry.isActive ? '停用' : '启用'}
                        >
                          {entry.isActive ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewEntry(false);
                            setEditingEntry({ ...entry });
                          }}
                          className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
                          title="编辑"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(entry)}
                          className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-stone-600 leading-relaxed whitespace-pre-line">
                    {entry.content}
                  </p>
                </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: 历史生成档案 ==================== */}
      {mainTab === 'history' && (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-100 flex items-center justify-between text-xs font-bold text-stone-700">
            <span>AI 生成研学方案档案（{historyPlans.length}）</span>
            <button
              type="button"
              onClick={() => void loadPlannerHistory()}
              className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-900"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
          {historyPlans.length === 0 ? (
            <div className="py-14 text-center text-xs text-stone-400">
              暂无已保存的方案档案（管理员登录后生成的方案会自动归档至此）。
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {historyPlans.map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-stone-50/70 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-sm text-stone-900 truncate">{rec.title}</div>
                    <div className="text-[11px] text-stone-400 flex flex-wrap gap-3">
                      <span>{rec.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      {rec.demand && (
                        <span>
                          {rec.demand.audience} · {rec.demand.peopleCount}人 · {rec.demand.durationHours}小时
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {rec.plan && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPlan(rec.plan);
                            setPreviewMode('structured');
                            setMainTab('planner');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#183325] text-white font-bold hover:bg-[#234935]"
                        >
                          查看 / 排版
                        </button>
                        <button
                          type="button"
                          onClick={() => rec.plan && downloadOfficialWordDoc(rec.plan)}
                          className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 font-semibold text-stone-700"
                        >
                          导出 Word
                        </button>
                      </>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistoryPlan(rec.id, rec.title)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                        title="删除"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== 小红书一键导入弹窗（外部学习库专属） ==================== */}
      {showXhsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between bg-[#fff5f6]">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#ff2442] text-white text-[11px] font-bold">
                  小红书
                </span>
                <h3 className="text-sm font-extrabold text-stone-900">
                  一键导入小红书研学灵感（外部学习库）
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowXhsModal(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              {/* 步骤 1：粘贴链接或口令 */}
              <form onSubmit={handleParseXhs} className="space-y-2.5">
                <label className="block font-bold text-stone-700">
                  第 1 步：粘贴小红书链接或 App 分享整段文案
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={xhsInput}
                    onChange={(e) => setXhsInput(e.target.value)}
                    placeholder="如：https://www.xiaohongshu.com/explore/... 或 http://xhslink.com/..."
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200 focus:outline-none focus:border-[#ff2442]"
                  />
                  <button
                    type="submit"
                    disabled={xhsParsing}
                    className="px-4 py-2 rounded-xl bg-[#ff2442] hover:bg-[#e01e3a] text-white font-bold whitespace-nowrap disabled:opacity-50"
                  >
                    {xhsParsing ? '解析中…' : '一键解析'}
                  </button>
                </div>
              </form>

              {xhsNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    xhsNotice.type === 'error'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : xhsNotice.type === 'warn'
                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {xhsNotice.text}
                </div>
              )}

              {/* 步骤 2：确认并存入外部学习库 */}
              {xhsDraft && (
                <form onSubmit={handleSaveXhsDraft} className="space-y-3 pt-2 border-t border-stone-100">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-700">第 2 步：核对内容并存入外部学习库</span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                      🌐 外部隔离区
                    </span>
                  </div>

                  <div>
                    <label className="block font-bold text-stone-600 mb-1">笔记标题 *</label>
                    <input
                      type="text"
                      required
                      value={xhsDraft.title}
                      onChange={(e) => setXhsDraft({ ...xhsDraft, title: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-stone-600 mb-1">标签</label>
                    <input
                      type="text"
                      value={xhsDraft.tags}
                      onChange={(e) => setXhsDraft({ ...xhsDraft, tags: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-stone-600 mb-1">活动流程与灵感正文 *</label>
                    <textarea
                      rows={6}
                      required
                      value={xhsDraft.content}
                      onChange={(e) => setXhsDraft({ ...xhsDraft, content: e.target.value })}
                      placeholder="可在此补充或编辑小红书里的活动玩法细节…"
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowXhsModal(false)}
                      className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={savingEntry}
                      className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                    >
                      {savingEntry ? '正在保存…' : '存入外部学习库'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 知识库条目新增/编辑弹窗 ==================== */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-stone-900">
                {isNewEntry ? '新增知识库条目' : '编辑知识库条目'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="p-5 space-y-3.5 max-h-[78vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">所属知识分区 *</label>
                  <select
                    value={editingEntry.scope || 'park_resource'}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        scope: e.target.value as KnowledgeScope,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-semibold"
                  >
                    <option value="park_resource">🌿 园区实景与设施（内部落地约束）</option>
                    <option value="internal_case">📚 内部案例与经验（内部学习库）</option>
                    <option value="external_reference">🌐 外部借鉴知识库（隔离参考区）</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">分类标签</label>
                  <input
                    type="text"
                    value={editingEntry.category || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, category: e.target.value })}
                    placeholder="如：园区场地 / 农耕案例 / 外部灵感"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">条目名称 / 标题 *</label>
                <input
                  type="text"
                  required
                  value={editingEntry.title || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, title: e.target.value })}
                  placeholder="例如：西门草木染工坊 / 春季插秧半日线路复盘"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">承载能力 / 人数</label>
                  <input
                    type="text"
                    value={editingEntry.capacity || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, capacity: e.target.value })}
                    placeholder="如：最多80人"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">参考时长</label>
                  <input
                    type="text"
                    value={editingEntry.durationHint || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, durationHint: e.target.value })
                    }
                    placeholder="如：60-90分钟"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">适用季节</label>
                  <input
                    type="text"
                    value={editingEntry.seasonHint || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, seasonHint: e.target.value })
                    }
                    placeholder="如：春秋两季 / 全年"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-stone-700 mb-1">关键词（逗号分隔）</label>
                  <input
                    type="text"
                    value={editingEntry.tags || ''}
                    onChange={(e) => setEditingEntry({ ...editingEntry, tags: e.target.value })}
                    placeholder="如：水稻,非遗,雨天备选"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-stone-700 mb-1">来源说明</label>
                  <input
                    type="text"
                    value={editingEntry.sourceName || ''}
                    onChange={(e) =>
                      setEditingEntry({ ...editingEntry, sourceName: e.target.value })
                    }
                    placeholder="如：园区盘点 / 外部公众号案例"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-stone-700 mb-1">详细内容 / 设施参数 / 经验要点 *</label>
                <textarea
                  rows={6}
                  required
                  value={editingEntry.content || ''}
                  onChange={(e) => setEditingEntry({ ...editingEntry, content: e.target.value })}
                  placeholder="详细描述场地可用设备、历史执行注意事项、或可借鉴的活动步骤..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>

              <div className="pt-3 border-t border-stone-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                >
                  {savingEntry ? '保存中…' : '保存条目'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
