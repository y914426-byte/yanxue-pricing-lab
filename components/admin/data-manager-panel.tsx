'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  ExternalLink,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

export type DataModuleKey = 'events' | 'materials' | 'schemes' | 'prices' | 'reviews' | 'estimates';

interface DataManagerPanelProps {
  module: DataModuleKey;
}

const MODULE_META: Record<
  DataModuleKey,
  { title: string; subtitle: string; frontHref: string; canCreate: boolean }
> = {
  events: {
    title: '活动排期管理',
    subtitle: '查看、快速新增、编辑或删除研学排期活动，修改即时同步前台日历与工作台。',
    frontHref: '/yanxue-calendar',
    canCreate: true,
  },
  materials: {
    title: '物资仓库管理',
    subtitle: '统一维护教具与活动物资库存、安全库存预警线、单价与存放区域。',
    frontHref: '/yanxue-calendar/materials',
    canCreate: true,
  },
  schemes: {
    title: '研学方案库管理',
    subtitle: '管理已导入的研学课程方案文档，支持修改标题或清理冗余方案。',
    frontHref: '/schemes',
    canCreate: false,
  },
  prices: {
    title: '价格数据库管理',
    subtitle: '维护研学定价基准条目，支持按团型、类别与计费方式快速调价。',
    frontHref: '/prices',
    canCreate: true,
  },
  reviews: {
    title: '活动复盘库管理',
    subtitle: '统一查看各场活动复盘评分、优化状态与核心复盘内容。',
    frontHref: '/reviews',
    canCreate: false,
  },
  estimates: {
    title: '定价测算记录管理',
    subtitle: '查看团队已保存的成本测算方案，支持重命名或清理无效记录。',
    frontHref: '/pricing',
    canCreate: false,
  },
};

