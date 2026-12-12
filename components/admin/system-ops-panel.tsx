'use client';

import React, { useEffect, useState } from 'react';
import {
  Download,
  Activity,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

interface SystemCheckItem {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface SystemOpsPanelProps {
  adminEmail?: string;
}

export function SystemOpsPanel({ adminEmail }: SystemOpsPanelProps) {
  const [checks, setChecks] = useState<SystemCheckItem[]>([]);
  const [checkLoading, setCheckLoading] = useState(true);
  const [checkError, setCheckError] = useState('');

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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-stone-900">数据备份、安全与系统体检</h2>
        <p className="text-xs text-stone-500 mt-0.5">
          一键导出全站核心业务数据备份，查看后台访问安全策略，并实时监测云端数据库与服务状态。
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

        {/* 后台访问安全策略 */}
        <section className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>后台访问安全策略</span>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
            <div className="font-bold">已开启 Google 管理员单账号锁定</div>
            <p className="text-emerald-800 leading-relaxed">
              当前仅允许主管理员本人的 Google 账号（经过 Google JWKS 签名校验）进入后台管理系统；QQ 登录与独立密码登录均已全面停用，普通协作者与访客无法访问任何后台接口。
            </p>
            {adminEmail && (
              <div className="pt-1 text-[11px] font-mono text-emerald-900">
                当前登录管理员：{adminEmail}
              </div>
            )}
          </div>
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
