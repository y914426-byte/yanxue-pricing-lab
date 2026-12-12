'use client';

import React, { useEffect, useState } from 'react';
import {
  Download,
  KeyRound,
  Activity,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Shield,
} from 'lucide-react';

interface SystemCheckItem {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface SystemOpsPanelProps {
  currentAdminUsername: string | null;
  passwordUpdatedAt: string | null;
  onPasswordUpdated: () => void;
}

export function SystemOpsPanel({
  currentAdminUsername,
  passwordUpdatedAt,
  onPasswordUpdated,
}: SystemOpsPanelProps) {
  const [checks, setChecks] = useState<SystemCheckItem[]>([]);
  const [checkLoading, setCheckLoading] = useState(true);
  const [checkError, setCheckError] = useState('');

  // 修改独立管理员密码表单
  const [username, setUsername] = useState(currentAdminUsername || 'admin');
  const [displayName, setDisplayName] = useState('后台管理员');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadChecks = async () => {
    setCheckLoading(true);
    setCheckError('');
    try {
      const res = await fetch('/api/admin/system-check', { cache: 'no-store' });
      const data = (await res.json()) as { checks?: SystemCheckItem[]; error?: string };
      if (!res.ok) {
        setCheckError(data.error || '无法读取系统体检报告');
        setChecks([]);
      } else {
        setChecks(data.checks || []);
      }
    } catch {
      setCheckError('系统体检接口不可用');
    } finally {
      setCheckLoading(false);
    }
  };

  useEffect(() => {
    void loadChecks();
  }, []);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (password !== confirmPassword) {
      setFeedback({ type: 'error', text: '两次输入的密码不一致' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          displayName: displayName.trim(),
          password,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '更新失败' });
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: '独立后台管理员账号与密码已更新！' });
      onPasswordUpdated();
    } catch {
      setFeedback({ type: 'error', text: '请求失败，请稍后重试' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-stone-900">数据备份、安全与系统体检</h2>
        <p className="text-xs text-stone-500 mt-0.5">
          一键导出全站核心业务数据备份，随时修改后台独立登录账号密码，并实时监测云端数据库与服务状态。
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 全站数据备份 */}
        <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <Download className="w-4 h-4 text-[#183325]" />
            <span>全站数据一键备份</span>
          </div>
          <p className="text-xs text-stone-500 leading-relaxed">
            将当前 Cloudflare D1 数据库中的站点配置、活动排期、物资仓库、活动复盘、研学方案、价格数据库、定价测算记录与团队权限名单打包为一份完整的 JSON 备份文件下载到本地。
          </p>
          <a
            href="/api/admin/backup"
            download
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold transition-colors"
          >
            <Download className="w-4 h-4" />
            立即下载全站 JSON 备份
          </a>
        </section>

        {/* 独立后台账号密码管理 */}
        <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <KeyRound className="w-4 h-4 text-amber-600" />
              <span>独立后台登录账号密码</span>
            </div>
            {passwordUpdatedAt && (
              <span className="text-[11px] text-stone-400">
                上次更新：{new Date(passwordUpdatedAt).toLocaleDateString('zh-CN')}
              </span>
            )}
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

          <form onSubmit={handleUpdatePassword} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-stone-700 mb-1">管理员账号</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">显示称呼</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-stone-700 mb-1">新密码（至少 6 位）</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">确认新密码</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold disabled:opacity-50"
            >
              <Shield className="w-3.5 h-3.5" />
              {busy ? '保存中…' : '保存账号密码设置'}
            </button>
          </form>
        </section>
      </div>

      {/* 系统运行体检 */}
      <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <Activity className="w-4 h-4 text-emerald-700" />
            <span>云端服务与环境体检</span>
          </div>
          <button
            type="button"
            onClick={() => void loadChecks()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600 hover:bg-stone-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkLoading ? 'animate-spin' : ''}`} />
            重新检测
          </button>
        </div>

        {checkError ? (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            {checkError}
          </div>
        ) : checkLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-stone-100 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {checks.map((item) => (
              <div
                key={item.key}
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  item.ok
                    ? 'bg-emerald-50/50 border-emerald-200/80'
                    : 'bg-amber-50/60 border-amber-200'
                }`}
              >
                {item.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 flex-shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-bold text-stone-900">{item.label}</div>
                  <div className="text-stone-500 mt-0.5 break-all">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
