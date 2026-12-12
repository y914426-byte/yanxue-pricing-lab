'use client';

import React, { useState } from 'react';
import { ShieldCheck, ArrowLeft, AlertCircle, LogOut } from 'lucide-react';
import { GoogleSignIn } from '@/components/google-sign-in';

interface AdminLoginProps {
  clientId: string | null;
  authenticatedNonAdmin?: { displayName: string; email: string } | null;
  onSuccess: () => void;
}

export function AdminLogin({
  clientId,
  authenticatedNonAdmin,
  onSuccess,
}: AdminLoginProps) {
  const [busy, setBusy] = useState(false);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      onSuccess();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f5f4] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-xl overflow-hidden">
        <div className="bg-[#183325] text-white px-6 py-6">
          <div className="flex items-center justify-between mb-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-xs font-semibold text-emerald-100">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
              Google 管理员专属鉴权
            </span>
            <a
              href="/"
              className="inline-flex items-center gap-1 text-xs hover:underline transition-colors"
              style={{ color: 'rgba(255,255,255,0.85)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" style={{ color: 'rgba(255,255,255,0.85)' }} />
              <span style={{ color: 'rgba(255,255,255,0.85)' }}>返回前台</span>
            </a>
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">江南农耕研学 · 后台管理系统</h1>
          <p className="text-xs text-white/75 mt-1.5 leading-relaxed">
            为确保站点与数据安全，后台管理系统仅限主管理员本人的 Google 账号登录后访问。
          </p>
        </div>

        <div className="p-6 space-y-5">
          {authenticatedNonAdmin && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
                <div>
                  当前账号 <strong>{authenticatedNonAdmin.email}</strong> 无权访问后台。仅限管理员本人的 Google 账号登录。
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut()}
                className="w-full py-2 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100/60 font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                {busy ? '正在退出…' : '退出当前账号并切换 Google 账号'}
              </button>
            </div>
          )}

          {!authenticatedNonAdmin && (
            <div className="space-y-3 text-center">
              {clientId ? (
                <div className="flex justify-center py-2">
                  <GoogleSignIn clientId={clientId} onSuccess={onSuccess} />
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  暂未检测到 Google 登录配置（GOOGLE_CLIENT_ID），请联系管理员检查环境变量。
                </div>
              )}
              <p className="text-[11px] text-stone-400">
                系统将验证 Google 官方身份凭据与管理员权限，其他账号将被自动拦截。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