export function DataManagerPanel({ module }: DataManagerPanelProps) {
  const meta = MODULE_META[module];
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [catalogs, setCatalogs] = useState<Record<string, unknown>[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({ module });
      if (query.trim()) qs.set('q', query.trim());
      const res = await fetch(`/api/admin/data?${qs.toString()}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        items?: Record<string, unknown>[];
        catalogs?: Record<string, unknown>[];
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '加载数据失败' });
        setItems([]);
        return;
      }
      setItems(data.items || []);
      setCatalogs(data.catalogs || []);
    } catch {
      setFeedback({ type: 'error', text: '网络异常，无法加载数据' });
    } finally {
      setLoading(false);
    }
  }, [module, query]);

  useEffect(() => {
    setEditing(null);
    setIsCreating(false);
    void loadItems();
  }, [loadItems]);

  const openCreateModal = () => {
    setIsCreating(true);
    if (module === 'events') {
      setEditing({
        event_date: new Date().toISOString().slice(0, 10),
        start_time: '09:00',
        duration: '2小时',
        name: '',
        audience: '',
        people: 30,
        place: '江南农耕文化园',
        status: 'pending',
        note: '',
      });
    } else if (module === 'materials') {
      setEditing({
        name: '',
        zone: '主仓库',
        category: '常规物资',
        quantity: 0,
        unit: '件',
        safe_quantity: 10,
        specification: '',
        unit_price: 0,
        supplier: '',
        status: 'normal',
        note: '',
      });
    } else if (module === 'prices') {
      setEditing({
        catalog_id: String(catalogs[0]?.id || 'system-default-v1'),
        group_type: 'student',
        category: '课程物料',
        name: '',
        mode: 'per_person',
        amount: 0,
        quantity: 1,
        capacity: 1,
        project_name: '',
        note: '',
      });
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/data', {
        method: isCreating ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...editing, module }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      setEditing(null);
      setIsCreating(false);
      setFeedback({ type: 'success', text: isCreating ? '新增记录成功' : '修改已保存' });
      await loadItems();
    } catch {
      setFeedback({ type: 'error', text: '保存请求失败' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string, label: string) => {
    if (!window.confirm(`确认删除「${label}」？此操作不可撤销。`)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/data?module=${encodeURIComponent(module)}&id=${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '删除失败' });
        return;
      }
      setFeedback({ type: 'success', text: `已删除「${label}」` });
      await loadItems();
    } catch {
      setFeedback({ type: 'error', text: '删除请求失败' });
    } finally {
      setBusy(false);
    }
  };

  const updateField = (key: string, value: unknown) => {
    setEditing((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  return (
    <div className="space-y-5">
      {/* 标题与操作栏 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">{meta.title}</h2>
          <p className="text-xs text-stone-500 mt-0.5">{meta.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={meta.frontHref}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开前台视图
          </Link>
          <button
            type="button"
            onClick={() => void loadItems()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          {meta.canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              新增记录
            </button>
          )}
        </div>
      </div>

      {/* 搜索条 */}
      <div className="flex items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-stone-200">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入关键词即时筛选…"
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs focus:outline-none focus:border-[#183325]"
          />
        </div>
        <span className="text-xs text-stone-500 font-medium whitespace-nowrap">
          共 <strong className="text-stone-900">{items.length}</strong> 条
        </span>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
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

      {/* 数据表格 */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-stone-100 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-xs text-stone-400">暂无数据记录</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-bold">
                  {module === 'events' && (
                    <>
                      <th className="py-3 px-4">日期 / 时间</th>
                      <th className="py-3 px-4">活动名称</th>
                      <th className="py-3 px-4">人数 / 场地</th>
                      <th className="py-3 px-4">状态</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                  {module === 'materials' && (
                    <>
                      <th className="py-3 px-4">物资名称</th>
                      <th className="py-3 px-4">分类 / 区域</th>
                      <th className="py-3 px-4">当前库存 / 预警线</th>
                      <th className="py-3 px-4">参考单价</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                  {module === 'schemes' && (
                    <>
                      <th className="py-3 px-4">方案标题</th>
                      <th className="py-3 px-4">原始文件</th>
                      <th className="py-3 px-4">字数</th>
                      <th className="py-3 px-4">更新时间</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                  {module === 'prices' && (
                    <>
                      <th className="py-3 px-4">成本项名称</th>
                      <th className="py-3 px-4">所属价格库 / 分类</th>
                      <th className="py-3 px-4">团型 / 计费方式</th>
                      <th className="py-3 px-4">金额</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                  {module === 'reviews' && (
                    <>
                      <th className="py-3 px-4">活动日期 / 名称</th>
                      <th className="py-3 px-4">评分</th>
                      <th className="py-3 px-4">状态</th>
                      <th className="py-3 px-4">核心亮点 / 问题</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                  {module === 'estimates' && (
                    <>
                      <th className="py-3 px-4">测算主题</th>
                      <th className="py-3 px-4">归属账号</th>
                      <th className="py-3 px-4">创建时间</th>
                      <th className="py-3 px-4 text-right">操作</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((item) => {
                  const id = String(item.id);
                  const displayName = String(
                    item.name || item.title || item.event_title || id
                  );
                  return (
                    <tr key={id} className="hover:bg-stone-50/80 transition-colors">
                      {module === 'events' && (
                        <>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-stone-700">
                            <div>{String(item.event_date || '')}</div>
                            <div className="text-[11px] text-stone-400">
                              {String(item.start_time || '09:00')} · {String(item.duration || '2小时')}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-bold text-stone-900">
                            <div>{String(item.name || '')}</div>
                            {Boolean(item.audience) && (
                              <div className="text-[11px] font-normal text-stone-400">
                                {String(item.audience)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-stone-600">
                            <div>{Number(item.people || 0)} 人</div>
                            <div className="text-[11px] text-stone-400">
                              {String(item.place || '待定')}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                item.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : item.status === 'confirmed'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.status === 'completed'
                                ? '已完成'
                                : item.status === 'confirmed'
                                ? '已确定'
                                : '待确认'}
                            </span>
                          </td>
                        </>
                      )}

                      {module === 'materials' && (
                        <>
                          <td className="py-3 px-4 font-bold text-stone-900">
                            <div>{String(item.name || '')}</div>
                            {Boolean(item.specification) && (
                              <div className="text-[11px] font-normal text-stone-400">
                                {String(item.specification)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-stone-600">
                            <div>{String(item.category || '常规物资')}</div>
                            <div className="text-[11px] text-stone-400">
                              {String(item.zone || '未分区')}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span
                              className={
                                Number(item.safe_quantity || 0) > 0 &&
                                Number(item.quantity || 0) < Number(item.safe_quantity || 0)
                                  ? 'text-red-600 font-bold'
                                  : 'text-stone-900 font-bold'
                              }
                            >
                              {Number(item.quantity || 0)} {String(item.unit || '件')}
                            </span>
                            <span className="text-stone-400 ml-1.5">
                              / 安全线 {Number(item.safe_quantity || 0)}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-stone-700">
                            ¥{Number(item.unit_price || 0).toFixed(2)}
                          </td>
                        </>
                      )}

                      {module === 'schemes' && (
                        <>
                          <td className="py-3 px-4 font-bold text-stone-900">{String(item.title || '')}</td>
                          <td className="py-3 px-4 text-stone-600">
                            {String(item.file_name || '')}
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-stone-100 text-[10px] uppercase">
                              {String(item.file_type || '')}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-stone-500">
                            {Number(item.text_length || 0)} 字
                          </td>
                          <td className="py-3 px-4 text-stone-500 whitespace-nowrap">
                            {String(item.updated_at || '').slice(0, 10)}
                          </td>
                        </>
                      )}

                      {module === 'prices' && (
                        <>
                          <td className="py-3 px-4 font-bold text-stone-900">
                            <div>{String(item.name || '')}</div>
                            {Boolean(item.project_name) && (
                              <div className="text-[11px] font-normal text-stone-400">
                                项目：{String(item.project_name)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-stone-600">
                            <div>{String(item.category || '')}</div>
                            <div className="text-[11px] text-stone-400">
                              {String(item.catalog_name || item.catalog_id || '')}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-stone-600">
                            {String(item.group_type || '')} · {String(item.mode || '')}
                          </td>
                          <td className="py-3 px-4 font-mono font-bold text-stone-900">
                            ¥{Number(item.amount || 0).toFixed(2)}
                          </td>
                        </>
                      )}

                      {module === 'reviews' && (
                        <>
                          <td className="py-3 px-4">
                            <div className="font-bold text-stone-900">{String(item.event_title || '')}</div>
                            <div className="text-[11px] font-mono text-stone-400">
                              {String(item.event_date || '')}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-bold text-amber-600">
                            {'★'.repeat(Math.min(5, Math.max(1, Number(item.overall_rating || 5))))}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                item.action_status === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.action_status === 'resolved' ? '已闭环' : '待跟进'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-stone-600 max-w-xs truncate">
                            {String(item.highlights || item.issues || '—')}
                          </td>
                        </>
                      )}

                      {module === 'estimates' && (
                        <>
                          <td className="py-3 px-4 font-bold text-stone-900">{String(item.title || '')}</td>
                          <td className="py-3 px-4 text-stone-500 font-mono">{String(item.owner_id || '')}</td>
                          <td className="py-3 px-4 text-stone-500 whitespace-nowrap">
                            {String(item.created_at || '').slice(0, 16).replace('T', ' ')}
                          </td>
                        </>
                      )}

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsCreating(false);
                              setEditing({ ...item });
                            }}
                            className="p-1.5 rounded-lg text-stone-500 hover:text-[#183325] hover:bg-stone-100"
                            title="编辑"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDelete(id, displayName)}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                            title="删除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 新增/编辑弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-stone-900">
                {isCreating ? `新增 · ${meta.title}` : `编辑 · ${meta.title}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-5 space-y-3.5 max-h-[75vh] overflow-y-auto text-xs">
              {module === 'events' && (
                <>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">活动名称 *</label>
                    <input
                      type="text"
                      required
                      value={String(editing.name || '')}
                      onChange={(e) => updateField('name', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">日期 *</label>
                      <input
                        type="date"
                        required
                        value={String(editing.event_date || '')}
                        onChange={(e) => updateField('event_date', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">开始时间</label>
                      <input
                        type="text"
                        value={String(editing.start_time || '09:00')}
                        onChange={(e) => updateField('start_time', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">时长</label>
                      <input
                        type="text"
                        value={String(editing.duration || '2小时')}
                        onChange={(e) => updateField('duration', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">人数</label>
                      <input
                        type="number"
                        min={0}
                        value={Number(editing.people || 0)}
                        onChange={(e) => updateField('people', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">场地</label>
                      <input
                        type="text"
                        value={String(editing.place || '')}
                        onChange={(e) => updateField('place', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">状态</label>
                      <select
                        value={String(editing.status || 'pending')}
                        onChange={(e) => updateField('status', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                      >
                        <option value="pending">待确认</option>
                        <option value="confirmed">已确定</option>
                        <option value="completed">已完成</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">受众 / 客群</label>
                    <input
                      type="text"
                      value={String(editing.audience || '')}
                      onChange={(e) => updateField('audience', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">备注</label>
                    <textarea
                      rows={2}
                      value={String(editing.note || '')}
                      onChange={(e) => updateField('note', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                </>
              )}

              {module === 'materials' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">物资名称 *</label>
                      <input
                        type="text"
                        required
                        value={String(editing.name || '')}
                        onChange={(e) => updateField('name', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">分类</label>
                      <input
                        type="text"
                        value={String(editing.category || '')}
                        onChange={(e) => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">库存数量</label>
                      <input
                        type="number"
                        step="any"
                        value={Number(editing.quantity || 0)}
                        onChange={(e) => updateField('quantity', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">单位</label>
                      <input
                        type="text"
                        value={String(editing.unit || '件')}
                        onChange={(e) => updateField('unit', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">安全库存线</label>
                      <input
                        type="number"
                        step="any"
                        value={Number(editing.safe_quantity || 0)}
                        onChange={(e) => updateField('safe_quantity', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">存放区域</label>
                      <input
                        type="text"
                        value={String(editing.zone || '')}
                        onChange={(e) => updateField('zone', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">参考单价（元）</label>
                      <input
                        type="number"
                        step="any"
                        value={Number(editing.unit_price || 0)}
                        onChange={(e) => updateField('unit_price', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">供应商</label>
                      <input
                        type="text"
                        value={String(editing.supplier || '')}
                        onChange={(e) => updateField('supplier', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">规格 / 备注</label>
                    <input
                      type="text"
                      value={String(editing.note || '')}
                      onChange={(e) => updateField('note', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                </>
              )}

              {module === 'prices' && (
                <>
                  {isCreating && catalogs.length > 0 && (
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">所属价格库</label>
                      <select
                        value={String(editing.catalog_id || '')}
                        onChange={(e) => updateField('catalog_id', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                      >
                        {catalogs.map((c) => (
                          <option key={String(c.id)} value={String(c.id)}>
                            {String(c.name)} ({String(c.source)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">成本项名称 *</label>
                      <input
                        type="text"
                        required
                        value={String(editing.name || '')}
                        onChange={(e) => updateField('name', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">分类</label>
                      <input
                        type="text"
                        value={String(editing.category || '')}
                        onChange={(e) => updateField('category', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">金额（元）</label>
                      <input
                        type="number"
                        step="any"
                        value={Number(editing.amount || 0)}
                        onChange={(e) => updateField('amount', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">团型</label>
                      <select
                        value={String(editing.group_type || 'student')}
                        onChange={(e) => updateField('group_type', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                      >
                        <option value="student">学生团</option>
                        <option value="family">亲子团</option>
                        <option value="all">通用</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">计费方式</label>
                      <select
                        value={String(editing.mode || 'per_person')}
                        onChange={(e) => updateField('mode', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                      >
                        <option value="per_person">按人</option>
                        <option value="fixed">固定费用</option>
                        <option value="per_group">按组</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">适用项目 / 备注</label>
                    <input
                      type="text"
                      value={String(editing.note || '')}
                      onChange={(e) => updateField('note', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                </>
              )}

              {(module === 'schemes' || module === 'estimates') && (
                <div>
                  <label className="block font-bold text-stone-700 mb-1">标题名称 *</label>
                  <input
                    type="text"
                    required
                    value={String(editing.title || '')}
                    onChange={(e) => updateField('title', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200"
                  />
                </div>
              )}

              {module === 'reviews' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">综合评分（1-5）</label>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={Number(editing.overall_rating || 5)}
                        onChange={(e) => updateField('overall_rating', Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-stone-700 mb-1">跟进状态</label>
                      <select
                        value={String(editing.action_status || 'open')}
                        onChange={(e) => updateField('action_status', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white"
                      >
                        <option value="open">待跟进</option>
                        <option value="resolved">已闭环</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">活动亮点</label>
                    <textarea
                      rows={2}
                      value={String(editing.highlights || '')}
                      onChange={(e) => updateField('highlights', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">存在问题</label>
                    <textarea
                      rows={2}
                      value={String(editing.issues || '')}
                      onChange={(e) => updateField('issues', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-stone-700 mb-1">优化方案</label>
                    <textarea
                      rows={2}
                      value={String(editing.optimizations || '')}
                      onChange={(e) => updateField('optimizations', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200"
                    />
                  </div>
                </>
              )}

              <div className="pt-3 border-t border-stone-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-xl border border-stone-200 text-stone-600 font-semibold hover:bg-stone-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white font-bold disabled:opacity-50"
                >
                  {busy ? '保存中…' : '保存更改'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
