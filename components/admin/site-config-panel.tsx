'use client';

import React, { useEffect, useState } from 'react';
import { Save, RotateCcw, Megaphone, Globe, CheckCircle2, AlertCircle, Eye } from 'lucide-react';
import { DEFAULT_SITE_CONFIG, type AnnouncementType, type SiteConfig } from '@/lib/site-config';

interface SiteConfigPanelProps {
  onSaved?: (config: SiteConfig) => void;
}

export function SiteConfigPanel({ onSaved }: SiteConfigPanelProps) {
  const [config, setConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/admin/site-config', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as { config?: SiteConfig; error?: string };
        if (res.ok && data.config) {
          setConfig(data.config);
        } else {
          setFeedback({ type: 'error', text: data.error || '加载配置失败' });
        }
      })
      .catch(() => setFeedback({ type: 'error', text: '无法连接配置接口' }))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/site-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: config.brandName,
          brandMark: config.brandMark,
          heroBadge: config.heroBadge,
          workbenchTitle: config.workbenchTitle,
          workbenchSubtitle: config.workbenchSubtitle,
          announcementEnabled: config.announcementEnabled,
          announcementText: config.announcementText,
          announcementType: config.announcementType,
          contactPhone: config.contactPhone,
          contactWechat: config.contactWechat,
          defaultLocation: config.defaultLocation,
          footerText: config.footerText,
        }),
      });
      const data = (await res.json()) as { config?: SiteConfig; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '保存失败' });
        return;
      }
      if (data.config) {
        setConfig(data.config);
        onSaved?.(data.config);
      }
      setFeedback({ type: 'success', text: '站点配置已保存，刷新前台页面即刻生效！' });
    } catch {
      setFeedback({ type: 'error', text: '网络异常，请重试' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-stone-200 p-8 space-y-4">
        <div className="h-6 w-48 bg-stone-100 rounded animate-pulse" />
        <div className="h-32 bg-stone-100 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">前台内容与品牌配置</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            随时修改网站名称、首页标题标语、全站公告栏、默认场地和底部版权信息，保存后前台实时生效。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setConfig({ ...DEFAULT_SITE_CONFIG })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中…' : '保存并发布'}
          </button>
        </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 左侧配置表单 */}
        <div className="lg:col-span-8 space-y-5">
          {/* 品牌与首页文案 */}
          <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-stone-100">
              <Globe className="w-4 h-4 text-[#183325]" />
              <h3 className="text-sm font-bold text-stone-900">品牌与工作台文案</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-9">
                <label className="block text-xs font-bold text-stone-700 mb-1.5">网站品牌名称</label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={config.brandName}
                  onChange={(e) => setConfig({ ...config, brandName: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-stone-700 mb-1.5">徽标单字</label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={config.brandMark}
                  onChange={(e) => setConfig({ ...config, brandMark: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm text-center font-bold focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">首页主标题</label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={config.workbenchTitle}
                  onChange={(e) => setConfig({ ...config, workbenchTitle: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">默认活动场地</label>
                <input
                  type="text"
                  maxLength={80}
                  value={config.defaultLocation}
                  onChange={(e) => setConfig({ ...config, defaultLocation: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">首页顶部徽标标语</label>
              <input
                type="text"
                maxLength={80}
                value={config.heroBadge}
                onChange={(e) => setConfig({ ...config, heroBadge: e.target.value })}
                placeholder="例如：江南农耕文化研学 · 数字化运营平台"
                className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">首页副标题 / 标语说明</label>
              <textarea
                rows={2}
                maxLength={200}
                value={config.workbenchSubtitle}
                onChange={(e) => setConfig({ ...config, workbenchSubtitle: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">联系电话（可选）</label>
                <input
                  type="text"
                  maxLength={60}
                  placeholder="例如：138-0000-0000"
                  value={config.contactPhone}
                  onChange={(e) => setConfig({ ...config, contactPhone: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1.5">微信 / 内部联系备注（可选）</label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="例如：微信同号 / 运营值班群"
                  value={config.contactWechat}
                  onChange={(e) => setConfig({ ...config, contactWechat: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">页脚版权文字</label>
              <input
                type="text"
                maxLength={120}
                value={config.footerText}
                onChange={(e) => setConfig({ ...config, footerText: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
              />
            </div>
          </section>

          {/* 全站顶部公告 */}
          <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-stone-900">全站顶部公告条</h3>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-stone-700">
                <input
                  type="checkbox"
                  checked={config.announcementEnabled}
                  onChange={(e) => setConfig({ ...config, announcementEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#183325]"
                />
                <span>开启前台展示</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-4">
                <label className="block text-xs font-bold text-stone-700 mb-1.5">公告样式</label>
                <select
                  value={config.announcementType}
                  onChange={(e) =>
                    setConfig({ ...config, announcementType: e.target.value as AnnouncementType })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white focus:outline-none focus:border-[#183325]"
                >
                  <option value="info">常规通知（墨绿/蓝灰）</option>
                  <option value="warning">重要提醒（暖琥珀色）</option>
                  <option value="success">喜报 / 活动上线（翠绿色）</option>
                </select>
              </div>
              <div className="sm:col-span-8">
                <label className="block text-xs font-bold text-stone-700 mb-1.5">公告内容</label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="例如：本周六春季农耕研学专场已满员，请带队老师提前确认物资清单！"
                  value={config.announcementText}
                  onChange={(e) => setConfig({ ...config, announcementText: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-sm focus:outline-none focus:border-[#183325]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* 右侧实时预览 */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 sticky top-20">
            <div className="flex items-center gap-2 text-xs font-bold text-stone-700">
              <Eye className="w-4 h-4 text-[#183325]" />
              <span>前台展示实时预览</span>
            </div>

            {config.announcementEnabled && config.announcementText.trim() && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-semibold ${
                  config.announcementType === 'warning'
                    ? 'bg-amber-100 text-amber-900 border border-amber-200'
                    : config.announcementType === 'success'
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                    : 'bg-stone-900 text-white'
                }`}
              >
                📢 {config.announcementText}
              </div>
            )}

            <div className="rounded-xl border border-stone-200 bg-[#fbfaf9] p-4 space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b border-stone-200">
                <span className="w-7 h-7 rounded-lg bg-[#121212] text-white text-xs font-extrabold flex items-center justify-center">
                  {config.brandMark || '耕'}
                </span>
                <strong className="text-sm font-bold text-stone-900">{config.brandName}</strong>
              </div>
              <div>
                {config.heroBadge && (
                  <div className="inline-block px-2 py-0.5 rounded-full bg-white border border-stone-200 text-[10px] text-stone-600 font-semibold mb-1.5">
                    ✨ {config.heroBadge}
                  </div>
                )}
                <div className="text-base font-extrabold text-stone-900">{config.workbenchTitle}</div>
                {config.workbenchSubtitle && (
                  <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                    {config.workbenchSubtitle}
                  </p>
                )}
              </div>
              <div className="pt-2 border-t border-stone-200 text-[11px] text-stone-400 space-y-1">
                <div>默认场地：{config.defaultLocation || '未设置'}</div>
                {(config.contactPhone || config.contactWechat) && (
                  <div>
                    联系：{config.contactPhone} {config.contactWechat}
                  </div>
                )}
                <div className="truncate">{config.footerText}</div>
              </div>
            </div>

            {config.updatedAt && (
              <div className="text-[11px] text-stone-400">
                最近更新：{new Date(config.updatedAt).toLocaleString('zh-CN')}
                {config.updatedBy ? ` · ${config.updatedBy}` : ''}
              </div>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
